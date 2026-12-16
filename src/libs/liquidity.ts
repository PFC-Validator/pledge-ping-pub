// Phoenix TLA snapshots. Pool comparisons and wallet comparisons have different baselines.
export const snapshotRoot = 'https://raw.githubusercontent.com/thealliancedao/tla-core/main/tla-whales/';
export type WindowKey = 'd30' | 'd90';
export const cohorts = {
  left: 'Left',
  cut: 'Reduced',
  same: 'Held steady',
  added: 'Added',
  new: 'New',
};
export type Cohort = keyof typeof cohorts;
export interface Point {
  d: string;
  staked_usd: number;
  weekly_rewards_usd: number;
  apr_pct: number;
}
interface Comparison extends Point {
  change_usd: number;
  because: { liquidity_usd: number; price_usd: number; pools_dropped_usd: number; pools_joined_usd: number };
}
interface Stake {
  usd: number;
  lp: number;
  apr_pct: number;
}
interface Pool {
  key: string;
  name: string;
  bucket: string;
  dex: string;
  now: Stake & { weekly_rewards_usd: number };
  d30: Stake | null;
  d90: Stake | null;
  holders?: { now: { n: number; top1_pct: number } } | null;
}
interface WalletSummary {
  since: string;
  read_at: string;
  now: { accounts_n: number; top_pct: number[] };
  then: { accounts_n: number; top_pct: number[] };
  rewards_now: { top_pct: number[] };
  earning: { since: string } & Record<
    'about_the_same' | Exclude<Cohort, 'same'>,
    {
      accounts: number;
      luna_wk_then: number;
      luna_wk_now: number;
    }
  >;
}
interface Report {
  as_of: string;
  now: Point & { luna_usd?: number };
  d30: Comparison;
  d90: Comparison;
  series: Point[];
  pools: Pool[];
  holders?: WalletSummary;
  repaired_pool_days?: number;
}
interface Position {
  a: string;
  pct: number;
  direct_pct?: number;
  amp_pct?: number;
}
interface Ownership {
  capturedAt: string;
  counts?: { failed: number; limit_reached: boolean };
  pools: {
    key: string;
    holders: Position[];
    complete: boolean;
    not_attributed?: { direct_pct: number; amp_pct: number };
  }[];
}
interface Earnings {
  since: string;
  as_of: string;
  accounts: Record<string, { c: Cohort; usd: [number, number]; luna_wk: [number, number] }>;
}
export interface Liquidity {
  report: Report;
  current?: Ownership;
  earning?: Earnings;
  coverage?: string;
  gaps: string[];
  source: 'Phoenix GraphQL' | 'TLA snapshots';
}
const finite = Number.isFinite;
const date = (d: string) => /^\d{4}-\d\d-\d\d$/.test(d) && finite(Date.parse(d));
const amount = (n: number) => finite(n) && n >= 0;
const wallet = (s: string) => typeof s === 'string' && /^terra1[a-z0-9]{38,58}$/.test(s);
const point = (p: Point) => p && date(p.d) && amount(p.apr_pct) && amount(p.staked_usd) && amount(p.weekly_rewards_usd);
const stake = (p: Stake) => p && amount(p.usd) && amount(p.lp) && amount(p.apr_pct);
const triple = (ns: number[]) => Array.isArray(ns) && ns.length === 3 && ns.every(amount);
export const cohortKeys = Object.keys(cohorts) as Cohort[];

function comparison(w: Comparison, now: Point) {
  if (!point(w) || w.d >= now.d || !finite(w.change_usd) || !w.because) return false;
  const b = w.because;
  const changes = [b.liquidity_usd, b.price_usd, b.pools_dropped_usd, b.pools_joined_usd];
  // The feed rounds each component separately to whole dollars.
  return (
    changes.every(finite) &&
    Math.abs(changes.reduce((sum, v) => sum + v, 0) - w.change_usd) <= 3 &&
    Math.abs(now.staked_usd - w.staked_usd - w.change_usd) <= 2
  );
}
function summaryValid(h: WalletSummary) {
  return (
    date(h.since) &&
    finite(Date.parse(h.read_at)) &&
    amount(h.now?.accounts_n) &&
    amount(h.then?.accounts_n) &&
    triple(h.now.top_pct) &&
    triple(h.then.top_pct) &&
    triple(h.rewards_now?.top_pct) &&
    date(h.earning?.since) &&
    cohortKeys.every((key) => {
      const c = h.earning[key === 'same' ? 'about_the_same' : key];
      return c && amount(c.accounts) && amount(c.luna_wk_then) && amount(c.luna_wk_now);
    })
  );
}
function reportData(r: Report) {
  if (
    !r ||
    !point(r.now) ||
    r.now.d !== r.as_of ||
    !comparison(r.d30, r.now) ||
    !comparison(r.d90, r.now) ||
    (r.now.luna_usd != null && !amount(r.now.luna_usd)) ||
    !Array.isArray(r.series) ||
    !r.series.every(point) ||
    !Array.isArray(r.pools) ||
    !r.pools.every(
      (p) =>
        p &&
        [p.key, p.name, p.dex, p.bucket].every((v) => typeof v === 'string' && v) &&
        stake(p.now) &&
        amount(p.now.weekly_rewards_usd) &&
        (p.d30 === null || stake(p.d30)) &&
        (p.d90 === null || stake(p.d90)) &&
        (!p.holders || (amount(p.holders.now?.n) && amount(p.holders.now.top1_pct)))
    )
  )
    throw new Error('Incomplete liquidity report');
  return { ...r, holders: r.holders && summaryValid(r.holders) ? r.holders : undefined };
}
function optional<T>(data: unknown, valid: (v: T) => boolean): T | undefined {
  try {
    const v = typeof data === 'string' ? JSON.parse(data) : data;
    if (v && valid(v as T)) return v as T;
  } catch {
    /* Missing drill-down data must not hide the pool comparison. */
  }
}
export function liquidityData(
  thenNow: unknown,
  current: unknown,
  earning: unknown,
  source: Liquidity['source']
): Liquidity {
  const report = reportData(typeof thenNow === 'string' ? JSON.parse(thenNow) : (thenNow as Report));
  const matches = (at: string) => !!at && at === report.holders?.read_at && at.slice(0, 10) === report.as_of;
  return {
    report,
    source,
    gaps: [],
    current: optional<Ownership>(
      current,
      (c) =>
        matches(c.capturedAt) &&
        Array.isArray(c.pools) &&
        c.pools.every(
          (p) =>
            typeof p.key === 'string' &&
            Array.isArray(p.holders) &&
            p.holders.every((h) => wallet(h.a) && amount(h.pct) && amount(h.direct_pct ?? 0) && amount(h.amp_pct ?? 0))
        )
    ),
    earning: optional<Earnings>(
      earning,
      (e) =>
        e.as_of === report.as_of &&
        !!report.holders &&
        e.since === report.holders.earning.since &&
        !!e.accounts &&
        typeof e.accounts === 'object' &&
        !Array.isArray(e.accounts) &&
        Object.entries(e.accounts).every(
          ([a, v]) =>
            wallet(a) &&
            cohortKeys.includes(v.c) &&
            [v.usd, v.luna_wk].every((pair) => Array.isArray(pair) && pair.length === 2 && pair.every(amount))
        )
    ),
  };
}

async function request(signal: AbortSignal, url: string, data?: string) {
  const response = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.any([signal, AbortSignal.timeout(data ? 4500 : 10000)]),
    ...(data ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: data } : {}),
  });
  if (!response.ok) throw new Error('Liquidity service unavailable');
  return response.json();
}

const graphql = 'https://graphql.phoenix.pfc.zone/graphql';

export async function loadChainReport(signal: AbortSignal) {
  const response = await request(
    signal,
    graphql,
    JSON.stringify({ query: 'query ChainLiquidity { tlaLiquidityShadow tlaLiquidity { current } }' })
  );
  return response.data;
}

export async function loadLiquidity(signal: AbortSignal) {
  try {
    const response = await request(
      signal,
      graphql,
      JSON.stringify({ query: 'query Liquidity { tlaLiquidity { thenNow current earning coverage gaps asOf } }' })
    );
    const { thenNow, current, earning, coverage, gaps, asOf } = response.data.tlaLiquidity;
    const result = liquidityData(thenNow, current, earning, 'Phoenix GraphQL');
    if (asOf && asOf !== result.report.as_of) throw new Error('Conflicting snapshot dates');
    if (typeof coverage === 'string') result.coverage = coverage;
    if (Array.isArray(gaps)) result.gaps = gaps.filter((v) => typeof v === 'string');
    return result;
  } catch {
    signal.throwIfAborted();
    // A rolling backend upgrade can leave the field unavailable. Never combine sources.
    const [report, current, earning] = await Promise.all(
      ['then-now', 'current', 'earning'].map((name) =>
        request(signal, snapshotRoot + name + '.json').catch(() => undefined)
      )
    );
    signal.throwIfAborted();
    const result = liquidityData(report, current, earning, 'TLA snapshots');
    const status = result.current?.counts;
    if (status?.failed) result.gaps.push('Failed requests during the holder snapshot · ' + status.failed);
    if (status?.limit_reached) result.gaps.push('The holder snapshot reached the provider’s request limit.');
    return result;
  }
}

// Value the change in LP units at the final LP price. Joining the list isn't a deposit.
export function movement(p: Pool, window: WindowKey) {
  const old = p[window];
  if (!old || old.lp === 0 || p.now.lp === 0) return;
  return { usd: ((p.now.lp - old.lp) * p.now.usd) / p.now.lp, pct: 100 * (p.now.lp / old.lp - 1) };
}
export function bridge(r: Report, window: WindowKey) {
  const start = r[window];
  const b = start.because;
  let value = start.staked_usd;
  function step(label: string, delta: number) {
    const from = value;
    value += delta;
    return { label, from, to: value, delta };
  }
  return [
    { label: start.d, from: 0, to: value, delta: null },
    step('LP units', b.liquidity_usd),
    step('Prices', b.price_usd),
    step('Pools removed', b.pools_dropped_usd),
    step('Pools added', b.pools_joined_usd),
    { label: r.now.d, from: 0, to: r.now.staked_usd, delta: null },
  ];
}
export function samples(r: Report, window: WindowKey) {
  const start = r[window];
  return [
    start,
    ...r.series.filter((s) => s.d > start.d && s.d < r.now.d).sort((a, b) => a.d.localeCompare(b.d)),
    r.now,
  ];
}
