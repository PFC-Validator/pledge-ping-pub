export const windows = {
  '1h': 3600000,
  '6h': 21600000,
  '24h': 86400000,
  '7d': 604800000,
};
export type Period = keyof typeof windows;
const chain = 'xion-mainnet-1';
export const portal = 'https://ibc.pfc.zone/#chain/' + chain;
type Timing = {
  count: number;
  samples: number;
  p50_ms: number | null;
  p95_ms: number | null;
  mean_ms: number | null;
};
type Legs = { receive: Timing; ack: Timing };
type Traffic = Legs & {
  roundtrip: Timing;
  sent: number;
  timeouts: number;
  active_relayers: number;
};
type Identity = Legs & {
  name?: string;
  signer?: string;
  label?: string;
  software?: string;
};
type Local = Traffic & {
  chain: string;
  operators: Identity[];
  relayers: Identity[];
  groups: Identity[];
  software: Identity[];
};
type Feed = {
  chain: string;
  name: string;
  status: string;
  height: number;
  gaps: number;
  rejected: number;
  evicted: number;
  discovery_status: string;
  discovery_gaps: number;
};
type Route = Traffic & {
  source: string;
  destination: string;
  source_name?: string;
  destination_name?: string;
  source_channel: string;
  destination_channel: string;
  source_port: string;
  destination_port: string;
  packet_count: number;
  last_seen_ms: number;
  coverage: 'full' | 'partial';
  observed_on?: string[];
};
type Report = {
  feeds: Feed[];
  chains: Local[];
  paths: Route[];
  discovered?: Route[];
  window_ms: number;
  generated_ms: number;
  truncated: boolean;
  discovery_truncated: boolean;
  storage_error: boolean;
};

export function duration(ms?: number | null) {
  if (ms == null || !Number.isFinite(ms)) return '—';
  if (ms >= 60000) return (ms / 60000).toFixed(1) + ' min';
  return (ms / 1000).toFixed(2) + ' s';
}
function routeUrl(p: Route, discovered: boolean) {
  const parts = [p.source, p.destination, p.source_channel];
  if (discovered)
    parts.push(p.destination_channel, p.source_port, p.destination_port);
  return (
    'https://ibc.pfc.zone/#' +
    (discovered ? 'observed/' : 'path/') +
    parts.map(encodeURIComponent).join('/')
  );
}
function valid(n: number) {
  return Number.isSafeInteger(n) && n >= 0;
}
export function summarizeRelay(data: Report, period: Period) {
  if (
    data.window_ms !== windows[period] ||
    !valid(data.generated_ms) ||
    !data.generated_ms ||
    data.storage_error
  )
    throw Error('No relay report');
  const feed = data.feeds.find((f) => f.chain === chain);
  const local = data.chains.find((f) => f.chain === chain);
  const names = new Map(data.feeds.map((f) => [f.chain, f.name]));
  const rows = (paths: Route[], discovered: boolean) =>
    paths
      .filter((p) => p.source === chain || p.destination === chain)
      .map((p) => {
        const packets = p.packet_count ?? p.sent;
        if (!valid(packets) || !['full', 'partial'].includes(p.coverage))
          throw Error('Invalid route');
        const sees = (id: string) =>
          p.coverage === 'full' || p.observed_on?.includes(id);
        const end = (port: string, c: string) =>
          port && port !== 'transfer' ? port + '/' + c : c;
        return {
          ...p,
          packets,
          inbound: p.destination === chain,
          url: routeUrl(p, discovered),
          from: names.get(p.source) || p.source_name || p.source,
          to: names.get(p.destination) || p.destination_name || p.destination,
          channels:
            end(p.source_port, p.source_channel) +
            ' → ' +
            end(p.destination_port, p.destination_channel),
          sends: sees(p.source) ? p.sent : null,
          receives: sees(p.destination) ? p.receive.count : null,
          acks: sees(p.source) ? p.ack.count : null,
          expiries: sees(p.source) ? p.timeouts : null,
        };
      });
  const paths = [
    ...rows(data.paths, false),
    ...rows(data.discovered || [], true),
  ].sort((a, b) => b.packets - a.packets);
  const count = (inbound: boolean) =>
    paths.reduce((n, p) => n + (p.inbound === inbound ? p.packets : 0), 0);
  const warnings: string[] = [];
  if (data.truncated || data.discovery_truncated)
    warnings.push('The portal omitted some records.');
  if (!feed || feed.status !== 'fresh' || !local)
    warnings.push('Local observations may be missing.');
  if (
    feed &&
    (feed.gaps ||
      feed.rejected ||
      feed.evicted ||
      feed.discovery_gaps ||
      (feed.discovery_status && feed.discovery_status !== 'fresh'))
  )
    warnings.push('Verona reader coverage is incomplete.');
  const affected = data.feeds.filter(
    (f) =>
      f.chain !== chain &&
      f.status !== 'fresh' &&
      paths.some((p) => p.source === f.chain || p.destination === f.chain)
  );
  if (affected.length)
    warnings.push(
      'Delayed readers · ' + affected.map((f) => f.name).join(', ')
    );
  return {
    feed,
    local,
    paths,
    warnings,
    generated: data.generated_ms,
    inbound: count(true),
    outbound: count(false),
  };
}
