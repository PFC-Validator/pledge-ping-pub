import test from 'node:test';
import assert from 'node:assert/strict';
import { walletAssets, walletRegistry } from '../src/libs/walletRegistry.ts';

const id = 'pledgeway-rehearsal-1';
const asset = { base: 'ibc/A', symbol: 'INJ', name: 'Injective', display: 'inj',
  denom_units: [{ denom: 'ibc/A', exponent: 0 }, { denom: 'inj', exponent: 18 }] };

test('wallet registry requires the network and the lane', () => {
  assert.equal(walletRegistry('terra', 'phoenix-1').chain, 'terra2');
  assert.equal(walletRegistry('pledge-2', id).chain, 'pledge-2');
  for (const lane of ['pledge-1', 'pledge-3', 'terra']) assert.equal(walletRegistry(lane, id), undefined);
  assert.equal(walletRegistry('pledge-2', 'phoenix-1'), undefined);
});

test('concurrent lookups share canonical assets and ignore invalid units and pricing hints', async () => {
  let calls = 0;
  const read = () => walletAssets('pledge-2', id, 'test', async (address, msg) => {
    calls++;
    assert.equal(address, walletRegistry('pledge-2', id).address);
    assert.deepEqual(msg, { assetlist: { chain_name: 'pledge-2', offset: 0, limit: 100 } });
    return { chain_name: 'pledge-2', assets: [{ ...asset, coingecko_id: 'other' }, { ...asset, base: 'ibc/B' }] };
  });
  const [a, b] = await Promise.all([read(), read()]);
  assert.equal(a, b);
  assert.equal(calls, 1);
  assert.deepEqual(a.get('ibc/A'), { symbol: 'INJ', name: 'Injective', decimals: 18 });
  assert.equal(a.has('ibc/B'), false);
});

test('wrong-chain pages do not poison the next read and smaller pages keep their offset', async () => {
  await assert.rejects(walletAssets('terra', 'phoenix-1', 'retry', async () => ({ chain_name: 'pledge-2', assets: [] })));
  const rows = await walletAssets('terra', 'phoenix-1', 'retry', async (_, { assetlist: { offset, limit } }) => {
    if (limit > 25) throw Error('too large');
    const assets = offset === 0 ? Array.from({ length: 25 }, (_, i) => ({
      ...asset, base: 'cw20:' + i, display: 'cw20:' + i, denom_units: [{ denom: 'cw20:' + i, exponent: 0 }],
    })) : [asset];
    return { chain_name: 'terra2', assets };
  });
  assert.equal(rows.size, 26);
  assert.equal(rows.get('cw20:0').decimals, 0);
});
