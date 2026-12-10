import { computed, ref, watch } from 'vue';
import { useBaseStore, useBlockchain, useEndpoint, useStakingStore, useTokens } from '@/stores';
import { figure, pairOf, pricesIn, shareText, shortName, tagsOf, type Pool, type Token } from '@/libs/tokens';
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
  // In the staking token, through the pools on hand; left out where no pool says.
  value?: number;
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
}

// Everything an address holds on a lane, as lines a table shows: its pool tokens as their share of each pool,
// its other tokens, and what it has staked. Values are in the staking token, through the pools the address is in.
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

  // Every token the address holds, priced in the staking token through the pools it is in.
  const prices = computed(() =>
    pricesIn(
      bond.value,
      balances.value
        .map((coin) => poolOf(coin.denom))
        .filter((pool): pool is Pool => !!pool),
    ),
  );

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
          ? underlying.reduce((sum, part) => sum + part.amount * prices.value[part.token.ref], 0)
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
      const price = prices.value[coin.denom];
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
          value: price !== undefined ? amount * price : undefined,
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
        unvalued: group.rows.filter((row) => row.faces.length && row.value === undefined).length,
      })),
  );
  const all = computed(() => groups.value.flatMap((group) => group.rows));
  const total = computed(() => worthOf(all.value));
  // Lines no pool on the lane leads to the staking token from.
  const unvalued = computed(() => all.value.filter((row) => row.faces.length && row.value === undefined).length);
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
        const price = prices.value[part.token.ref];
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
    unvalued,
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
