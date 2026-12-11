import { computed, ref, watch } from 'vue';
import { useBaseStore, useBlockchain, useEndpoint, useMarket, useStakingStore, useTokens } from '@/stores';
import {
  figure,
  pairOf,
  pricesIn,
  shareText,
  shortName,
  tagsOf,
  type Priced,
  type Pool,
  type Token,
} from '@/libs/tokens';
import type { CosmosRestClient } from '@/libs/client';
import type { AuthAccount, Coin } from '@/types';

// One token's share of everything an address holds.
export interface Slice {
  key: string;
  token: Token;
  amount: number;
  value: number;
}
// A line of a holdings table.
export interface Holding {
  // The denomination, or, for a stake, a name of its own.
  ref: string;
  kind: 'pool' | 'token' | 'stake';
  title: string;
  // The tokens the line is about: one, or the two a pool holds. None while the line is still being read.
  faces: Token[];
  tags: string[];
  unit: string;
  amount?: number;
  // What a pool token stands for: the pool's tokens, and how much of each.
  underlying: { token: Token; amount: number }[];
  // In the staking token, through the lane's pools; left out where none of them says.
  value?: number;
  // In dollars, where the market lists the token, or lists the staking token that the pools trade it for; left
  // out where neither says.
  dollars?: number;
  // The line is worth more than the pools behind its rate hold in all, which hold this much of the staking token
  // at most. Its value is that rate applied to the whole holding, not an amount a pool could pay.
  over?: number;
  // No pool trades this token: it took the rate of another of its name, which this says whose.
  alike?: string;
  // No value yet, and the lane's pools are still being read: one may still come.
  pending?: boolean;
  note?: string;
  protocol: string;
  // A page the line opens: the pool's contract, or a validator.
  to?: string;
  // The lane did not describe this one when it was asked.
  failed?: boolean;
}
export interface HoldingGroup {
  key: Holding['kind'];
  title: string;
  rows: Holding[];
  value: number;
  unvalued: number;
  // The same in dollars, and the lines neither the market nor the pools put a price on.
  usd: number;
  unpriced: number;
  // Lines still waiting for the lane's pools to say what they are worth.
  pending: number;
}

// Everything an address holds on a lane, as lines a table shows: its pool tokens as their share of each pool,
// its other tokens, and what it has staked. Values are in the staking token, at the rate of the lane's pools.
export function useHoldings(source: () => string) {
  const blockchain = useBlockchain();
  const staking = useStakingStore();
  const tokens = useTokens();
  // The shell's client of the lane's API. It exists once the shell has chosen an endpoint, and changes with it.
  const client = () => (blockchain as unknown as { rpc?: CosmosRestClient }).rpc;

  // The address is not read yet, is being read, is read, or is not an account this lane knows.
  const state = ref<'idle' | 'loading' | 'ready' | 'unknown'>('idle');
  // The lane is not answering: it has stayed silent for longer than the shell waits before saying so, or it has
  // said nothing at all since it was opened and refused this address too. Either way it has said nothing about
  // the address, which the shell keeps trying its next endpoint for.
  const quiet = computed(() => !useBaseStore().connected && (useEndpoint().silent || state.value === 'unknown'));
  // What the lane says the address is: an account, a contract, a module.
  const record = ref<AuthAccount | null>(null);
  const balances = ref<Coin[]>([]);
  // What the address has coming to it in rewards, and what it has staked. The page reads these its own way.
  const rewards = ref<Coin[]>([]);
  const stakes = ref<Holding[]>([]);
  // The pool tokens the lane did not describe, though asked.
  const failed = ref<Record<string, boolean>>({});

  const chain = computed(() => blockchain.chainName);
  const bond = computed(() => staking.params?.bond_denom || blockchain.current?.assets?.[0]?.base || '');
  const tokenOf = (denom: string): Token | undefined => tokens.tokens[tokens.key(denom)];
  const poolOf = (denom: string): Pool | null | undefined => tokens.pools[tokens.key(denom)];
  const bondToken = computed(() => tokenOf(bond.value));
  watch(
    bond,
    (denom) => {
      if (denom) tokens.describe(denom).catch(() => undefined);
    },
    { immediate: true },
  );

  // Every pool of the lane that has been read in full. Through them every token is priced, wherever the address
  // keeps it: a token on hand is worth what the lane's pools trade it for, the same as one behind a pool token.
  const lanePools = computed(() => tokens.lanePools[chain.value] || []);
  const full = (lp: string) => tokens.pools[tokens.key(lp)];
  const prices = computed(() =>
    pricesIn(
      bond.value,
      lanePools.value.map(full).filter((pool): pool is Pool => !!pool),
    ),
  );
  // The same money arrives by more roads than one, and a pool may trade only one of them: a listed token that no
  // pool trades then takes the lane's rate for its name. Of several, the best backed says it.
  const namesakes = computed(() => {
    const byName = new Map<string, { token: Token; priced: Priced }>();
    for (const [ref, priced] of Object.entries(prices.value)) {
      const token = tokenOf(ref);
      if (!token || token.symbol.includes('…')) continue;
      const seen = byName.get(token.symbol);
      if (!seen || priced.depth > seen.priced.depth) byName.set(token.symbol, { token, priced });
    }
    return byName;
  });

  /* ---------- the same in dollars ---------- */

  const market = useMarket();
  // What one of a token is worth in dollars: what the market gives for it or, through the lane's pools, what the
  // market gives for the staking token it trades for. Nothing where neither says.
  const dollarOf = (token: Token): number | undefined => {
    const listed = market.usd(token.coin, 1);
    if (listed !== undefined) return listed;
    const inBond = prices.value[token.ref]?.price;
    return inBond === undefined ? undefined : market.usd(market.coinOf(bond.value)?.id, inBond);
  };
  // What a holding's parts come to in dollars, or undefined where one of them has no price.
  const dollarsOf = (parts: { token: Token; amount: number }[]): number | undefined => {
    if (!market.priced || !parts.length) return undefined;
    let sum = 0;
    for (const part of parts) {
      const unit = dollarOf(part.token);
      if (unit === undefined || !Number.isFinite(part.amount)) return undefined;
      sum += part.amount * unit;
    }
    return sum;
  };
  // The market is asked for the staking token's coin, and for the coins of the tokens met here.
  watch(
    () => [market.coinOf(bond.value)?.id, ...Object.values(tokens.tokens).map((token) => token.coin)],
    (ids) => void market.load(ids.filter((id): id is string => !!id)),
    { immediate: true },
  );
  // How a line says whose rate it took.
  const whose = (token: Token) =>
    token.channel ? `channel ${token.channel}'s` : token.kind === 'contract' ? "the contract's" : "the lane's own";
  // The names a listed token of the address's still has to find a pool for.
  const seeking = computed(() => {
    const names = new Set<string>();
    for (const coin of balances.value) {
      const token = tokenOf(coin.denom);
      if (token?.listed && !prices.value[coin.denom] && !namesakes.value.has(token.symbol)) names.add(token.symbol);
    }
    return names;
  });
  // The lane's pools are being listed, and are still being described. Until they all are, a token without a
  // value may still get one.
  const listing = ref(false);
  const pricing = computed(() => listing.value || lanePools.value.length > (tokens.laneRead[chain.value] || 0));
  // The tokens the address has: on hand, or behind a pool token it holds.
  const wanted = computed(() => {
    const set = new Set<string>();
    for (const coin of balances.value) {
      const pool = full(coin.denom);
      if (pairOf(coin.denom) && pool !== null) pool?.assets.forEach((asset) => set.add(asset.token.ref));
      else set.add(coin.denom);
    }
    return set;
  });
  // One side of a pool, as the pool's description names it.
  const sideOf = (asset: { native_token?: { denom: string }; token?: { contract_addr: string } }) =>
    asset.native_token?.denom || `contract:${asset.token?.contract_addr || ''}`;
  // What the two sides of a pool are, once its sides have been described, or it has been read in full.
  const sidesOf = (lp: string): Token[] => full(lp)?.assets.map((asset) => asset.token) || tokens.sides[tokens.key(lp)] || [];
  const known = () => new Set(Object.keys(prices.value));
  // The pools of the lane that have not been read in full. One being read stays among them until it is; one whose
  // reading is over, read or refused, is not decided on again on this visit.
  const started = ref<Record<string, boolean>>({});
  const over = ref<Record<string, boolean>>({});
  const described = ref<Record<string, boolean>>({});
  const resting = computed(() => {
    const found: { lp: string; sides: string[] }[] = [];
    if (pricing.value) return found;
    for (const lp of lanePools.value) {
      const sides = tokens.pairs[tokens.key(lp)]?.asset_infos?.map(sideOf) || [];
      if (sides.length && !over.value[lp] && full(lp) === undefined) found.push({ lp, sides });
    }
    return found;
  });
  // What the address still needs a rate for: what it has that has none and, where a pool's sides are known, what
  // that is traded with that has none either. A lane can price a token through a pool behind a pool.
  const needed = computed(() => {
    const priced = known();
    const set = new Set([...wanted.value].filter((ref) => !priced.has(ref)));
    for (let round = 0; round < lanePools.value.length; round++) {
      let more = false;
      for (const lp of lanePools.value) {
        const sideTokens = sidesOf(lp);
        if (!sideTokens.some((token) => set.has(token.ref))) continue;
        for (const token of sideTokens) {
          if (!priced.has(token.ref) && !set.has(token.ref)) {
            set.add(token.ref);
            more = true;
          }
        }
      }
      if (!more) break;
    }
    return set;
  });
  // Something needed that is in a contract, which a pool's description names by a digest.
  const inContract = computed(() => [...needed.value].some((ref) => tokenOf(ref)?.kind === 'contract'));
  // A description names by denomination only what the lane's bank holds: a token in a contract it names by a
  // digest, and nothing says that another of a token's name is a side. The sides of a pool are described where
  // they would say whether it prices anything: of a pool that trades something needed by denomination and
  // something in a contract; and, where something needed is in a contract or a name is sought, of any pool with a
  // side priced, which may trade it.
  const toDescribe = computed(() => {
    if (!needed.value.size && !seeking.value.size) return [];
    const priced = known();
    return resting.value.filter(({ lp, sides }) => {
      if (described.value[lp]) return false;
      const contract = sides.some((side) => side.startsWith('contract:'));
      // It trades something needed by denomination, and something in a contract: what that is says whether the
      // pool prices it.
      if (contract && sides.some((side) => needed.value.has(side))) return true;
      // Something needed is in a contract, or a name is sought: a pool with a side priced may trade it.
      return sides.some((side) => priced.has(side)) && (seeking.value.size > 0 || (inContract.value && contract));
    });
  });
  watch(
    toDescribe,
    (found) => {
      for (const { lp } of found) {
        described.value[lp] = true;
        tokens.poolSides(lp).catch(() => undefined);
      }
    },
    { immediate: true },
  );
  // The pools that would price something the address has: each trades a token that has no value yet, or one of a
  // name sought, for one that has. Each one read can bring more of them to light, a pool behind a pool.
  const candidates = computed(() => {
    const priced = known();
    return resting.value.filter(({ lp, sides }) => {
      const sideTokens = sidesOf(lp);
      const trades = [...sides, ...sideTokens.map((token) => token.ref)];
      return (
        (trades.some((ref) => needed.value.has(ref)) || sideTokens.some((token) => seeking.value.has(token.symbol))) &&
        trades.some((ref) => priced.has(ref))
      );
    });
  });
  // Such pools are read in full as they come to light. Each one read can bring more of them to light, a pool
  // behind a pool.
  watch(
    candidates,
    (found) => {
      for (const { lp } of found) {
        if (started.value[lp]) continue;
        started.value[lp] = true;
        const done = () => {
          over.value[lp] = true;
        };
        tokens.pool(lp).then(done, done);
      }
    },
    { immediate: true },
  );
  // Whether a token is still waiting on the lane's pools to say what it is worth. A pool that would price
  // something the address has may price it too, behind a pool: while any is still to be described or read, it
  // waits.
  const awaiting = (ref: string) => {
    if (pricing.value) return true;
    if (known().has(ref) || !needed.value.has(ref)) return false;
    const describing = resting.value.some(({ lp }) => described.value[lp] && !tokens.sides[tokens.key(lp)]);
    return toDescribe.value.length > 0 || describing || candidates.value.length > 0;
  };
  // What the pools behind a line's value hold at the least pool of its path, when that is less than the line is
  // worth there.
  const behind = (parts: { token: Token; amount: number }[]) => {
    let least: number | undefined;
    for (const part of parts) {
      const priced = prices.value[part.token.ref];
      if (priced && part.amount * priced.price > priced.depth) least = Math.min(least ?? Infinity, priced.depth);
    }
    return least;
  };

  const waiting = (ref: string, kind: Holding['kind']): Holding => ({
    ref,
    kind,
    title: shortName(ref),
    faces: [],
    tags: [],
    unit: '',
    underlying: [],
    protocol: failed.value[ref] ? 'Not read' : 'Reading…',
    failed: failed.value[ref],
  });

  // The pool tokens the address holds, each as its share of the pool behind it.
  const positions = computed<Holding[]>(() =>
    balances.value.flatMap((coin) => {
      if (!pairOf(coin.denom)) return [];
      const pool = poolOf(coin.denom);
      // A token that only looks like a pool token is listed with the other tokens.
      if (pool === null) return [];
      if (!pool) return [waiting(coin.denom, 'pool')];
      const held = BigInt(coin.amount);
      const whole = pool.supply;
      const underlying = pool.assets.map((asset) => ({
        token: asset.token,
        amount: whole && asset.reserve !== undefined ? Number((held * asset.reserve) / whole) / 10 ** asset.decimals : NaN,
      }));
      const value =
        whole && pool.assets.every((asset) => prices.value[asset.token.ref] !== undefined)
          ? underlying.reduce((sum, part) => sum + part.amount * prices.value[part.token.ref].price, 0)
          : undefined;
      return [
        {
          ref: coin.denom,
          kind: 'pool',
          title: pool.assets.map((asset) => asset.token.symbol).join(' · '),
          faces: pool.assets.map((asset) => asset.token),
          tags: ['LP', pool.kind],
          unit: 'LP',
          amount: Number(held) / 10 ** pool.lpDecimals,
          underlying,
          value,
          dollars: dollarsOf(underlying),
          over: value === undefined ? undefined : behind(underlying),
          pending: value === undefined && underlying.some((part) => awaiting(part.token.ref)),
          note: whole ? shareText(held, whole) : 'The lane did not say how much of this pool there is',
          protocol: pool.protocol,
          to: `/${chain.value}/account/${pool.address}`,
        },
      ];
    }),
  );

  // Every other token the address holds, and any it has coming to it in rewards.
  const holdings = computed<Holding[]>(() => {
    const rows: { coin: Coin; reward?: Coin }[] = balances.value.map((coin) => ({ coin }));
    for (const reward of rewards.value) {
      if (!balances.value.some((coin) => coin.denom === reward.denom) && Number(reward.amount) > 0) {
        rows.push({ coin: { denom: reward.denom, amount: '0' }, reward });
      }
    }
    return rows.flatMap(({ coin, reward }) => {
      // A pool token, or one still being read as one, has its line among the pools.
      if (pairOf(coin.denom) && poolOf(coin.denom) !== null) return [];
      const token = tokenOf(coin.denom);
      if (!token) return [waiting(coin.denom, 'token')];
      const amount = Number(coin.amount) / 10 ** token.decimals;
      const namesake =
        !prices.value[coin.denom] && token.listed && token.exact ? namesakes.value.get(token.symbol) : undefined;
      const at = prices.value[coin.denom] || namesake?.priced;
      const value = at ? amount * at.price : undefined;
      // In dollars, the token goes for what the market gives for it; where the market lists nothing under it,
      // for what it goes for in the staking token.
      const listed = market.usd(token.coin, 1);
      const dollars =
        listed !== undefined
          ? amount * listed
          : at !== undefined
            ? market.usd(market.coinOf(bond.value)?.id, amount * at.price)
            : undefined;
      const earned = Number(reward?.amount || 0) / 10 ** token.decimals;
      return [
        {
          ref: coin.denom,
          kind: 'token',
          title: token.symbol,
          faces: [token],
          tags: tagsOf(token),
          unit: token.symbol,
          amount,
          underlying: [],
          value,
          dollars,
          over: at && value !== undefined && value > at.depth ? at.depth : undefined,
          alike: namesake ? whose(namesake.token) : undefined,
          pending: value === undefined && awaiting(coin.denom),
          note: earned > 0 ? `+ ${figure(earned)} reward` : undefined,
          protocol: 'On hand',
        },
      ];
    });
  });

  // The staking token first, then the rest by what it is worth; a line still being read waits at the end.
  const rank = (row: Holding) => [
    row.faces.length ? 0 : 1,
    row.ref === bond.value ? 0 : 1,
    row.value === undefined ? 1 : 0,
    -(row.value ?? row.amount ?? 0),
  ];
  const byWorth = (a: Holding, b: Holding) => {
    const one = rank(a);
    const other = rank(b);
    return one[0] - other[0] || one[1] - other[1] || one[2] - other[2] || one[3] - other[3];
  };
  const sorted = (rows: Holding[]) => [...rows].sort(byWorth);
  const worthOf = (rows: Holding[]) => rows.reduce((sum, row) => sum + (row.value || 0), 0);

  // The lines by what they are, each with what it comes to.
  const groups = computed<HoldingGroup[]>(() =>
    (
      [
        { key: 'pool', title: 'Liquidity pools', rows: sorted(positions.value) },
        { key: 'token', title: 'Tokens', rows: sorted(holdings.value) },
        { key: 'stake', title: 'Staking', rows: stakes.value },
      ] as HoldingGroup[]
    )
      .filter((group) => group.rows.length)
      .map((group) => ({
        ...group,
        value: worthOf(group.rows),
        unvalued: group.rows.filter((row) => row.faces.length && row.value === undefined && !row.pending).length,
        usd: group.rows.reduce((sum, row) => sum + (row.dollars || 0), 0),
        unpriced: group.rows.filter((row) => row.faces.length && row.dollars === undefined && !row.pending).length,
        pending: group.rows.filter((row) => row.pending).length,
      })),
  );
  const all = computed(() => groups.value.flatMap((group) => group.rows));
  const total = computed(() => worthOf(all.value));
  const usdTotal = computed(() => all.value.reduce((sum, row) => sum + (row.dollars || 0), 0));
  // Lines the market and the lane's pools together put no price on.
  const unpriced = computed(
    () => all.value.filter((row) => row.faces.length && row.dollars === undefined && !row.pending).length,
  );
  // Lines no pool on the lane leads to the staking token from.
  const unvalued = computed(
    () => all.value.filter((row) => row.faces.length && row.value === undefined && !row.pending).length,
  );
  // Lines worth more than the pools behind them hold.
  const outweighed = computed(() => all.value.filter((row) => row.over !== undefined).length);
  const inPools = computed(() => ({
    count: positions.value.filter((row) => row.faces.length).length,
    value: worthOf(positions.value),
  }));

  // What the address holds, counted in each token: a pool token as the tokens behind it.
  const composition = computed<Slice[]>(() => {
    const slices = new Map<string, Slice>();
    const add = (token: Token, amount: number, value: number) => {
      const slice = slices.get(token.ref) || { key: token.ref, token, amount: 0, value: 0 };
      slices.set(token.ref, { ...slice, amount: slice.amount + amount, value: slice.value + value });
    };
    for (const row of all.value) {
      const parts = row.underlying.length ? row.underlying : row.faces.map((token) => ({ token, amount: row.amount || 0 }));
      for (const part of parts) {
        const price = prices.value[part.token.ref]?.price;
        add(part.token, part.amount, price !== undefined ? part.amount * price : row.value ? row.value / parts.length : 0);
      }
    }
    return [...slices.values()].sort((a, b) => b.value - a.value || b.amount - a.amount);
  });

  // The same, by where the address keeps it: an exchange's pools, or on hand.
  const allocation = computed(() => {
    const places = new Map<string, number>();
    for (const row of all.value) {
      if (row.value) places.set(row.protocol, (places.get(row.protocol) || 0) + row.value);
    }
    return [...places].map(([protocol, value]) => ({ protocol, value })).sort((a, b) => b.value - a.value);
  });

  async function load() {
    const target = source();
    const lane = chain.value;
    const rpc = client();
    balances.value = [];
    rewards.value = [];
    stakes.value = [];
    failed.value = {};
    listing.value = false;
    record.value = null;
    state.value = 'idle';
    if (!target || !lane) return;
    state.value = 'loading';
    // Until the shell has chosen the lane's API there is nothing to read from. The reading starts by itself once
    // its client is there, and again when the reader moves the lane to another endpoint.
    if (!rpc) return;
    const stale = () => target !== source() || lane !== chain.value || rpc !== client();
    const found = await rpc.getAuthAccount(target).then((x) => x.account, () => null);
    if (stale()) return;
    if (!found) {
      state.value = 'unknown';
      return;
    }
    record.value = found;
    const held = await readBalances(rpc, target).catch(() => [] as Coin[]);
    if (stale()) return;
    balances.value = held;
    state.value = 'ready';
    // The pools of the lane are described in the background, once a visit, when the address holds something
    // besides the staking token: it is through them that anything else is priced.
    started.value = {};
    over.value = {};
    described.value = {};
    listing.value = held.some((coin) => coin.denom !== bond.value);
    if (listing.value) {
      tokens.poolsOnLane().catch(() => undefined).then(() => {
        if (!stale()) listing.value = false;
      });
    }
    // The pools and the tokens are read in the background; each line appears as its own is in.
    const pools = held.filter((coin) => pairOf(coin.denom));
    for (const coin of pools) {
      tokens.pool(coin.denom).then(
        async (pool) => {
          if (pool === null) await tokens.describe(coin.denom).catch(() => undefined);
        },
        () => {
          if (!stale()) failed.value[coin.denom] = true;
        },
      );
    }
    for (const coin of held) {
      if (!pairOf(coin.denom)) {
        tokens.describe(coin.denom).catch(() => {
          if (!stale()) failed.value[coin.denom] = true;
        });
      }
    }
  }
  watch([source, chain, client], load, { immediate: true });

  // Asks for one line again: a read that failed is kept as a failure, never as an answer.
  async function retry(ref: string) {
    delete failed.value[ref];
    if (pairOf(ref)) await tokens.pool(ref).catch(() => (failed.value[ref] = true));
    else await tokens.describe(ref).catch(() => (failed.value[ref] = true));
  }

  return {
    retry,
    state,
    quiet,
    record,
    balances,
    rewards,
    stakes,
    bond,
    bondToken,
    prices,
    positions,
    holdings,
    groups,
    total,
    // What everything comes to in dollars, and what a holding's parts come to where a price is known.
    usdTotal,
    unpriced,
    dollarsOf,
    unvalued,
    outweighed,
    inPools,
    composition,
    allocation,
    reload: load,
  };
}

// An address's balances, every page of them.
async function readBalances(rpc: CosmosRestClient, address: string): Promise<Coin[]> {
  const coins = new Map<string, string>();
  let key = '';
  for (let page = 0; page < 20; page++) {
    const answer = await rpc.request<{ balances?: Coin[]; pagination?: { next_key?: string } }>(
      rpc.registry.bank_balances_address,
      { address },
      `?pagination.limit=300${key ? `&pagination.key=${encodeURIComponent(key)}` : ''}`,
    );
    for (const coin of answer.balances || []) coins.set(coin.denom, coin.amount);
    key = answer.pagination?.next_key || '';
    if (!key) break;
  }
  return [...coins].map(([denom, amount]) => ({ denom, amount }));
}
