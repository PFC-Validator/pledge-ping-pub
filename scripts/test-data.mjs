import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { listedAsset } from '../src/libs/assetRegistry.ts';
import { selectEndpoint } from '../src/libs/endpoints.ts';
import { verifiedTxBytes } from '../src/libs/misc.ts';
import { allBalances, inBatches, supportedPoolAssets } from '../src/libs/portfolio.ts';
import { bytesField, read, stringField, write } from '../src/libs/proto.ts';

test('a saved address can only select a current provider and never supplies its own profile', () => {
  const endpoint = { address: 'https://current.example', provider: 'Current' };
  const data = new Map([['sdk_version_terra', 'old']]);
  const storage = { getItem: (key) => data.get(key) ?? null, removeItem: (key) => data.delete(key) };
  for (const saved of ['unreadable', JSON.stringify({ address: 'https://old.example' })]) {
    data.set('endpoint-terra', saved);
    assert.equal(selectEndpoint('terra', [endpoint], storage), endpoint);
    assert.equal(data.size, 0);
  }
  data.set('endpoint-terra', JSON.stringify({ ...endpoint, provider: 'Old' }));
  assert.equal(selectEndpoint('terra', [endpoint], storage), endpoint);
  assert.equal(selectEndpoint('terra', [], storage), undefined);
});

test('listed assets require the exact chain and full denomination', () => {
  const coin = 'ibc/B3504E092456BA618CC28AC671A71FB08C6CA0FD0BE7C8A5B5A3E2DD933CC9E4';
  const issued = 'factory/terra186rpfczl7l2kugdsqqedegl4es4hp624phfc7ddy8my02a4e8lgq5rlx7y/ampCAPA';
  assert.equal(listedAsset('phoenix-1', coin).coin, 'usd-coin');
  assert.equal(listedAsset('phoenix-1', issued).name, 'Amplified CAPA');
  for (const denom of [coin, issued]) assert.equal(listedAsset('pledgeway-rehearsal-1', denom), undefined);
  for (const denom of ['factory/other/ampCAPA', 'uusdc', coin.slice(0, -1) + '0']) {
    assert.equal(listedAsset('phoenix-1', denom), undefined);
  }
});

test('transaction bytes must match their digest', () => {
  const bytes = Buffer.from('serialized transaction');
  const tx = bytes.toString('base64');
  const hash = createHash('sha256').update(bytes).digest('hex');
  assert.deepEqual(Buffer.from(verifiedTxBytes({ hash, tx })), bytes);
  assert.throws(() => verifiedTxBytes({ hash, tx: Buffer.from('other').toString('base64') }), /hash mismatch/);
});

test('singular embedded messages merge, scalar fields take the final value, and Any must be unambiguous', () => {
  const fee = { 1: ['amount', { many: 'text' }], 2: ['gas', 'count'] };
  const auth = { 2: ['fee', fee] };
  const combined = Buffer.concat([write(auth, { fee: { amount: ['10'], gas: '100' } }), write(auth, { fee: { gas: '200' } })]);
  assert.deepEqual(read(auth, combined), { fee: { amount: ['10'], gas: '200' } });
  const wrapped = { 1: ['message', { oneOf: { '/call': { 3: ['msg', 'json'] } } }] };
  const type = stringField(1, '/call');
  const payload = bytesField(2, Buffer.concat([stringField(3, '{"one":{}}'), stringField(3, '{"two":{}}')]));
  const decode = (...parts) => read(wrapped, bytesField(1, Buffer.concat(parts)));
  assert.deepEqual(decode(type, payload).message.msg, { two: {} });
  assert.throws(() => decode(type, type, payload), /Ambiguous/);
  assert.throws(() => decode(type, payload, payload), /Ambiguous/);
});

test('balance reads finish past page 20 and reject interrupted or cyclical pagination', async () => {
  const balances = await allBalances(async (key) => ({
    balances: [{ denom: 'asset-' + key, amount: '1' }],
    pagination: { next_key: Number(key) < 20 ? String(Number(key) + 1) : null },
  }));
  assert.equal(balances.length, 21);
  await assert.rejects(allBalances(async () => ({ balances: [], pagination: { next_key: 'same' } })), /cursor/);
  await assert.rejects(allBalances(async (key) => ({ balances: [], pagination: { next_key: String(Number(key) + 1) } })), /limit/);
  await assert.rejects(allBalances(async () => ({})), /Missing/);
});

test('pool descriptions are scheduled in batches, and only supported sizes are read', async () => {
  let pending = 0;
  let peak = 0;
  let count = 0;
  await inBatches(Array.from({ length: 19 }), 6, async () => {
    peak = Math.max(peak, ++pending);
    await Promise.resolve();
    pending--;
    count++;
  }, () => true);
  assert.equal(count, 19);
  assert.equal(peak, 6);
  assert.equal(supportedPoolAssets([{}, {}]), true);
  assert.equal(supportedPoolAssets(Array(9)), false);
  assert.equal(supportedPoolAssets({ length: 2 }), false);
});

test('transaction details require the requested bytes even for partially decoded messages', async () => {
  const { readTxDetail } = await import('../src/libs/transaction.ts');
  const message = Buffer.concat([stringField(1, '/example.MsgUnknown'), bytesField(2, stringField(1, 'value'))]);
  const body = Buffer.concat([bytesField(1, message), stringField(2, 'sample memo')]);
  const bytes = bytesField(1, body);
  const hash = createHash('sha256').update(bytes).digest('hex');
  const item = { hash: hash.toUpperCase(), height: '21', tx: Buffer.from(bytes).toString('base64'), tx_result: { code: 0 } };
  const detail = readTxDetail(item, '', hash);
  assert.equal(detail.whole, false);
  assert.equal(detail.tx.body.memo, 'sample memo');
  assert.deepEqual(detail.tx.body.messages, [{ '@type': '/example.MsgUnknown' }]);
  assert.equal(readTxDetail(item, '', '0'.repeat(64)), null);
  assert.equal(readTxDetail({ ...item, tx: 'AQ==' }, '', hash), null);
  assert.equal(readTxDetail({ hash, tx: detail.tx, tx_response: detail.tx_response }, '', hash), null);
});
