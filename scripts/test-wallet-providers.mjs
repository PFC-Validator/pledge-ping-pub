import assert from 'node:assert/strict';
import test from 'node:test';
import { providers, readLane, savedProvider, enableWallet } from '../src/libs/walletProviders.ts';

const id = 'pledgeway-rehearsal-1';
const pledge = { isPledgeWallet: true };
const keplr = {};
test('Pledge can be dedicated, aliased or installed alongside Keplr', () => {
  assert.deepEqual([...providers(id, { pledgeWallet: pledge })], [['pledge', pledge]]);
  assert.deepEqual([...providers(id, { pledgeWallet: pledge, keplr: pledge })], [['pledge', pledge]]);
  assert.deepEqual([...providers(id, { pledgeWallet: pledge, keplr })], [['pledge', pledge], ['keplr', keplr]]);
  assert.deepEqual([...providers(id, { keplr })], [['keplr', keplr]]);
  assert.deepEqual([...providers('phoenix-1', { pledgeWallet: pledge, keplr })], [['keplr', keplr]]);
});

test('unsupported Pledge releases and refusals never prompt to add the reserved chain', async () => {
  for (const [kind, error, result] of [
    ['pledge', 'Enable only a registered Cosmos chain. Suggest the chain first.', /Pledge Wallet Rehearsal/],
    ['pledge', 'Request rejected.', /rejected/],
    ['keplr', 'Request rejected.', /rejected/],
  ]) {
    const wallet = { enable: async () => { throw Error(error); } };
    await assert.rejects(enableWallet(kind, wallet, id, () => assert.fail()), result);
  }
});

test('Keplr can still add a missing chain and retry once', async () => {
  const calls = [];
  const wallet = {
    enable: async (chain) => { calls.push(chain); if (calls.length === 1) throw Error('Unknown chain'); },
    experimentalSuggestChain: async (info) => calls.push(info),
  };
  await enableWallet('keplr', wallet, id, () => ({ chainId: id }));
  assert.deepEqual(calls, [id, { chainId: id }, id]);
});

test('legacy Keplr sessions recognize the Pledge alias only on rehearsal lanes', () => {
  for (const source of [{ keplr: pledge }, { pledgeWallet: keplr, keplr }]) {
    assert.equal(savedProvider(id, 'keplr', source), 'pledge');
    assert.equal(providers(id, source).get('keplr'), undefined);
    assert.equal(savedProvider('phoenix-1', 'keplr', source), 'keplr');
    assert.equal(savedProvider(id, undefined, source), undefined);
  }
  const both = { pledgeWallet: pledge, keplr };
  assert.equal(savedProvider(id, 'keplr', both), 'keplr');
  assert.equal(savedProvider(id, 'pledge', both), 'pledge');
  assert.equal(savedProvider(id, 'keplr', { pledgeWallet: pledge }), 'keplr');
});

test('readLane queries the chosen provider when both wallets are installed', async () => {
  const source = {
    pledgeWallet: { getChainInfoWithoutEndpoints: async (chain) => {
      assert.equal(chain, id);
      return { chainName: 'Pledge v2 · Core upgrade' };
    } },
    keplr: { getChainInfoWithoutEndpoints: async () => ({ chainName: 'Pledge v1 · Baseline' }) },
  };
  assert.equal(await readLane('pledge', id, source), 'Pledge v2 · Core upgrade');
  assert.equal(await readLane('keplr', id, source), 'Pledge v1 · Baseline');
  await assert.rejects(readLane('pledge', id, { keplr: source.keplr }), /site access/);
});

test('older Pledge versions get an update hint without a chain suggestion', async () => {
  for (const lookup of [undefined, async () => ({ chainName: 'Pledge rehearsal' }), async () => {
    throw Error('Enable only a registered Cosmos chain. Suggest the chain first.');
  }]) {
    const keplr = { isPledgeWallet: true, getChainInfoWithoutEndpoints: lookup, experimentalSuggestChain: assert.fail };
    await assert.rejects(readLane('pledge', id, { keplr }), /Update Pledge Wallet/);
  }
});
