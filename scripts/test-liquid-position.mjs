import test from 'node:test';
import assert from 'node:assert/strict';
import { exitTimes, loadPosition, positionOf, redeemPreview, spanOf } from '../src/libs/liquidPosition.ts';
import { limitOf, loadLimits } from '../src/libs/transferLimits.ts';
import { coinOf, liquidName } from '../src/libs/liquidMessages.ts';
import { read, write } from '../src/libs/proto.ts';
import { TX_BODY } from '../src/libs/state.ts';

const holder = 'terra1' + 'q'.repeat(38);
const now = Date.parse('2026-12-01T00:00:00Z');
const boundary = '2026-12-02T00:00:00Z';
const record = (batch_id, over = {}) => ({
  batch_id, recipient: holder, shares: '1000000', principal_start: '0', principal_end: '0', paid: false, paid_amount: '0', ...over,
});
const batch = (id, status, over = {}, entries = []) => ({
  batch: { id, status, principal: '0', proceeds: '0', backing_at_close: '0', supply_at_close: '0', ...over }, entries,
});
const answers = (over = {}) => ({
  pool: { backing: '1100', supply: '1000', receipt_denom: 'uxluna', pause: { paused: false } },
  epoch: { next_boundary: boundary },
  allocation: { pending: false },
  unbonding: '1814400s',
  held: '0',
  records: [],
  batches: {},
  ...over,
});

test('a queued exit is priced at the pool rate and due an unbonding time after the next boundary', () => {
  const found = positionOf(answers({
    held: '2000000', records: [record('5')], batches: { 5: batch('5', 'BATCH_STATUS_OPEN') },
  }), now);
  assert.equal(found.worth, 2200000n);
  const [exit] = found.exits;
  assert.equal(exit.stage, 'queued');
  assert.equal(exit.amount, 1100000n);
  assert.equal(exit.exact, false);
  assert.equal(new Date(exit.closes).toISOString(), '2026-12-02T00:00:00.000Z');
  assert.equal(new Date(exit.due).toISOString(), '2026-12-23T00:00:00.000Z');
  assert.equal(found.coming, 1100000n);
});

test('an unbonding exit is due when the last entry of its batch arrives', () => {
  const [exit] = positionOf(answers({
    records: [record('4', { principal_start: '700', principal_end: '1900' })],
    batches: { 4: batch('4', 'BATCH_STATUS_UNBONDING', { principal: '5000' }, [
      { completion_time: '2026-12-10T00:00:00Z' }, { completion_time: '2026-12-11T00:00:00Z' },
    ]) },
  }), now).exits;
  assert.equal(exit.amount, 1200n);
  assert.equal(new Date(exit.due).toISOString(), '2026-12-11T00:00:00.000Z');
});

test('a ready exit is priced as the chain pays it, so a batch pays out exactly its proceeds', () => {
  const total = { principal: '10', proceeds: '7' };
  const amounts = [['0', '3'], ['3', '6'], ['6', '10']].map(([principal_start, principal_end]) => positionOf(answers({
    records: [record('3', { principal_start, principal_end })],
    batches: { 3: batch('3', 'BATCH_STATUS_CLAIMABLE', total) },
  }), now));
  assert.deepEqual(amounts.map((found) => found.ready), [2n, 2n, 3n]);
  assert.ok(amounts.every((found) => found.exits[0].exact && found.coming === 0n));
});

test('a batch still being divided is an estimate and cannot be claimed', () => {
  for (const status of ['BATCH_STATUS_UNBONDING', 'BATCH_STATUS_CLAIMABLE']) {
    const found = positionOf(answers({
      allocation: { pending: true, allocation: { batch_id: '3' } },
      records: [record('3')],
      batches: { 3: batch('3', status, { principal: '9', proceeds: '9', backing_at_close: '1200', supply_at_close: '1000' }) },
    }), now);
    assert.equal(found.exits[0].stage, 'unbonding');
    assert.equal(found.exits[0].dividing, true);
    assert.equal(found.exits[0].amount, 1200000n);
    assert.equal(found.ready, 0n);
  }
});

test('exits are ordered by what needs the reader first', () => {
  const claimable = { principal: '10', proceeds: '10' };
  const found = positionOf(answers({
    records: [
      record('1', { paid: true, paid_amount: '5' }), record('2', { paid: true, paid_amount: '6' }),
      record('3', { principal_end: '4' }), record('4', { principal_end: '4' }), record('5'),
    ],
    batches: {
      3: batch('3', 'BATCH_STATUS_CLAIMABLE', claimable), 4: batch('4', 'BATCH_STATUS_UNBONDING'), 5: batch('5', 'BATCH_STATUS_OPEN'),
    },
  }), now);
  assert.deepEqual(found.exits.map((exit) => [exit.batch, exit.stage]), [
    ['3', 'ready'], ['4', 'unbonding'], ['5', 'queued'], ['2', 'paid'], ['1', 'paid'],
  ]);
});

test('a malformed or incomplete answer is refused rather than shown as nothing', () => {
  assert.throws(() => positionOf(answers({ held: '1.5' }), now), /amount/);
  assert.throws(() => positionOf(answers({ records: [record('9')] }), now), /batch/i);
  assert.throws(() => positionOf(answers({ unbonding: undefined }), now), /unbonding/);
  assert.throws(() => positionOf(answers({ records: [record('9')], batches: { 9: batch('9', 'BATCH_STATUS_NEW') } }), now), /status/);
});

test('a late boundary counts from now', () => {
  assert.equal(spanOf('1814400s'), 1814400000);
  assert.deepEqual(exitTimes(now - 5, 10, now), { closes: now, due: now + 10 });
  assert.deepEqual(exitTimes(now + 5, 10, now), { closes: now + 5, due: now + 15 });
});

test('a redemption cannot take the shares the first deposit locked', () => {
  const pool = { supply: 1000n, backing: 1100n, lock: 100n, inconsistent: false };
  assert.equal(redeemPreview(pool, 900n).amount, 990n);
  assert.match(redeemPreview(pool, 901n).error, /more xLUNA/);
  assert.match(redeemPreview(pool, 0n).error, /positive/);
  assert.match(redeemPreview({ ...pool, supply: 0n }, 1n).error, /not issued/);
});

test('an address is read across pages of exits, and its batches once each', async (t) => {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    const path = String(url).replace('https://api.example', '');
    asked.push(path);
    const body = path.includes('/pool') ? answers().pool
      : path.includes('/epoch') ? { epoch: { next_boundary: boundary } }
        : path.includes('/allocation') ? { pending: false }
          : path.includes('/staking/v1beta1/params') ? { params: { unbonding_time: '1814400s' } }
            : path.includes('/balances/') ? { balance: { denom: 'uxluna', amount: '7' } }
              : path.includes('/batches/') ? batch('2', 'BATCH_STATUS_OPEN')
                : path.includes('pagination.key') ? { records: [record('2')], pagination: { next_key: null } }
                  : { records: [record('1', { paid: true, paid_amount: '5' })], pagination: { next_key: 'a+b=' } };
    return { ok: true, json: async () => body };
  });
  const found = await loadPosition('https://api.example', holder, new AbortController().signal);
  assert.equal(found.held, 7n);
  assert.deepEqual(found.exits.map((exit) => exit.stage), ['queued', 'paid']);
  assert.ok(asked.some((path) => path.endsWith('pagination.key=a%2Bb%3D')));
  assert.equal(asked.filter((path) => path.includes('/batches/')).length, 1);
});

const limit = (send, receive, inflow, outflow, channel_value) => limitOf({
  path: { denom: 'uluna', channel_or_client_id: 'channel-1' },
  quota: { max_percent_send: send, max_percent_recv: receive, duration_hours: '24' },
  flow: { inflow, outflow, channel_value },
});

test('what can still cross a channel is the cap less what has crossed it on balance', () => {
  const both = limit('10', '10', '10', '60', '1009');
  // The chain rounds the cap down: 10% of 1,009 is 100.
  assert.deepEqual(both.send, { cap: 100n, left: 50n, percent: 50 });
  assert.deepEqual(both.receive, { cap: 100n, left: 150n, percent: 100 });
  assert.deepEqual(limit('10', '10', '0', '100', '1000').send, { cap: 100n, left: 0n, percent: 0 });
  assert.equal(limit('0', '10', '0', '0', '1000').send.left, 0n);
  // With no supply counted, the chain lets everything through.
  assert.equal(limit('10', '10', '0', '0', '0').send, undefined);
});

test('a chain without transfer limits is told apart from one that does not answer', async (t) => {
  let status = 501;
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false, status, json: async () => ({}) }));
  assert.equal(await loadLimits('https://api.example', new AbortController().signal), undefined);
  status = 503;
  await assert.rejects(loadLimits('https://api.example', new AbortController().signal), /limits/);
});

test('xLUNA messages are named, decoded and counted in tokens', () => {
  const messages = [
    { '@type': '/phoenix.liquidstaking.v1.MsgDeposit', signer: holder, recipient: '', amount: { denom: 'uluna', amount: '5' }, min_shares: '4', deadline_height: '9', operation_id: '' },
    { '@type': '/phoenix.liquidstaking.v1.MsgRedeem', signer: holder, recipient: '', shares: '3' },
    { '@type': '/phoenix.liquidstaking.v1.MsgCancelRedeem', recipient: holder, shares: '2' },
    { '@type': '/phoenix.liquidstaking.v1.MsgClaim', signer: holder, batch_id: '7', recipients: [holder] },
  ];
  assert.deepEqual(read(TX_BODY, write(TX_BODY, { messages })).messages, messages);
  assert.deepEqual(messages.map((message) => liquidName(message['@type'])), [
    'Stake LUNA for xLUNA', 'Redeem xLUNA', 'Cancel xLUNA redemption', 'Claim redeemed LUNA',
  ]);
  assert.equal(liquidName('/cosmos.staking.v1beta1.MsgDelegate'), '');
  assert.deepEqual(coinOf(messages[1]['@type'], 'shares', '3'), { denom: 'uxluna', amount: '3' });
  assert.deepEqual(coinOf('/cosmos.staking.v1beta1.MsgDelegate', 'amount', { denom: 'uluna', amount: '1' }), { denom: 'uluna', amount: '1' });
  assert.equal(coinOf('/other.v1.MsgRedeem', 'shares', '3'), undefined);
});
