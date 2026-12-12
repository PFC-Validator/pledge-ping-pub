import assert from 'node:assert/strict';
import test from 'node:test';
import { archiveFor } from '../src/libs/archive.ts';

const phoenix = archiveFor('phoenix', 'terra');
const pledge = archiveFor('pledge', 'pledge-1');
const hash = 'AB'.repeat(32);
const address = 'terra1' + 'q'.repeat(38);
const signal = new AbortController().signal;
const item = { hash, height: 50, tx_index: 0, result_code: 0, roles: ['recipient'], block_time: '2026-12-12T00:00:00Z' };

test('archive selection uses the route even when chain IDs are shared', () => {
  assert.ok(phoenix && pledge);
  for (const name of ['pledge-2', 'pledge-3', 'terra']) assert.equal(archiveFor('pledge', name), null);
  assert.equal(archiveFor('phoenix', 'pledge-1'), null);
});

test('disjoint coverage stays disjoint', async (t) => {
  const ranges = [{ start_height: 1, end_height: 10 }, { start_height: 50, end_height: 90 }];
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ranges }));
  assert.deepEqual(await phoenix.coverage(signal), ranges);
});

test('account history sends the next cursor without credentials', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    requests.push(url);
    assert.equal(opts.credentials, 'omit');
    assert.equal(opts.redirect, 'error');
    return Response.json({ transactions: [item], next: '50:0' });
  });
  const page = await pledge.history(address, '', signal);
  assert.deepEqual(page.transactions[0], item);
  await pledge.history(address, page.next, signal);
  const first = `/archive/transactions?address=${address}&limit=10`;
  assert.deepEqual(requests, [first, first + '&before=50%3A0']);
  await assert.rejects(pledge.history('', '', signal));
  await assert.rejects(pledge.history(address, 'invalid', signal));
});

test('transaction conversion preserves failed results and events', async (t) => {
  const events = [{ type: 'transfer' }];
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    ...item, result_code: 5, raw_tx: 'AQID', result: { events, log: 'failed' }, gas_used: 99, gas_wanted: 100,
  }));
  const { item: tx, time } = await phoenix.transaction(hash.toLowerCase(), signal);
  assert.equal(tx.tx_result.code, 5);
  assert.deepEqual(tx.tx_result.events, events);
  assert.equal(time, item.block_time);
  assert.equal(tx.tx, 'AQID');
  await assert.rejects(phoenix.transaction('0'.repeat(64), signal));
});

test('blocks require matching chain, height and complete transaction data', async (t) => {
  const input = { height: 50, hash, header: { height: '50', chain_id: 'phoenix-1' }, block_results: { txs_results: [{ code: 0 }] } };
  t.mock.method(globalThis, 'fetch', async () => Response.json(input));
  await assert.rejects(phoenix.block(50, signal));
  input.txs = [];
  await assert.rejects(phoenix.block(50, signal));
  input.txs = ['AQID'];
  await assert.rejects(pledge.block(50, signal));
  await assert.rejects(phoenix.block(51, signal));
  const block = await phoenix.block(50, signal);
  assert.deepEqual(block.raw.block.data.txs, input.txs);
  assert.deepEqual(block.results, input.block_results);
});

test('a miss, overload, outage, or an SPA response signals fallback', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch');
  for (const status of [404, 429, 503, 200]) {
    mock.mock.mockImplementation(async () => new Response('unavailable', { status }));
    await assert.rejects(pledge.block(50, signal));
    await assert.rejects(pledge.transaction(hash, signal));
  }
});
