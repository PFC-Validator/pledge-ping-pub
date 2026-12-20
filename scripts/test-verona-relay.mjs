import assert from 'node:assert/strict';
import test from 'node:test';
import { duration, summarizeRelay, windows } from '../src/libs/veronaRelay.ts';

const chain = 'xion-mainnet-1';
const route = {
  source: 'osmosis-1',
  destination: chain,
  source_channel: 'channel-89321',
  destination_channel: 'channel-1',
  source_port: 'transfer',
  destination_port: 'transfer',
  packet_count: 9,
  coverage: 'full',
  sent: 9,
  receive: { count: 0 },
  ack: { count: 9 },
  roundtrip: { samples: 9, p50_ms: 8810 },
  timeouts: 0,
};
const report = {
  window_ms: windows['24h'],
  generated_ms: 123456,
  feeds: [{ chain, name: 'Verona', status: 'fresh' }],
  chains: [
    { chain: 'phoenix-1', sent: 100 },
    { chain, sent: 0 },
  ],
  paths: [{ ...route, destination: 'phoenix-1' }, route],
  discovered: [
    {
      ...route,
      source: chain,
      destination: 'osmosis-1',
      source_channel: 'channel-1',
      destination_channel: 'channel-89321',
      sent: 0,
      packet_count: 3,
      receive: { count: 3 },
      coverage: 'partial',
      observed_on: ['osmosis-1'],
    },
  ],
};
test('route flow includes discovered peers and stays separate from Verona-local counts', () => {
  const r = summarizeRelay(report, '24h');
  assert.equal(r.paths.length, 2);
  assert.deepEqual([r.inbound, r.outbound, r.local.sent], [9, 3, 0]);
  assert.equal(r.paths[0].receives, 0);
  assert.equal(r.paths[1].receives, 3);
  assert.equal(r.paths[1].sends, null);
  assert.equal(r.paths[1].acks, null);
  assert.equal(r.paths[1].expiries, null);
  assert.equal(
    r.paths[1].url,
    'https://ibc.pfc.zone/#observed/xion-mainnet-1/osmosis-1/channel-1/channel-89321/transfer/transfer'
  );
  assert.equal(duration(null), '—');
  assert.equal(duration(8810), '8.81 s');
});
test('wrong windows and storage errors cannot masquerade as empty reports', () => {
  assert.throws(() => summarizeRelay(report, '1h'));
  assert.throws(() =>
    summarizeRelay({ ...report, storage_error: true }, '24h')
  );
  const peer = summarizeRelay({ ...report, feeds: [], chains: [] }, '24h');
  assert.ok(peer.warnings.length);
  assert.equal(peer.local, undefined);
  assert.equal(peer.inbound, 9);
});
test('distinguishes historical network gaps from pending and local losses', () => {
  const warning = (extra) =>
    summarizeRelay({ ...report, discovery_truncated: true, ...extra }, '24h')
      .warnings;
  assert.match(
    warning({ discovery_unattributed_gap_ms: 60000 })[0],
    /1970-01-01 00:01 UTC.*unknown/
  );
  assert.match(warning({})[0], /network/);
  const feeds = [
    { ...report.feeds[0], evicted: 120, discovery_evicted: 15 },
    {
      chain: 'other',
      name: 'Other',
      status: 'fresh',
      discovery_repair_pending: 3,
    },
  ];
  assert.deepEqual(warning({ feeds }), ['Replaying blocks for Other.']);
  assert.deepEqual(
    warning({ feeds: [{ ...feeds[0], discovery_last_gap_ms: 60000 }] }),
    ['Discovery gaps recorded for Verona.']
  );
  assert.match(
    warning({ feeds: [{ ...feeds[0], discovery_rejected: 1 }] }).join(' '),
    /Verona reader coverage/
  );
});
