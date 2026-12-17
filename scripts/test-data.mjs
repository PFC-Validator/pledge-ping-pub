import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { archivedAsset, bankSymbol, contractDecimals, listedAsset, tracePath } from '../src/libs/assetRegistry.ts';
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

test('Phoenix pool assets match the full transfer trace and token precision', () => {
  for (const [trace, symbol, decimals] of [
    ['channel-255/inj', 'INJ', 18],
    ['channel-229/factory/neutron1zl2htquajn50vxu5ltz0y5hf2qzvkgnjaaza2rssef268xplq6vsjuruxm/fuel', 'FUEL', 6],
    ['channel-0/transfer/08-wasm-1369/0x2260fac5e5542a773aa44fbcfedf7c193bc2c599', 'WBTC', 8],
    ['channel-0/transfer/08-wasm-1369/0x45804880de22913dafe09f4980848ece6ecbaf78', 'PAXG', 18],
  ]) {
    const denom = 'ibc/' + createHash('sha256').update('transfer/' + trace).digest('hex').toUpperCase();
    assert.deepEqual(listedAsset('phoenix-1', denom), { symbol, decimals });
  }
});

test('bundled assets skip the contract, unlisted assets share factory discovery and keep zero precision', async () => {
  const registry = 'terra1zuf8fla02926nhpfvk09k2pg6qv9aayflp0qt4a0msppu2h4exqs6af275';
  const calls = [];
  const smart = async (address, message) => {
    calls.push([address, message]);
    if (message.config) return { coin_registry_address: registry };
    return message.native_token.denom === 'ibc/a' ? 0 : 8;
  };
  const read = (denom, chain = 'phoenix-1') => contractDecimals(chain, 'https://test.example', 'factory', denom, smart);
  await read('ibc/88386AC48152D48B34B082648DF836F975506F0B57DBBFC10A54213B1BF484CB');
  await read('ibc/a', 'other');
  assert.equal(calls.length, 0);
  assert.deepEqual(await Promise.all([read('ibc/a'), read('ibc/b')]), [0, 8]);
  assert.deepEqual(calls, [
    ['factory', { config: {} }],
    [registry, { native_token: { denom: 'ibc/a' } }],
    [registry, { native_token: { denom: 'ibc/b' } }],
  ]);
});

test('bank names reject paths and opaque addresses and retain factory symbols', () => {
  assert.equal(bankSymbol('wstETH'), 'wstETH');
  assert.equal(bankSymbol('TRANSFER/CHANNEL-1/0X1234'), undefined);
  assert.equal(bankSymbol('0x1234'), undefined);
  assert.equal(bankSymbol('FACTORY/NEUTRON1EXAMPLE/FUEL', 'transfer/channel-229/factory/neutron1example/fuel'), 'FUEL');
});

test('Phoenix queries the archive by exact key only on a registry miss', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    calls.push(JSON.parse(init.body));
    return Response.json({ data: { tokenMetadata: calls.length === 1 ? { symbol: 'TEST', decimals: 0 } : null } });
  });
  await archivedAsset('phoenix-1', 'ibc/25BC59386BB65725F735EFC0C369BB717AA8B5DAD846EAF9CBF5D0F18F207211');
  await archivedAsset('other', 'ibc/example');
  assert.equal(calls.length, 0);
  assert.deepEqual(await archivedAsset('phoenix-1', 'ibc/example'), { symbol: 'TEST', decimals: 0 });
  assert.deepEqual(await archivedAsset('phoenix-1', 'terra1example'), {});
  assert.equal(calls[0].variables.ref, 'ibc/example');
  assert.match(calls[0].query, /tokenMetadata\(denom:/);
  assert.match(calls[1].query, /tokenMetadata\(cw20:/);
});

test('a trace must match the full IBC hash including the transfer channel', async () => {
  const denom = 'ibc/25BC59386BB65725F735EFC0C369BB717AA8B5DAD846EAF9CBF5D0F18F207211';
  assert.equal(await tracePath(denom, { path: 'transfer/channel-255', base_denom: 'inj' }), 'transfer/channel-255/inj');
  assert.equal(await tracePath(denom, { path: 'transfer/channel-254', base_denom: 'inj' }), undefined);
});
