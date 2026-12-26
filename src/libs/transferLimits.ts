// The limits v2.23 can put on IBC transfers (ibc-go's rate-limiting module). Each covers one token on one channel:
// over a window of hours, what leaves less what arrives may not pass a share of the token's supply, and the same
// the other way round. A transfer that would pass it is refused until the window starts again.

export interface LimitAnswer {
  path: { denom: string; channel_or_client_id: string };
  quota: { max_percent_send: string; max_percent_recv: string; duration_hours: string };
  flow: { inflow: string; outflow: string; channel_value: string };
}
// One direction of a limit: the most that may pass in all, and what still may.
export interface Side { cap: bigint; left: bigint; percent: number }
export interface TransferLimit {
  denom: string;
  channel: string;
  hours: number;
  // Neither is set where the chain counted no supply when the window began: it then lets everything through.
  send?: Side;
  receive?: Side;
}
export interface TransferLimits { limits: TransferLimit[]; blocked: string[] }

const whole = (value: unknown) => {
  if (typeof value !== 'string' || !/^\d{1,78}$/.test(value)) throw new Error('Invalid transfer limit');
  return BigInt(value);
};

export function limitOf({ path, quota, flow }: LimitAnswer): TransferLimit {
  const value = whole(flow.channel_value);
  const out = whole(flow.outflow);
  const into = whole(flow.inflow);
  const side = (percent: string, net: bigint): Side | undefined => {
    if (!value) return undefined;
    const cap = (value * whole(percent)) / 100n;
    const left = cap - net;
    return { cap, left: left > 0n ? left : 0n, percent: cap > 0n ? Math.max(0, Math.min(100, Number((left * 1000n) / cap) / 10)) : 0 };
  };
  return {
    denom: path.denom,
    channel: path.channel_or_client_id,
    hours: Number(quota.duration_hours) || 0,
    send: side(quota.max_percent_send, out - into),
    receive: side(quota.max_percent_recv, into - out),
  };
}

// The limits in force, or nothing on a chain without the module.
export async function loadLimits(endpoint: string, signal: AbortSignal): Promise<TransferLimits | undefined> {
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(10000)]);
  const get = async (path: string) => {
    const response = await fetch(endpoint + '/ibc/apps/rate-limiting/v1/' + path, {
      signal: timeout, credentials: 'omit', cache: 'no-store',
    });
    if (response.status === 404 || response.status === 501) return undefined;
    if (!response.ok) throw new Error('Transfer limits query failed');
    return response.json();
  };
  const [limits, blocked] = await Promise.all([get('ratelimits'), get('ratelimit/blacklisted_denoms')]);
  if (!limits) return undefined;
  if (!Array.isArray(limits.rate_limits) || !Array.isArray(blocked?.denoms)) throw new Error('Invalid transfer limits');
  return { limits: limits.rate_limits.map(limitOf), blocked: blocked.denoms };
}
