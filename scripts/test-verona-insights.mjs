import assert from 'node:assert/strict';
import test from 'node:test';
import { concentration } from '../src/libs/votingPower.ts';
import { activity, summarize } from '../src/libs/veronaActivity.ts';
import { extend, units } from '../src/libs/veronaReader.ts';

const alice = 'xion1' + 'a'.repeat(38),
  bob = 'xion1' + 'b'.repeat(38),
  wallet = 'xion1' + 'c'.repeat(58);
const event = (type, fields) => ({
  type,
  attributes: Object.entries(fields).map(([key, value]) => ({ key, value })),
});
const row = (events, overrides = {}) => ({
  hash: 'A'.repeat(64),
  height: 74,
  index: 0,
  blockTime: '2026-12-18T12:00:00Z',
  code: '0',
  veronaEvents: JSON.stringify(events),
  ...overrides,
});
const fees = [
  event('use_feegrant', { granter: alice, grantee: bob }),
  event('tx', { fee_payer: alice, fee: '500uxion' }),
  event('tx', { acc_seq: bob + '/1' }),
];
const setup = [
  ...fees,
  event('set_feegrant', { granter: alice, grantee: wallet }),
  event('wasm-create_abstract_account', { _contract_address: wallet, authenticator_kind: 'EthWallet' }),
  event('abstractaccount.v1.EventAccountRegistered', {
    contract_addr: JSON.stringify(wallet),
    creator: JSON.stringify(alice),
    code_id: '"5"',
  }),
  event('execute', { _contract_address: wallet }),
];
test('registration and sponsorship distinguish grantee, signer, creator and paying sponsor', () => {
  const a = activity(row(setup));
  assert.deepEqual(a.registrations, [
    { address: wallet, creator: alice, code: '5', auth: 'EthWallet', sponsor: alice },
  ]);
  assert.deepEqual(a.accounts, [bob]);
  const b = activity(row(setup, { code: '3', blockTime: '2026-12-19T00:00:00Z' }));
  const stats = summarize([b, a]);
  assert.equal(stats.returning, 1);
  assert.equal(stats.registrations.length, 1);
  assert.deepEqual(stats.contracts, [[wallet, 1]]);
  assert.equal(stats.sponsors[0][1].spent, 1000n);
  assert.deepEqual([...stats.sponsors[0][1].users], [bob]);
  assert.deepEqual([...stats.sponsors[0][1].grants], [wallet]);
  assert.equal(units(123456789012345678901n), '123,456,789,012,345.678901');
});
test('legacy reader drops authentication material and returns the same account', () => {
  const raw = setup.map((e) =>
    e.type === 'wasm-create_abstract_account'
      ? event(e.type, { _contract_address: wallet, authenticator: '{"EthWallet":{"signature":"unused"}}' })
      : e
  );
  const old = activity(row([], { veronaEvents: undefined, result: JSON.stringify({ events: raw }) }));
  assert.deepEqual(old, activity(row(setup)));
});
test('ack time is paired by both transfer endpoints and sequence, relayer by message index', () => {
  const p = {
    packet_src_port: 'transfer',
    packet_dst_port: 'transfer',
    packet_src_channel: 'channel-1',
    packet_dst_channel: 'channel-89321',
    packet_sequence: '99',
    msg_index: '1',
  };
  const send = activity(
    row([
      event('send_packet', {
        ...p,
        packet_data_hex: Buffer.from('{"amount":"27","denom":"uxion"}').toString('hex'),
      }),
    ])
  );
  const ack = activity(
    row(
      [
        event('message', { action: '/ibc.core.channel.v1.MsgAcknowledgement', msg_index: '1', sender: bob }),
        event('acknowledge_packet', p),
        event('acknowledge_packet', { ...p, packet_src_channel: 'channel-2', msg_index: '2' }),
      ],
      { blockTime: '2026-12-18T12:00:08.500Z' }
    )
  );
  const s = summarize([ack, send]);
  assert.equal(s.packets[0].seconds, 8.5);
  assert.equal(s.packets[1].seconds, undefined);
  assert.equal(s.packets[2].amount, '27');
  assert.deepEqual(s.relayers, [[bob, { count: 1, acks: 1, timeouts: 0, received: 0 }]]);
});
test('one third can block a commit, exactly two thirds cannot commit', () => {
  const c = concentration([1, 2, 3].map((n) => ({ key: String(n), power: 5 })));
  assert.deepEqual([c.third, c.quorum, c.gini, c.effective], [1, 3, 0, 3]);
  assert.throws(() => concentration([]));
  assert.throws(() =>
    concentration([
      { key: 'a', power: 3 },
      { key: 'a', power: 9 },
    ])
  );
});
test('archive pages pin the height, follow cursors, and reject another network', async (t) => {
  const state = { first: 1, last: 74, start: '2026-12-18T00:00:00Z', before: '', legacy: false, rows: [] };
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { query } = JSON.parse(init.body);
    assert.equal(url, '/graphql');
    assert.match(query, /maxHeight:74/);
    calls++;
    if (calls === 2) assert.match(query, /before:"74:0"/);
    return Response.json({
      data: {
        archive: { chainId: calls > 2 ? 'phoenix-1' : 'xion-mainnet-1' },
        transactionHistory: { next: calls === 1 ? '74:0' : '', items: [row([], { height: 75 - calls })] },
      },
    });
  });
  const signal = new AbortController().signal;
  assert.deepEqual(
    (await extend(state, signal)).rows.map((t) => t.height),
    [74, 73]
  );
  await assert.rejects(extend(state, signal), /unavailable/);
});
