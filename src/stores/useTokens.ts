import { defineStore } from 'pinia';
import { fromBase64, toBase64, toHex } from '@cosmjs/encoding';
import { useBlockchain } from '@/stores';
import { fieldText, fields, stringField } from '@/libs/proto';
import { inBatches, POOL_ASSET_LIMIT, POOL_LIMIT, supportedPoolAssets } from '@/libs/portfolio';
import { allianceReader, astroport, isPoolFactory } from '@/libs/alliances';
import { walletAssets } from '@/libs/walletRegistry';
import { archivedAsset, bankSymbol, contractDecimals, listedAsset, tracePath } from '@/libs/assetRegistry';
import {
  LOGOS,
  pairKind,
  pairOf,
  protocolOf,
  shortName,
  type Pool,
  type PoolAsset,
  type Token,
} from '@/libs/tokens';

// What a pair contract keeps about its pool. The exchanges of the Terra ecosystem write the same fields.
interface PairInfo {
  asset_infos?: { native_token?: { denom: string }; token?: { contract_addr: string } }[];
  asset_decimals?: number[];
  pair_type?: string;
  liquidity_token?: { native_token?: { denom: string }; token?: { contract_addr: string } };
}
// What the lane's bank knows of a denomination.
export interface Metadata {
  description: string;
  base: string;
  display: string;
  name: string;
  symbol: string;
  exponent: number;
}

type Coin = { denom: string; amount: string };
// What a token contract says of its token, as it keeps that.
export interface TokenInfo {
  name?: string;
  symbol?: string;
  decimals?: number;
  total_supply?: string;
  mint?: { minter?: string };
  minterUnread?: boolean;
}
const ADDRESS = /^[a-z0-9]{1,12}1[a-z0-9]{20,}$/;
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const bytes = (value: string) => new TextEncoder().encode(value);
const parse = (value: unknown) => JSON.parse(text(fromBase64(String(value))));

// A lane is asked a few requests at a time, never a page's worth at once. The limit is on single requests: a
// pool is read through several, each of which waits its turn.
const AT_ONCE = 6;
let busy = 0;
const waiting: (() => void)[] = [];
async function oneAtATime<T>(read: () => Promise<T>): Promise<T> {
  if (busy >= AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve));
  else busy++;
  try {
    return await read();
  } finally {
    // A turn is handed to whoever waits for one, and the count stays as it is: nothing else can slip in between.
    const next = waiting.shift();
    if (next) next();
    else busy--;
  }
}

// How long one request may take. One that hangs is dropped, so that it never holds up the others.
const PATIENCE = 20000;
async function send(url: string, init?: RequestInit): Promise<Response> {
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), PATIENCE);
  try {
    return await fetch(url, { ...init, signal: control.signal });
  } finally {
    clearTimeout(timer);
  }
}

// The reads under way, by what they read, so that a second ask joins the first.
const underWay = new Map<string, Promise<unknown>>();
// The lane-wide lists of pools being read, by lane.
const laneReads = new Map<string, Promise<string[]>>();
// How long a lane's pool descriptions are kept from one visit to the next. A lane does not gain pools by the minute.
const POOLS_KEEP = 10 * 60 * 1000;

export const useTokens = defineStore('tokens', {
  state: () => ({
    tokens: {} as Record<string, Token>,
    pools: {} as Record<string, Pool | null>,
    supply: {} as Record<string, bigint | null>,
    metadata: {} as Record<string, Metadata | null>,
    seeded: {} as Record<string, boolean>,
    issued: {} as Record<string, TokenInfo | null>,
    // Each pool's description, by its token: the two sides of the pool and how each is counted.
    pairs: {} as Record<string, PairInfo | null>,
    // The tokens each pool trades, by its token, for the pools whose sides have been described and that have not
    // been read in full.
    sides: {} as Record<string, Token[]>,
    // The pool tokens the lane has, by lane, and how many of them have been described, or found not to be a pool.
    lanePools: {} as Record<string, string[]>,
    laneRead: {} as Record<string, number>,
    // Everything the bank says there is and what it calls each, by lane, for the page that lists every asset.
    bank: {} as Record<string, { at: number; coins: Coin[]; metadatas: Metadata[] }>,
  }),
  getters: {
    blockchain() {
      return useBlockchain();
    },
    // The lane's API in use, and the node of the same provider, which says what the API does not.
    api(): string {
      return this.blockchain.endpoint?.address || '';
    },
    rpc(): string {
      const nodes: { address: string; provider?: string }[] = this.blockchain.current?.endpoints?.rpc || [];
      return (nodes.find((x) => x.provider === this.blockchain.endpoint?.provider) || nodes[0])?.address || '';
    },
  },
  actions: {
    // What is read of a lane is kept for that lane.
    key(ref: string) {
      return `${this.blockchain.chainName}|${ref}`;
    },
    // One read for one thing, whatever asks for it meanwhile. A read that fails is not kept, so it can be tried
    // again. What is read is told apart by its kind as well as its subject: a pool, its supply and its name are
    // three readings of one pool token, and none of them is the others.
    async once<T>(kind: 'pool' | 'pair' | 'sides' | 'supply' | 'token' | 'cw20' | 'metadata', subject: string, read: () => Promise<T>, keep: (value: T) => void): Promise<T> {
      const key = `${kind}|${this.key(subject)}`;
      const running = underWay.get(key) as Promise<T> | undefined;
      if (running) return running;
      const started = read()
        .then((value) => {
          keep(value);
          return value;
        })
        .finally(() => underWay.delete(key));
      underWay.set(key, started as Promise<unknown>);
      return started;
    },
    // A lane that refuses a request, or drops it, is asked again after a moment. What it refuses twice is an
    // error, so that nothing unread is kept as read.
    async rest(path: string): Promise<any> {
      return oneAtATime(async () => {
        for (let attempt = 0; ; attempt++) {
          let response: Response;
          try {
            response = await send(`${this.api}${path}`);
          } catch (error) {
            if (attempt) throw error;
            await new Promise((resolve) => setTimeout(resolve, 600));
            continue;
          }
          if (response.ok) return response.json();
          if (attempt || (response.status < 500 && response.status !== 429)) throw new Error(`HTTP ${response.status}`);
          await new Promise((resolve) => setTimeout(resolve, 600));
        }
      });
    },
    async smart(address: string, message: object): Promise<unknown> {
      const query = encodeURIComponent(toBase64(bytes(JSON.stringify(message))));
      return (await this.rest(`/cosmwasm/wasm/v1/contract/${address}/smart/${query}`)).data;
    },
    // Raw storage also works on nodes with smart queries disabled.
    async stored(contract: string, key: Uint8Array): Promise<unknown> {
      const { data } = await this.rest(`/cosmwasm/wasm/v1/contract/${contract}/raw/${encodeURIComponent(toBase64(key))}`);
      return data ? parse(data) : null;
    },
    // A value a contract keeps under a name, in either of the two layouts its storage has used.
    async item(contract: string, name: string): Promise<unknown> {
      const word = bytes(name);
      for (const key of [word, Uint8Array.from([...word, 0])]) {
        const value = await this.stored(contract, key);
        if (value !== null) return value;
      }
      return null;
    },
    // Asks the lane's node, over its RPC, for what its API does not serve: where a token came from, or how much
    // of one there is. The answer is protobuf, of which a little is read here.
    async ask(path: string, data: Uint8Array): Promise<Uint8Array> {
      if (!this.rpc) throw new Error('The lane has no node address for the browser');
      return oneAtATime(async () => {
        const response = await send(`${this.rpc}/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'abci_query',
            params: { path, data: toHex(data), height: '0', prove: false },
          }),
        });
        const answer = (await response.json())?.result?.response;
        if (!answer?.value) throw new Error(answer?.log || `The node refused the query (code ${answer?.code})`);
        return fromBase64(answer.value);
      });
    },
    async readMetadata(denom: string): Promise<Metadata | null> {
      const key = this.key(denom);
      if (key in this.metadata) return this.metadata[key];
      return this.once(
        'metadata',
        denom,
        async () => {
          const message = fields(await this.ask('/cosmos.bank.v1beta1.Query/DenomMetadata', stringField(1, denom))).find(
            ([n]) => n === 1,
          )?.[1];
          if (!(message instanceof Uint8Array)) return null;
          const list = fields(message);
          // The largest unit a token is counted in is the one with places after the point.
          const places = list
            .filter(([n]) => n === 2)
            .map(([, unit]) => Number(fields(unit as Uint8Array).find(([n]) => n === 2)?.[1] ?? 0n));
          return {
            description: fieldText(list, 1),
            base: fieldText(list, 3),
            display: fieldText(list, 4),
            name: fieldText(list, 5),
            symbol: fieldText(list, 6),
            exponent: places.length ? Math.max(...places) : 0,
          };
        },
        (value) => {
          this.metadata[key] = value;
        },
      );
    },
    // How much of a denomination there is on the lane.
    async supplyOf(denom: string): Promise<bigint | null> {
      const key = this.key(denom);
      if (key in this.supply) return this.supply[key];
      return this.once(
        'supply',
        denom,
        async () => {
          const byNode = async () => {
            const coin = fields(await this.ask('/cosmos.bank.v1beta1.Query/SupplyOf', stringField(1, denom))).find(
              ([n]) => n === 1,
            )?.[1];
            const amount = coin instanceof Uint8Array ? fieldText(fields(coin), 2) : '';
            return amount ? BigInt(amount) : null;
          };
          // The API knows this where it has not been turned off; otherwise the node does.
          const byApi = async () => {
            const answer = await this.rest(`/cosmos/bank/v1beta1/supply/${encodeURIComponent(denom)}`);
            return BigInt(answer?.amount?.amount || 0) || null;
          };
          const read = this.rpc ? [byNode, byApi] : [byApi];
          for (const tryOne of read) {
            const supply = await tryOne().catch(() => null);
            if (supply) return supply;
          }
          return null;
        },
        (value) => {
          this.supply[key] = value;
        },
      );
    },
    // Keeps how a pool says a token is counted, when the token was first met without it.
    counted(key: string, token: Token, decimals?: number): Token {
      if (token.exact || decimals === undefined) return token;
      this.tokens[key] = { ...token, decimals, exact: true };
      return this.tokens[key];
    },
    // What a denomination is: its name and how it is counted.
    async describe(denom: string, decimals?: number): Promise<Token> {
      const key = this.key(denom);
      const known = this.tokens[key];
      if (known && !this.seeded[key] && (decimals === undefined || known.exact)) return known;
      const token = (await this.once('token', denom, () => this.readToken(denom, decimals), (value: Token) => {
        delete this.seeded[key];
        this.tokens[key] = value;
      })) as Token;
      return this.counted(key, token, decimals);
    },
    async walletDirectory() {
      const lane = this.blockchain.chainName;
      const endpoint = this.api;
      const directory = await walletAssets(lane, this.blockchain.current?.chainId, endpoint, (address, message) => {
        if (this.api !== endpoint || lane !== this.blockchain.chainName) throw Error('Chain changed');
        return this.smart(address, message);
      }).catch(() => undefined);
      if (this.api !== endpoint || lane !== this.blockchain.chainName) throw Error('Chain changed');
      return directory;
    },
    async readToken(denom: string, decimals?: number): Promise<Token> {
      // A token the chain's own file names, and a pool's, need nothing from the bank. What arrived over IBC, and
      // what a contract issued, are named by the bank's description of them.
      const own = this.blockchain.current?.assets?.some((x) => x.base === denom);
      const asked = !own && !pairOf(denom) && (denom.startsWith('ibc/') || denom.startsWith('factory/'));
      const chainId = this.blockchain.current?.chainId;
      if (!asked || listedAsset(chainId, denom)) return this.tokenOf(denom, this.metadata[this.key(denom)] || null, decimals);
      const endpoint = this.api;
      const registered = (await this.walletDirectory())?.get(denom);
      if (registered) return { ...this.tokenOf(denom, this.metadata[this.key(denom)] || null), ...registered, exact: true };
      const [meta, archive] = await Promise.all([
        this.readMetadata(denom).catch(() => null),
        oneAtATime(() => archivedAsset(chainId, denom)).catch(() => undefined),
      ]);
      if (this.api !== endpoint) throw new Error('Chain changed');
      let path = meta?.display || '';
      if (chainId === 'phoenix-1' && /^ibc\/[0-9A-F]{64}$/.test(denom) && !archive?.symbol && !bankSymbol(meta?.symbol, path)) {
        path = await this.rest('/ibc/apps/transfer/v1/denom_traces/' + denom.slice(4))
          .then((result) => tracePath(denom, result.denom_trace)).catch(() => undefined) || path;
      }
      let precision = decimals ?? archive?.decimals;
      if (precision === undefined && !meta?.exponent && this.api === endpoint) {
        precision = await contractDecimals(chainId, endpoint, astroport, denom, async (address, message) => {
          if (this.api !== endpoint) throw new Error('Chain changed');
          return this.smart(address, message);
        }).catch(() => undefined);
      }
      if (this.api !== endpoint) throw new Error('Chain changed');
      const token = this.tokenOf(denom, meta, precision);
      if (token.kind === 'ibc' && path) {
        token.path = path;
        token.channel = /channel-(\d+)/.exec(path)?.[1];
        if (token.symbol === shortName(denom)) {
          token.symbol = bankSymbol('', path) || bankSymbol(path.split('/').pop()) || token.symbol;
        }
      }
      token.symbol = archive?.symbol || token.symbol;
      token.name = archive?.name || token.name;
      return token;
    },
    // What a denomination is. The chain's own file says it for its own token, and a pool's token is named by what
    // the pool holds; the rest is the bank's to describe. The bank's description may be null: then the path a
    // token arrived by is unknown too, and its name falls back to its denomination.
    tokenOf(denom: string, meta: Metadata | null, decimals?: number): Token {
      const own = this.blockchain.current?.assets?.find((x) => x.base === denom);
      if (own) {
        // The chain counts its own token in the largest of the units it names.
        const largest = (own.denom_units || []).slice().sort((a, b) => (b.exponent || 0) - (a.exponent || 0))[0];
        return {
          ref: denom,
          kind: 'native',
          symbol: own.symbol || largest?.denom || denom,
          decimals: Number(largest?.exponent || 0),
          exact: true,
          logo: LOGOS[own.symbol],
          coin: own.coingecko_id || undefined,
        };
      }
      // A pool token is named by what the pool holds, which the pool says.
      if (pairOf(denom)) return { ref: denom, kind: 'pool', symbol: 'LP', decimals: decimals ?? 6, exact: decimals !== undefined };
      if (denom.startsWith('ibc/')) {
        // The lane records where a token came from, as the path it took: "transfer/channel-0/uatom".
        const path = (meta?.display || meta?.description.replace(/^IBC token from\s*/i, '') || '').trim();
        const arrived = listedAsset(this.blockchain.current?.chainId, denom);
        return {
          ref: denom,
          kind: 'ibc',
          symbol: arrived?.symbol || bankSymbol(meta?.symbol, path) || shortName(denom),
          decimals: arrived?.decimals ?? decimals ?? meta?.exponent ?? 0,
          exact: decimals !== undefined || !!arrived || (meta?.exponent || 0) > 0,
          coin: arrived?.coin,
          path,
          channel: /channel-(\d+)/.exec(path)?.[1],
          listed: !!arrived,
        };
      }
      if (denom.startsWith('factory/')) {
        const issued = listedAsset(this.blockchain.current?.chainId, denom);
        return {
          ref: denom,
          kind: 'issued',
          symbol: issued?.symbol || bankSymbol(meta?.symbol, denom) || denom,
          name: issued?.name || meta?.name || meta?.description || undefined,
          decimals: issued?.decimals ?? decimals ?? meta?.exponent ?? 0,
          exact: decimals !== undefined || !!issued || (meta?.exponent || 0) > 0,
          coin: issued?.coin,
        };
      }
      return {
        ref: denom,
        kind: 'native',
        symbol: denom.toUpperCase(),
        decimals: decimals ?? meta?.exponent ?? 0,
        exact: decimals !== undefined || (meta?.exponent || 0) > 0,
      };
    },
    // Names every denomination of a list at once, from the bank's own list of what it calls each, so that a page
    // listing every asset does not ask once per denomination. What is known already stays as it is.
    async seed(coins: Coin[], metadatas: Metadata[]) {
      const directory = await this.walletDirectory();
      const byDenom = new Map(metadatas.filter((x) => x?.base).map((x) => [x.base, x]));
      for (const coin of coins) {
        const key = this.key(coin.denom);
        const meta = byDenom.get(coin.denom);
        if (meta) this.metadata[key] = meta;
        const token = this.tokenOf(coin.denom, meta || null);
        const registered = directory?.get(coin.denom);
        if (registered && (token.kind === 'ibc' || token.kind === 'issued') && !listedAsset(this.blockchain.current?.chainId, coin.denom)) {
          this.tokens[key] = { ...token, ...registered, exact: true };
          delete this.seeded[key];
          continue;
        }
        if (this.tokens[key]) continue;
        this.tokens[key] = token;
        // The bulk asset list must not suppress a later, individual contract lookup.
        if (!token.exact && (token.kind === 'ibc' || token.kind === 'issued')) this.seeded[key] = true;
      }
    },
    // Everything the bank says there is, and what it calls each: for the page that lists every asset. It is read
    // in a few large pages, and kept from one visit to the next for as long as the pool lists are.
    async bankOfLane(): Promise<{ coins: Coin[]; metadatas: Metadata[] }> {
      const lane = this.blockchain.chainName;
      const kept = this.bank[lane];
      if (kept && Date.now() - kept.at < POOLS_KEEP) return kept;
      const every = async <T,>(path: string, field: string): Promise<T[]> => {
        const all: T[] = [];
        let key = '';
        for (let page = 0; page < 50; page++) {
          const page = `pagination.limit=1000${key ? `&pagination.key=${encodeURIComponent(key)}` : ''}`;
          const answer: Record<string, unknown> = await this.rest(`${path}?${page}`);
          all.push(...((answer[field] as T[]) || []));
          key = (answer.pagination as { next_key?: string } | undefined)?.next_key || '';
          if (!key) break;
        }
        return all;
      };
      const [coins, metadatas] = await Promise.all([
        every<Coin>('/cosmos/bank/v1beta1/supply', 'supply'),
        every<Metadata>('/cosmos/bank/v1beta1/denoms_metadata', 'metadatas'),
      ]);
      const read = { at: Date.now(), coins, metadatas };
      // Another chain was opened while this one's bank was being read.
      if (lane === this.blockchain.chainName) this.bank[lane] = read;
      return read;
    },
    // A token contract's own account of its token, or null for an address that is not one.
    async tokenInfo(address: string): Promise<TokenInfo | null> {
      const key = this.key(address);
      if (key in this.issued) return this.issued[key];
      return this.once(
        'cw20',
        address,
        async () => {
          const stored = await this.item(address, 'token_info').catch(() => null) as TokenInfo | null;
          if (stored?.symbol || this.blockchain.current?.chainId !== 'phoenix-1') return stored;
          const info = await this.smart(address, { token_info: {} }).catch(() => null) as TokenInfo | null;
          if (!info?.symbol || !Number.isInteger(info.decimals)) return null;
          const mint = await this.smart(address, { minter: {} }).catch(() => undefined) as TokenInfo['mint'] | null;
          return { ...info, mint: mint || undefined, minterUnread: mint === undefined };
        },
        (info) => {
          this.issued[key] = info;
        },
      );
    },
    // What a token contract issues: its name and how it counts.
    async cw20(address: string, decimals?: number): Promise<Token> {
      const key = this.key(address);
      const known = this.tokens[key];
      if (known && (decimals === undefined || known.exact)) return known;
      const token = (await this.once(
        'token',
        address,
        async () => {
          const chainId = this.blockchain.current?.chainId;
          const registered = (await this.walletDirectory())?.get('cw20:' + address);
          if (registered) return { ref: address, kind: 'contract', ...registered, exact: true } as Token;
          const info = await this.tokenInfo(address);
          const fallback = !info?.symbol || info.decimals === undefined
            ? await oneAtATime(() => archivedAsset(chainId, address)).catch(() => undefined)
            : undefined;
          const precision = decimals ?? info?.decimals ?? fallback?.decimals;
          return {
            ref: address,
            kind: 'contract',
            symbol: info?.symbol || fallback?.symbol || shortName(address),
            name: info?.name || fallback?.name,
            decimals: precision ?? 0,
            exact: precision !== undefined,
          } as Token;
        },
        (value: Token) => {
          this.tokens[key] = value;
        },
      )) as Token;
      return this.counted(key, token, decimals);
    },
    // The description of a pool, by its token. It is one small read, and says which two tokens the pool trades,
    // which is enough to tell whether reading the pool in full would price anything.
    async describePair(lp: string): Promise<PairInfo | null> {
      const key = this.key(lp);
      if (key in this.pairs) return this.pairs[key];
      const pair = pairOf(lp);
      if (!pair) return null;
      return this.once(
        'pair',
        lp,
        () => this.pairInfo(pair),
        (info) => {
          this.pairs[key] = info;
        },
      );
    },
    // Discover up to POOL_LIMIT candidates from the bank's supply. The supply says which are pool tokens, and
    // how much of each there is. Each is then described, once a lane is opened with something on hand to price;
    // a pool is read in full only where its description says it trades a token that still needs a value for one
    // that has one. A description that fails is left out until asked for again.
    async poolsOnLane(): Promise<string[]> {
      const lane = this.blockchain.chainName;
      if (this.lanePools[lane]) return this.lanePools[lane];
      const running = laneReads.get(lane);
      if (running) return running;
      const read = (async () => {
        if (!this.api || !lane) return [] as string[];
        const kept = this.keptPools(lane);
        if (kept) return kept;
        const supply = new Map<string, string>();
        let key = '';
        for (let page = 0; page < 20; page++) {
          const answer: { supply?: Coin[]; pagination?: { next_key?: string } } = await this.rest(
            `/cosmos/bank/v1beta1/supply?pagination.limit=1000${key ? `&pagination.key=${encodeURIComponent(key)}` : ''}`,
          );
          if (this.blockchain.chainName !== lane) return [];
          for (const coin of answer.supply || []) {
            if (pairOf(coin.denom)) supply.set(coin.denom, coin.amount);
            if (supply.size >= POOL_LIMIT) break;
          }
          key = answer.pagination?.next_key || '';
          if (!key || supply.size >= POOL_LIMIT) break;
        }
        const pools = [...supply].map(([denom, amount]) => {
          // The list is the supply: it is kept, so that each pool is not asked for it again.
          this.supply[this.key(denom)] = BigInt(amount) || null;
          return denom;
        });
        this.laneRead[lane] = 0;
        this.lanePools[lane] = pools;
        const current = () => this.blockchain.chainName === lane;
        void inBatches(pools, AT_ONCE, async (lp) => {
          await this.describePair(lp).catch(() => undefined);
          this.laneRead[lane] += 1;
        }, current).then(() => {
          if (current()) this.keepPools(lane, pools);
          else delete this.lanePools[lane];
        });
        return pools;
      })().finally(() => laneReads.delete(lane));
      laneReads.set(lane, read);
      return read;
    },
    // The lane's pool descriptions as an earlier visit kept them, when that was recent enough.
    keptPools(lane: string): string[] | null {
      try {
        const kept = JSON.parse(localStorage.getItem(`pools-v2-${lane}`) || 'null') as {
          at: number;
          pools: Record<string, PairInfo | null>;
          sides?: Record<string, Token[]>;
        } | null;
        if (!kept || Date.now() - kept.at > POOLS_KEEP) return null;
        const pools = Object.keys(kept.pools);
        if (pools.length > POOL_LIMIT || pools.some((lp) =>
          (kept.pools[lp] && !supportedPoolAssets(kept.pools[lp]?.asset_infos)) ||
          (kept.sides?.[lp]?.length || 0) > POOL_ASSET_LIMIT
        )) return null;
        for (const lp of pools) {
          this.pairs[this.key(lp)] = kept.pools[lp];
          // What the sides are was read on an earlier visit, and is kept as long.
          for (const side of kept.sides?.[lp] || []) {
            this.tokens[this.key(side.ref)] ??= side;
          }
          if (kept.sides?.[lp]) this.sides[this.key(lp)] = kept.sides[lp];
        }
        this.lanePools[lane] = pools;
        this.laneRead[lane] = pools.length;
        return pools;
      } catch {
        return null;
      }
    },
    keepPools(lane: string, pools: string[]) {
      try {
        const described: Record<string, PairInfo | null> = {};
        const sides: Record<string, Token[]> = {};
        for (const lp of pools) {
          described[lp] = this.pairs[this.key(lp)] ?? null;
          if (this.sides[this.key(lp)]) sides[lp] = this.sides[this.key(lp)];
        }
        localStorage.setItem(`pools-v2-${lane}`, JSON.stringify({ at: Date.now(), pools: described, sides }));
      } catch {
        // The browser refused to keep them: the next visit asks for them again.
      }
    },
    // The tokens a pool trades, by its token, without what it holds of them. A pool's description names a token
    // in a contract by a digest, which says nothing of the token, and names no other of a token's name; this
    // does, at a read or two a side.
    async poolSides(lp: string): Promise<Token[]> {
      const key = this.key(lp);
      if (this.sides[key]) return this.sides[key];
      const lane = this.blockchain.chainName;
      return this.once(
        'sides',
        lp,
        async () => {
          const pair = pairOf(lp);
          const info = await this.describePair(lp);
          if (!pair || !info?.asset_infos) return [] as Token[];
          const sides = await Promise.all(
            info.asset_infos.map((asset, index) =>
              this.sideToken(asset, index, pair, info.asset_decimals?.[index]).catch(() => undefined),
            ),
          );
          // A side the lane did not describe is left out: it is not said to price anything.
          return sides.filter((token): token is Token => !!token && token.symbol !== 'Not read');
        },
        (sides) => {
          this.sides[key] = sides;
          if (this.lanePools[lane]) this.keepPools(lane, this.lanePools[lane]);
        },
      ) as Promise<Token[]>;
    },
    // What one side of a pool is.
    async sideToken(
      asset: NonNullable<PairInfo['asset_infos']>[number],
      index: number,
      pair: string,
      decimals?: number,
    ): Promise<Token | undefined> {
      if (asset?.native_token?.denom) return this.describe(asset.native_token.denom, decimals);
      const contract = await this.tokenContract(asset, index, pair);
      return contract ? this.cw20(contract, decimals) : undefined;
    },
    // The pool behind a pool token: what it holds, how much of it there is, and the exchange it belongs to. It is
    // null for a token that looks like a pool token and has no pool behind it.
    async pool(lp: string): Promise<Pool | null> {
      const key = this.key(lp);
      if (key in this.pools) return this.pools[key];
      return this.once('pool', lp, () => this.readPool(lp), (pool) => {
        this.pools[key] = pool;
      }) as Promise<Pool | null>;
    },
    async readPool(lp: string): Promise<Pool | null> {
      const pair = pairOf(lp);
      if (!pair) return null;
      const [info, pairInfo, held, counted] = await Promise.all([
        // What the contract calls itself, as it keeps that: the exchange's name is in it.
        (this.item(pair, 'contract_info') as Promise<{ contract?: string } | null>),
        this.describePair(lp),
        // What the pool holds. A reading that fails is an error, so that it is never taken for an empty pool.
        this.rest(`/cosmos/bank/v1beta1/balances/${pair}?pagination.limit=200`).then((x) => (x.balances || []) as Coin[]),
        this.describe(lp),
      ]);
      if (!pairInfo?.asset_infos) return null;
      const assets = await Promise.all(
        pairInfo.asset_infos.map((asset, index) => this.poolAsset(asset, index, pair, pairInfo, held)),
      );
      const supply = await this.supplyOf(lp).catch(() => null);
      return {
        address: pair,
        lp,
        protocol: protocolOf(info?.contract || ''),
        kind: pairKind(pairInfo.pair_type),
        assets,
        lpDecimals: counted.decimals || 6,
        supply: supply || undefined,
      };
    },
    // The message a pool was started with, where its description is kept when it is not under a name of its own.
    async startedWith(pair: string): Promise<PairInfo | null> {
      const history = await this.rest(`/cosmwasm/wasm/v1/contract/${pair}/history?pagination.limit=5`)
        .then((x) => x.entries || [])
        .catch(() => [] as { operation?: unknown; msg?: unknown }[]);
      for (const entry of history) {
        // A lane tells a contract's first message in one of two shapes: as the message of the entry itself, or
        // under the operation that carried it.
        const init = typeof entry.operation === 'object' && entry.operation !== null ? (entry.operation as { init?: { msg?: unknown } }).init?.msg : entry.msg;
        const msg = typeof init === 'string' ? parse(init) : init;
        if (msg && typeof msg === 'object' && supportedPoolAssets(msg.asset_infos)) return msg as PairInfo;
      }
      return null;
    },
    async pairInfo(pair: string): Promise<PairInfo | null> {
      const word = bytes('pair_info');
      for (const key of [word, Uint8Array.from([...word, 0])]) {
        const found = (await this.stored(pair, key)) as PairInfo | null;
        if (found?.asset_infos) return supportedPoolAssets(found.asset_infos) ? found : null;
      }
      return this.startedWith(pair);
    },
    // One side of a pool: what the token is, and how much of it the pool holds.
    async poolAsset(asset: NonNullable<PairInfo['asset_infos']>[number], index: number, pair: string, pairInfo: PairInfo, held: Coin[]): Promise<PoolAsset> {
      const decimals = pairInfo.asset_decimals?.[index];
      if (asset?.native_token?.denom) {
        const denom = asset.native_token.denom;
        const token = await this.describe(denom, decimals);
        return { token, decimals: decimals ?? token.decimals, reserve: BigInt(held.find((coin) => coin.denom === denom)?.amount || '0') };
      }
      const contract = await this.tokenContract(asset, index, pair);
      // What a contract holds of a token that lives in another contract is in the token's own storage, under the
      // holder's name. Two layouts have been used for that storage, and a token answers under one of them.
      const namespace = bytes('balance');
      const holder = bytes(pair);
      const layouts = [Uint8Array.from([0, namespace.length, ...namespace, ...holder]), Uint8Array.from([...namespace, 0, ...holder])];
      const balance = async () => {
        for (const key of layouts) {
          const value = await this.stored(contract, key);
          if (value !== null) return BigInt(String(value));
        }
        return undefined;
      };
      const [token, reserve] = await Promise.all([
        contract ? this.cw20(contract, decimals) : Promise.resolve<Token | undefined>(undefined),
        contract ? balance() : Promise.resolve(undefined),
      ]);
      return {
        token: token || { ref: '', kind: 'contract', symbol: 'Not read', decimals: decimals ?? 0, exact: decimals !== undefined },
        decimals: decimals ?? token?.decimals ?? 0,
        reserve,
      };
    },
    // The address of a token contract as a pool names it. Some contracts keep it as a digest rather than as
    // text, in which case the message the pool was started with has it.
    async tokenContract(asset: NonNullable<PairInfo['asset_infos']>[number], index: number, pair: string): Promise<string> {
      const named = asset?.token?.contract_addr || '';
      if (ADDRESS.test(named)) return named;
      const start = await this.startedWith(pair);
      const address = start?.asset_infos?.[index]?.token?.contract_addr || '';
      return ADDRESS.test(address) ? address : '';
    },
    // A CW20 LP and its pool have separate accounts. Read either end of the relationship.
    async accountPool(address: string, creator?: string, token?: TokenInfo | null): Promise<Pool | null> {
      const minter = token?.mint?.minter;
      if (this.blockchain.current?.chainId === 'phoenix-1' && (isPoolFactory(creator) || (minter && ADDRESS.test(minter)))) {
        const reader = allianceReader(this.api, AbortSignal.timeout(15000));
        const pair = await reader.cw20Pool(minter || address, minter ? address : undefined).catch(() => null);
        if (pair && supportedPoolAssets(pair.assets)) {
          const lp = minter ? token : await this.tokenInfo(pair.lp);
          if (lp?.mint?.minter !== pair.address || lp.decimals === undefined) return null;
          const assets = await Promise.all(pair.assets.map(async (asset, index) => {
            const side = await this.sideToken(asset, index, pair.address);
            if (!side) throw new Error('Missing pool asset');
            const raw = pair.reserves[index];
            const reserve = side.exact && raw && /^\d+$/.test(raw) ? BigInt(raw) : undefined;
            return { token: side, decimals: side.decimals, reserve };
          }));
          return {
            address: pair.address, lp: pair.lp, protocol: pair.app, assets,
            kind: pair.kind === 'concentrated' ? 'Concentrated liquidity' : pairKind(pair.kind),
            lpDecimals: lp.decimals, supply: lp.total_supply ? BigInt(lp.total_supply) : undefined,
          };
        }
      }
      return token ? null : this.poolAt(address);
    },
    // The pool a pair contract runs, for a page opened on the contract itself.
    async poolAt(contract: string): Promise<Pool | null> {
      const info = await this.pairInfo(contract);
      if (!info?.asset_infos) return null;
      return this.pool(info.liquidity_token?.native_token?.denom || info.liquidity_token?.token?.contract_addr || `factory/${contract}/uLP`);
    },
  },
});
