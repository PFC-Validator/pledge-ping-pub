type Reader = {
  chain: string;
  name: string;
  discovery_repair_pending?: number;
  discovery_last_gap_ms?: number;
};

export function relayCoverage(data: {
  feeds: Reader[];
  truncated: boolean;
  discovery_truncated: boolean;
  discovery_unattributed_gap_ms?: number;
}) {
  const warnings: string[] = [];
  if (data.truncated)
    warnings.push('The portal reached its packet history limit.');
  const feeds = data.feeds || [];
  const repairing = feeds.filter((f) => f.discovery_repair_pending);
  const gaps = feeds.filter((f) => f.discovery_last_gap_ms);
  const names = (rows: Reader[]) =>
    rows.map((f) => f.name || f.chain).join(', ');
  if (repairing.length)
    warnings.push('Replaying blocks for ' + names(repairing) + '.');
  if (gaps.length)
    warnings.push('Discovery gaps recorded for ' + names(gaps) + '.');
  const at = data.discovery_unattributed_gap_ms;
  if (at) {
    const time = new Date(at).toISOString().slice(0, 16).replace('T', ' ');
    warnings.push(
      'The portal recorded a discovery gap at ' +
        time +
        ' UTC. The affected chains are unknown.'
    );
  } else if (data.discovery_truncated && !repairing.length && !gaps.length) {
    warnings.push(
      'The portal reports a discovery gap somewhere in the network.'
    );
  }
  return warnings;
}
