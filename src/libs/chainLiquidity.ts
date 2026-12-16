import type { WindowKey } from './liquidity';

// Phoenix's versioned report uses atomic quantities. Convert to floating point
// only after subtracting balances, and only for ratios and display values.
type Decimal = string | null;
type Position = { Direct: string; Amplified: string };
type Movement = {
  StartHeight: number;
  StartTime: string;
  DeltaUnits: string;
  FlowULuna: Decimal;
  RepricingULuna: Decimal;
};
type Pool = {
  Total: string;
  Unattributed: string;
  Positions: Record<string, Position>;
  ULunaPerUnit: Decimal;
  PriceSource: string;
  Weight: Decimal;
  EstimatedWeeklyLuna: Decimal;
  EstimatedAPRPercent: Decimal;
  EstimatedWeeklyLunaByWallet: Record<string, Decimal> | null;
};
type Group = {
  Pools: Record<string, Pool>;
  Movement?: Partial<Record<'30d' | '90d', Record<string, Movement>>>;
  DistributionChanged: boolean;
};
type Report = {
  Version: number;
  Height: number;
  Time: string;
  Groups: Record<string, Group>;
  Gaps?: string[];
  Rewards?: {
    ObservedWeeklyLuna: Decimal;
    TheoreticalWeeklyLuna: Decimal;
    After: string;
    Through: string;
    Intervals: number;
  };
};

function decimal(value?: Decimal) {
  return typeof value === 'string' && value.trim() && Number.isFinite(Number(value)) ? Number(value) : null;
}
function units(value: string) {
  if (typeof value !== 'string' || !/^-?\d+$/.test(value)) throw new Error('Invalid atomic amount');
  return BigInt(value);
}
function labels(raw?: string) {
  const result = new Map<string, { name: string; app: string }>();
  if (!raw) return result;
  try {
    for (const p of JSON.parse(raw).pools) {
      if (typeof p?.key === 'string' && typeof p.name === 'string')
        result.set(p.key, { name: p.name, app: typeof p.dex === 'string' ? p.dex : '' });
    }
  } catch {
    /* Optional published labels. The asset key always identifies the pool. */
  }
  return result;
}
function comparison(total: bigint, m?: Movement) {
  if (!m || !Number.isSafeInteger(m.StartHeight) || !Number.isFinite(Date.parse(m.StartTime))) return null;
  const delta = units(m.DeltaUnits);
  const opening = total - delta;
  if (opening < 0) throw new Error('Invalid opening balance');
  const flow = decimal(m.FlowULuna);
  const price = decimal(m.RepricingULuna);
  return {
    height: m.StartHeight,
    time: m.StartTime,
    delta,
    percent: opening > 0 ? (100 * Number(delta)) / Number(opening) : null,
    flow: flow === null ? null : flow / 1e6,
    price: price === null ? null : price / 1e6,
  };
}

export function chainReport(data: { tlaLiquidityShadow: string; tlaLiquidity?: { current?: string } }) {
  const r: Report = JSON.parse(data.tlaLiquidityShadow);
  if (r?.Version !== 1 || !Number.isSafeInteger(r.Height) || r.Height <= 0 || !Number.isFinite(Date.parse(r.Time)))
    throw new Error('Unsupported chain report');
  const names = labels(data.tlaLiquidity?.current);
  const rows = Object.entries(r.Groups).flatMap(([group, g]) =>
    Object.entries(g.Pools).map(([key, p]) => {
      const total = units(p.Total);
      const quote = decimal(p.ULunaPerUnit);
      const positions = Object.entries(p.Positions ?? {})
        .map(([address, position]) => {
          const direct = units(position.Direct);
          const amplified = units(position.Amplified);
          return {
            address,
            direct,
            amplified,
            balance: direct + amplified,
            weekly: g.DistributionChanged ? null : decimal(p.EstimatedWeeklyLunaByWallet?.[address]),
          };
        })
        .filter((h) => h.balance > 0)
        .sort((a, b) => Number(b.balance - a.balance));
      const label = names.get(key);
      return {
        id: group + ':' + key,
        group,
        key,
        name: label?.name,
        app: label?.app,
        total,
        positions,
        residual: units(p.Unattributed),
        method: p.PriceSource?.split(':')[0],
        markets:
          p.PriceSource?.split(':')[1]
            ?.split(',')
            .filter((a) => /^terra1[a-z0-9]+$/.test(a)) ?? [],
        staked: quote === null ? null : (Number(total) * quote) / 1e6,
        changed: g.DistributionChanged,
        weight: decimal(p.Weight),
        weekly: g.DistributionChanged ? null : decimal(p.EstimatedWeeklyLuna),
        apr: g.DistributionChanged ? null : decimal(p.EstimatedAPRPercent),
        d30: comparison(total, g.Movement?.['30d']?.[key]),
        d90: comparison(total, g.Movement?.['90d']?.[key]),
      };
    })
  );
  if (!rows.length) throw new Error('No registered pools');
  const rewards = r.Rewards;
  const hours = rewards && (Date.parse(rewards.Through) - Date.parse(rewards.After)) / 3600000;
  return {
    height: r.Height,
    time: r.Time,
    rows,
    gaps: Array.isArray(r.Gaps) ? r.Gaps : [],
    observed: hours && hours > 0 && rewards?.Intervals ? decimal(rewards.ObservedWeeklyLuna) : null,
    hours,
    intervals: rewards?.Intervals,
    theoretical: decimal(rewards?.TheoreticalWeeklyLuna),
  };
}
export type ChainReport = ReturnType<typeof chainReport>;

export function movementSummary(rows: ChainReport['rows'], period: WindowKey) {
  let compared = 0,
    priced = 0,
    flow = 0,
    price = 0;
  for (const row of rows) {
    const m = row[period];
    if (!m) continue;
    compared++;
    // Both contributions must cover the same pool set for the sum to reconcile.
    if (m.flow === null || m.price === null) continue;
    priced++;
    flow += m.flow;
    price += m.price;
  }
  return {
    compared,
    priced,
    flow: priced ? flow : null,
    price: priced ? price : null,
    net: priced ? flow + price : null,
  };
}
