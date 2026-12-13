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
  for (const name of ['pledge-1', 'pledge-2', 'pledge-3']) {
    assert.ok(archiveFor('pledge', name));
    assert.equal(archiveFor('pledge', name, 'legacy'), null);
    assert.equal(archiveFor('phoenix', name), null);
  }
  for (const name of ['pledge-4', 'pledge-2/', 'pledgeway-rehearsal-1', 'terra']) assert.equal(archiveFor('pledge', name), null);
  assert.equal(archiveFor('phoenix', 'terra', 'unknown'), null);
  assert.equal(archiveFor('other', 'terra'), null);
});

test('all reads stay on the selected archive even when that service is unavailable', async (t) => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    urls.push(url.split('?')[0]);
    return new Response('unavailable', { status: 503 });
  });
  for (const [api, prefix] of [
    [phoenix, '/archive/'],
    [archiveFor('phoenix', 'terra', 'legacy'), '/archive/legacy/'],
    [pledge, '/archive/'],
    [archiveFor('pledge', 'pledge-2'), '/archive/pledge-2/'],
    [archiveFor('pledge', 'pledge-3'), '/archive/pledge-3/'],
  ]) {
    const month = { month: '2026-01', denom: 'uluna' };
    await assert.rejects(api.coverage(signal));
    await assert.rejects(api.block(50, signal));
    await assert.rejects(api.transaction(hash, signal));
    await assert.rejects(api.history(address, '', signal));
    await assert.rejects(api.votes('4865', '', '', signal));
    await assert.rejects(api.senderCalls(address, address, '', signal));
    await assert.rejects(api.adoption(address, signal));
    await assert.rejects(api.flowTotals(address, 'in', 100, undefined, '', signal));
    await assert.rejects(api.flowTotals(address, 'in', 100, month, '', signal));
    await assert.rejects(api.transfers(address, 'in', 100, month, address, '', signal));
    assert.deepEqual(urls.splice(0), ['coverage', 'blocks/50', 'transactions/' + hash, 'transactions',
      'transactions', 'transactions', 'contract-cohorts', 'transfer-totals', 'transfer-totals', 'transfers'
    ].map(path => prefix + path));
  }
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

test('cash flow keeps exact amounts, direction, denom, height and UTC month across drill-downs', async (t) => {
  const requests = [];
  const amount = '9007199254740993123456789';
  const denom = 'factory/terra/token';
  t.mock.method(globalThis, 'fetch', async path => {
    requests.push(new URL(path, 'https://example.test'));
    return Response.json(path.startsWith('/archive/transfers?')
      ? { transfers: [{ hash, transfer_index: 3, block_time: item.block_time, amount, denom }], next: '' }
      : { totals: [{ group: '2025-12', denom, amount, transfer_count: 2 }], next: path.includes('after=') ? '' : 'YWJj' });
  });
  const monthly = await pledge.flowTotals(address, 'out', 100, undefined, '', signal);
  assert.equal(monthly.rows[0].amount, amount);
  const selection = { month: monthly.rows[0].group, denom };
  const partners = await pledge.flowTotals(address, 'out', 100, selection, '', signal);
  await pledge.flowTotals(address, 'out', 100, selection, partners.next, signal);
  const details = await pledge.transfers(address, 'out', 100, selection, address, '90:2:3', signal);
  assert.equal(details.rows[0].amount, amount);
  assert.deepEqual(requests.map(url => url.searchParams.get('max_height')), ['100', '100', '100', '100']);
  assert.equal(requests[0].searchParams.get('group_by'), 'month');
  assert.equal(requests[1].searchParams.get('group_by'), 'counterparty');
  assert.equal(requests[2].searchParams.get('after'), 'YWJj');
  for (const url of requests.slice(1)) {
    assert.equal(url.searchParams.get('from'), '2025-12-01T00:00:00Z');
    assert.equal(url.searchParams.get('until'), '2026-01-01T00:00:00Z');
    assert.equal(url.searchParams.get('denom'), denom);
    assert.equal(url.searchParams.get('direction'), 'out');
  }
  assert.equal(requests[3].searchParams.get('before'), '90:2:3');
});

test('vote history keeps only matching messages and orders repeat votes newest first', async (t) => {
  const msg = { '@type': '/cosmos.gov.v1.MsgVote', proposal_id: '42', voter: address, option: 1 };
  const messages = [msg, { ...msg, option: 3 }, { ...msg, voter: address + 'q' },
    { ...msg, proposal_id: '1' }, { ...msg, '@type': '/cosmos.bank.v1beta1.MsgSend' }];
  t.mock.method(globalThis, 'fetch', async path => {
    const query = new URL(path, 'https://example.test').searchParams;
    assert.equal(query.get('status'), 'success');
    assert.equal(query.get('proposal_id'), '42');
    assert.equal(query.get('expand'), 'messages');
    assert.equal(query.get('address'), address);
    return Response.json({ transactions: [{ hash, block_time: item.block_time, messages }], next: '50:0' });
  });
  const page = await phoenix.votes('42', address, '', signal);
  assert.deepEqual(page.rows.map(row => [row.key, row.option]), [[hash + ':1', 'No'], [hash + ':0', 'Yes']]);
  assert.equal(page.next, '50:0');
});

test('adoption is scoped to the requested contract and reconciles distinct sender counts', async (t) => {
  const data = { contract: address, unique_senders: 3, cohorts: [{ month: '2025-01', senders: 1 }, { month: '2025-03', senders: 2 }] };
  t.mock.method(globalThis, 'fetch', async path => {
    assert.equal(path, '/archive/contract-cohorts?contract=' + address);
    return Response.json(data);
  });
  assert.deepEqual(await pledge.adoption(address, signal), data);
  data.unique_senders = 4;
  await assert.rejects(pledge.adoption(address, signal));
  data.unique_senders = 3;
  data.contract += 'q';
  await assert.rejects(pledge.adoption(address, signal));
});

test('a first-call lookup requires the sender and contract on the same direct message', async (t) => {
  const contract = 'terra1' + 'p'.repeat(58);
  const message = { '@type': '/cosmwasm.wasm.v1.MsgExecuteContract', sender: address, contract };
  t.mock.method(globalThis, 'fetch', async path => {
    assert.equal(new URL(path, 'https://example.test').searchParams.get('before'), '60:1');
    return Response.json({ transactions: [
      { hash: 'FF'.repeat(32), block_time: item.block_time, messages: [{ ...message, sender: contract }, { ...message, contract: address }] },
      { hash, block_time: item.block_time, messages: [message] },
    ], next: '' });
  });
  const page = await phoenix.senderCalls(contract, address, '60:1', signal);
  assert.deepEqual(page, { rows: [{ hash, time: item.block_time }], next: '' });
});
