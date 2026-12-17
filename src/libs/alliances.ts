import type { NodeClient } from './node';

export interface Alliance {
  denom: string;
  reward_weight: string;
  total_tokens: string;
  is_initialized: boolean;
  reward_start_time: string;
}
export interface Exit {
  id: string;
  label?: string;
  app?: string;
  share: number;
  votes?: number;
  previous?: number;
}
export interface Group {
  denom: string;
  name: string;
  issuer?: string;
  weight: number;
  share: number;
  gauge?: string;
  staking?: string;
  period?: number;
  preview?: { period: number; exits: Exit[] };
  exits: Exit[];
  note?: string;
}

export function groups(assets: Alliance[], time: number): Group[] {
  const rows = assets.map((a) => {
    const [, issuer, token] = a.denom.startsWith('factory/') ? a.denom.split('/') : [];
    const weight = Number(a.reward_weight);
    if (!Number.isFinite(weight) || weight < 0) throw Error('Invalid Alliance weight');
    const active = a.is_initialized && Number(a.total_tokens) > 0 && Date.parse(a.reward_start_time) <= time;
    const name = token === 'vt' ? issuer.slice(0, 12) + '…' : token || a.denom;
    return { denom: a.denom, issuer, name, weight, share: active ? weight : 0, exits: [] };
  });
  // The module expresses every asset's weight relative to native bonded stake.
  const total = rows.reduce((sum, row) => sum + row.share, 1);
  return rows.map((row) => ({ ...row, share: row.share / total })).sort((a, b) => b.share - a.share);
}

interface Contribution {
  group: Group;
  exits: Exit[];
  fraction: number;
}
interface AppTotal {
  app: string;
  fraction: number;
  sources: Contribution[];
}

// Keep fractions of all staking rewards until display. Splits from different
// groups have different denominators and cannot be added directly.
export function rewardsByApp(groups: Group[], destinations: Record<string, { app?: string }>) {
  const totals = new Map<string, AppTotal>();
  let pending = 0;
  let missing = 0;
  for (const group of groups) {
    if (!group.share) continue;
    if (!group.exits.length) missing += group.share;
    for (const exit of group.exits) {
      if (!exit.share) continue;
      const destination = destinations[exit.id];
      if (!exit.app && !destination) {
        pending++;
        continue;
      }
      const app = exit.app || destination.app;
      const fraction = group.share * exit.share;
      if (!app || app === 'Unknown app') {
        missing += fraction;
        continue;
      }
      let total = totals.get(app);
      if (!total) {
        total = { app, fraction: 0, sources: [] };
        totals.set(app, total);
      }
      let source = total.sources.find((item) => item.group === group);
      if (!source) {
        source = { group, exits: [], fraction: 0 };
        total.sources.push(source);
      }
      source.exits.push(exit);
      source.fraction += fraction;
      total.fraction += fraction;
    }
  }
  const rows = pending ? [] : [...totals.values()].sort((a, b) => b.fraction - a.fraction);
  return { rows, pending, missing };
}

export type Projection = 'Per block' | '7 days' | '12 months';

export function projectionRate(rate: { block: number; year: number } | undefined, range: Projection) {
  if (!rate) return NaN;
  if (range === 'Per block') return rate.block;
  return range === '7 days' ? (rate.year * 7) / 365 : rate.year;
}

function movement(now: number, next: number) {
  // A changed mix of pools can leave the app total unchanged within floating-point precision.
  const delta = Math.abs(next - now) < 1e-14 ? 0 : next - now;
  return { now, next, delta };
}

export function appVoteImpact(groups: Group[], destinations: Record<string, { app?: string }>) {
  const funded = groups.filter((g) => g.share > 0);
  const voting = funded.filter((g) => g.staking || g.gauge);
  const period = voting[0]?.preview?.period;
  if (!period || voting.some((g) => g.preview?.period !== period || g.period !== period - 1)) {
    return { message: 'Next-period votes are unavailable or out of sync across funded groups. Refresh to try again.' };
  }
  // Reuse the applied weights. Only groups with a verified gauge change their split.
  const now = rewardsByApp(funded, destinations);
  const next = rewardsByApp(
    funded.map((g) => (g.staking || g.gauge ? { ...g, exits: g.preview!.exits } : g)),
    destinations
  );
  if (now.pending || next.pending) return { message: 'Identifying apps for both periods…' };
  if (now.missing || next.missing) {
    return {
      message:
        'Some allocations could not be attributed. Changes will appear when both periods have complete app data.',
    };
  }

  // Keep both sides of the union so exits to zero and newly funded apps remain visible.
  const apps = new Set([...now.rows, ...next.rows].map((row) => row.app));
  const rows = [...apps]
    .map((app) => {
      const before = now.rows.find((row) => row.app === app);
      const after = next.rows.find((row) => row.app === app);
      const sources = funded
        .map((group) => {
          const current = before?.sources.find((s) => s.group.denom === group.denom);
          const projected = after?.sources.find((s) => s.group.denom === group.denom);
          return { group, ...movement(current?.fraction ?? 0, projected?.fraction ?? 0) };
        })
        .filter((s) => s.now || s.next);
      return { app, sources, ...movement(before?.fraction ?? 0, after?.fraction ?? 0) };
    })
    .sort((a, b) => b.delta - a.delta || b.next - a.next);
  return { period, rows };
}

interface Event {
  type: string;
  attributes: { key: string; value: string }[];
}
interface Results {
  finalize_block_events?: Event[];
  begin_block_events?: Event[];
}
export function netRewards(results: Results) {
  let total = 0;
  let rewards = false;
  let commission = false;
  for (const event of results.finalize_block_events ?? results.begin_block_events ?? []) {
    if (event.type !== 'rewards' && event.type !== 'commission') continue;
    const coins = event.attributes.find((a) => a.key === 'amount')?.value;
    if (coins === undefined) return NaN;
    for (const coin of coins.split(',')) {
      const match = /^(\d+(?:\.\d+)?)uluna$/.exec(coin);
      if (!match) continue;
      if (event.type === 'commission') {
        commission = true;
        total -= Number(match[1]);
      } else {
        rewards = true;
        total += Number(match[1]);
      }
    }
  }
  return rewards && commission && total >= 0 ? total / 1e6 : NaN;
}

export async function sample(
  node: Pick<NodeClient, 'call' | 'time'>,
  height: number,
  time: number,
  signal: AbortSignal
) {
  // Keep the pace window short enough for the rehearsal nodes' retained blocks.
  const distance = Math.min(500, height - 1);
  const start = node.time(height - distance).catch(() => NaN);
  const values: number[] = [];
  for (let i = 0; i < 8 && i < height; i += 2) {
    signal.throwIfAborted();
    const results = await Promise.all(
      [height - i, height - i - 1]
        .filter((h) => h > 0)
        .map((h) =>
          node
            .call<Results>('block_results', { height: String(h) })
            .then(netRewards)
            .catch(() => NaN)
        )
    );
    values.push(...results.filter(Number.isFinite));
  }
  const seconds = (time - (await start)) / distance / 1000;
  const block = values.length >= 3 ? values.reduce((a, b) => a + b, 0) / values.length : NaN;
  return {
    height,
    count: values.length,
    distance,
    seconds,
    block,
    year: seconds > 0 ? (block * 31536000) / seconds : NaN,
  };
}

interface Allocation {
  asset: { native?: string; cw20?: string };
  distribution: string;
  total_vp: string;
}
interface Gauge {
  gauge: string;
  period: number;
  total_gauge_vp: string;
  assets: Allocation[];
}
const assetId = (a: Allocation) => a.asset.cw20 || a.asset.native || '';
export function allocations(applied: Allocation[], gauge?: Gauge): Exit[] {
  const votes = new Map(gauge?.assets.map((a) => [assetId(a), Number(a.total_vp) / Number(gauge.total_gauge_vp)]));
  const exits = applied.map((a) => ({ id: assetId(a), share: Number(a.distribution), votes: votes.get(assetId(a)) }));
  if (
    new Set(exits.map((x) => x.id)).size !== exits.length ||
    exits.some((x) => !x.id || !(x.share >= 0)) ||
    Math.abs(exits.reduce((s, x) => s + x.share, 0) - 1) > 1e-6
  ) {
    throw Error('Incomplete allocation');
  }
  // Retain a newly voted pool even before its first staking allocation.
  for (const [id, fraction] of votes) {
    if (!exits.some((x) => x.id === id)) exits.push({ id, share: 0, votes: fraction });
  }
  return exits.sort((a, b) => b.share - a.share);
}

// A missing pool in a complete next distribution receives zero. Keep it visible for comparison.
export function comparePeriods(now: Exit[], future: Allocation[]): Exit[] {
  const projected = allocations(future);
  const exits = projected.map((e) => ({ ...e, previous: now.find((x) => x.id === e.id)?.share ?? 0 }));
  for (const exit of now) {
    if (!exits.some((x) => x.id === exit.id)) exits.push({ id: exit.id, share: 0, previous: exit.share });
  }
  return exits;
}

const registry = 'terra1hwxg6s732eparz3ys7sa4t5f64ngpd2w8syrca6z7ckv3fs9uqnsvrpcqa';
const nft = 'terra1phr9fngjv7a8an4dhmhd0u0f98wazxfnzccqtyheq4zqrrp4fpuqw3apw9';
const treasury = 'terra16st8yfprkdl06kccktshd3p2vccq93xcn9mkhjl8s4jumyjtd4kqye0me5';

// Phoenix and its rehearsal forks share the original factory addresses. SkeletonSwap
// uses White Whale pool code, so contract names alone would misidentify the app.
// Venue cross-check: https://phoenix-foundation-irregularities.pfc.zone/
export const astroport = 'terra14x9fr055x5hvr48hzy2t4q7kvjvfttsvxusa4xsdcy702mnzsvuqprer8r';
const skeleton = 'terra1f4cr4sr5eulp3f2us8unu6qv8a5rhjltqsg7ujjx6f2mrlqh923sljwhn3';
const lending = 'terra1y6hfmr3lxxj6srduhlfz96x7sga2984pr757a0nrfuqxa9rqxapqcjv4zz';

type AssetInfo = { native_token?: { denom: string }; token?: { contract_addr: string } };
interface Pair {
  contract_addr: string;
  liquidity_token: string | AssetInfo;
  pair_type?: Record<string, unknown>;
  asset_infos: AssetInfo[];
}

export const isPoolFactory = (address?: string) => address === astroport || address === skeleton;

export function allianceReader(endpoint: string, signal: AbortSignal) {
  async function get<T>(path: string): Promise<T> {
    const response = await fetch(endpoint.replace(/\/$/, '') + path, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });
    if (!response.ok) throw Error('Read failed');
    return response.json();
  }
  async function smart<T>(address: string, query: string, params = {}) {
    const message = encodeURIComponent(btoa(JSON.stringify({ [query]: params })));
    return (await get<{ data: T }>('/cosmwasm/wasm/v1/contract/' + address + '/smart/' + message)).data;
  }
  async function list(time: number) {
    const assets: Alliance[] = [];
    let key = '';
    do {
      const page = await get<{ alliances: Alliance[]; pagination?: { next_key?: string } }>(
        '/terra/alliances?pagination.limit=100' + (key ? '&pagination.key=' + encodeURIComponent(key) : '')
      );
      assets.push(...page.alliances);
      key = page.pagination?.next_key || '';
    } while (key);
    return groups(assets, time);
  }
  async function routes(rows: Group[]) {
    const addresses: Record<string, string> = await smart<[string, string][]>(registry, 'all_addresses')
      .then((entries) => Object.fromEntries(entries))
      .catch(() => ({}));
    const gauge = addresses.ASSET_GAUGE;
    const gauges = gauge ? smart<Gauge[]>(gauge, 'distributions').catch(() => []) : Promise.resolve([]);
    const upcoming = gauge
      ? smart<Gauge[]>(gauge, 'distributions', { time: 'next' }).catch(() => [])
      : Promise.resolve([]);
    await Promise.all(
      rows.map(async (row) => {
        if (row.issuer === treasury) row.name = 'Phoenix treasury';
        const key = Object.keys(addresses).find((k) => k.startsWith('CONNECTOR__') && addresses[k] === row.issuer);
        try {
          if (key && row.issuer) {
            const lane = key.slice('CONNECTOR__'.length);
            row.name = 'TLA-' + lane[0].toUpperCase() + lane.slice(1);
            row.gauge = gauge;
            row.staking = addresses['ASSET_STAKING__' + lane];
            if (!row.staking) throw Error();
            const [config, applied, all, next] = await Promise.all([
              smart<{ alliance_token_denom: string; fee: string; reward_denom: string }>(row.issuer, 'config'),
              smart<Allocation[]>(row.staking, 'reward_distribution'),
              gauges,
              upcoming,
            ]);
            if (
              config.alliance_token_denom !== row.denom ||
              config.reward_denom !== 'uluna' ||
              Number(config.fee) !== 0
            )
              throw Error();
            const current = all.find((g) => g.gauge === lane);
            row.period = current?.period;
            row.exits = allocations(applied, current);
            const future = next.find((g) => g.gauge === lane);
            if (future && current && future.period === current.period + 1) {
              try {
                row.preview = { period: future.period, exits: comparePeriods(row.exits, future.assets) };
              } catch {
                /* Keep the applied split when the forthcoming vote is incomplete. */
              }
            }
          } else if (row.issuer === nft) {
            const cfg = await smart<{ dao_treasury_share: string; dao_treasury_address: string; asset_denom: string }>(
              nft,
              'config'
            );
            const share = Number(cfg.dao_treasury_share);
            if (cfg.asset_denom !== row.denom || !cfg.dao_treasury_address || !(share >= 0 && share <= 1))
              throw Error();
            row.exits = [
              { id: nft, app: 'Alliance DAO', label: 'NFT backing', share: 1 - share },
              { id: cfg.dao_treasury_address, app: 'Alliance DAO', label: 'DAO treasury', share },
            ];
          } else if (row.share) row.note = 'Downstream destinations are unknown for this asset.';
        } catch {
          row.note = 'Could not verify this contract’s reward split.';
        }
      })
    );
  }
  async function creator(address: string) {
    const result = await get<{ contract_info: { creator: string } }>(
      '/cosmwasm/wasm/v1/contract/' + encodeURIComponent(address)
    );
    return result.contract_info.creator;
  }

  async function destination(id: string, nativePair: string): Promise<{ app: string; address: string; assets?: AssetInfo[] } | undefined> {
    if (!nativePair && !id.startsWith('terra1')) return;
    const address = nativePair || (await smart<{ minter?: string } | null>(id, 'minter').catch(() => null))?.minter;
    if (!address) {
      if ((await creator(id)) === lending) return { app: 'Credia lending', address: id };
      return;
    }
    const pool = await pairAt(address);
    if (pool?.lp === id) return pool;
  }

  async function pairAt(address: string) {
    const [pair, factory] = await Promise.all([smart<Pair>(address, 'pair'), creator(address).catch(() => '')]);
    const token = pair.liquidity_token;
    const lp = typeof token === 'string' ? token : (token?.token?.contract_addr ?? token?.native_token?.denom);
    if (pair.contract_addr !== address || !lp) return;
    const app = factory === astroport ? 'Astroport' : factory === skeleton ? 'SkeletonSwap' : 'Unknown app';
    const type = pair.pair_type;
    const kind = typeof type?.custom === 'string' ? type.custom : Object.keys(type || {})[0];
    return { app, address, assets: pair.asset_infos, lp, kind };
  }

  // Only follow a CW20 minter if its factory and the reverse link to the token agree.
  async function cw20Pool(address: string, expectedLP?: string) {
    const pair = await pairAt(address);
    if (!pair || pair.app === 'Unknown app' || !pair.lp.startsWith('terra1') || (expectedLP && pair.lp !== expectedLP)) return;
    const pool = await smart<{ assets: { info: AssetInfo; amount: string }[] }>(address, 'pool').catch(() => null);
    const ref = (asset: AssetInfo) => asset.native_token?.denom || asset.token?.contract_addr;
    const reserves = pair.assets.map((asset) => pool?.assets?.find((row) => ref(row.info) === ref(asset))?.amount);
    return { ...pair, reserves };
  }
  return { list, routes, destination, cw20Pool };
}
