import test from 'node:test';
import assert from 'node:assert/strict';
import { createPinia } from 'pinia';
import { validVoteSets, parsePeerSnapshot } from '../src/libs/consensus.ts';
import { recentBlocks, validHeight } from '../src/libs/recentBlocks.ts';
import { visiblePages, websiteUrl, weeklyPrices } from '../src/libs/misc.ts';
import { useStorageStore } from '../src/stores/useStorageStore.ts';

test('pagination shows partial last pages and a small window for any supported total', () => {
  assert.deepEqual(visiblePages(31, 10, 2), [1, 2, 3, 4]);
  assert.deepEqual(visiblePages(101, 10, 6), [1, 2, 3, 5, 6, 7, 9, 10, 11]);
  assert.deepEqual(visiblePages(1_000_000, 10, 2), [1, 2, 3, 99998, 99999, 100000]);
  for (const total of [Infinity, NaN, 0, -1, 2.5]) assert.deepEqual(visiblePages(total, 1, 1), []);
  assert.deepEqual(visiblePages(100, 0, 1), []);
});

test('validator sites link only to absolute HTTP and HTTPS addresses', () => {
  assert.equal(websiteUrl(' HTTPS://EXAMPLE.ORG '), 'https://example.org/');
  assert.equal(websiteUrl('http://example.org/info'), 'http://example.org/info');
  for (const url of ['', 'example.org', '/relative', 'mailto:help@example.org', 'ftp://example.org']) {
    assert.equal(websiteUrl(url), undefined);
  }
});

const block = height => ({ block: { header: { chain_id: 'example', height: String(height) } } });
test('recent block history retains a bounded tail and discards old lane reads', async () => {
  const requested = [];
  const client = { async block(height) { requested.push(height); return block(height); } };
  const rows = await recentBlocks(client, block(100), '1', 50, () => true);
  assert.deepEqual(requested, [92, 93, 94, 95, 96, 97, 98, 99]);
  assert.deepEqual(rows.at(-1), block(100));
  requested.length = 0;
  assert.deepEqual(await recentBlocks(client, block(10), '4', 50, () => !requested.length), []);
  assert.deepEqual(requested, [5]);
  for (const height of [0, '1.5', 'NaN', 'Infinity', '1e5', Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(validHeight(height), false);
  }
});

test('market and consensus snapshots remain complete or are omitted', () => {
  assert.deepEqual(weeklyPrices([[1, 3], [2, 5]]), [3, 5]);
  assert.deepEqual(weeklyPrices([[1, 3], [2, NaN]]), []);
  assert.deepEqual(weeklyPrices(Array(513).fill([1, 3])), []);
  const set = { round: 0, prevotes: ['nil-Vote'], precommits: [] };
  assert.ok(validVoteSets([set]));
  assert.equal(validVoteSets(Array(65).fill(set)), false);
  assert.equal(validVoteSets([{ ...set, prevotes: Array(513).fill('nil-Vote') }]), false);
  const round_state = { height: '3', round: 0, step: 2, validators: { validators: Array(513).fill({}) } };
  assert.equal(parsePeerSnapshot({ round_state }), null);
});

test('wallet storage removes legacy session copies and respects explicit persistence', t => {
  const key = "m/44'/118/0'/0/0";
  const wallet = { cosmosAddress: 'example' };
  for (const name of ['localStorage', 'sessionStorage']) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    const data = new Map();
    const value = {
      key: i => [...data.keys()][i], get length() { return data.size; },
      getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k),
    };
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
  }
  localStorage.setItem(key, JSON.stringify(wallet));
  const otherKey = "m/44'/330/0'/0/0";
  localStorage.setItem(otherKey, 'unrecognized');
  localStorage.setItem('theme', 'light');
  const preferences = useStorageStore(createPinia());
  assert.equal(localStorage.getItem(key), null);
  assert.equal(localStorage.getItem('theme'), 'light');
  assert.equal(localStorage.getItem(otherKey), 'unrecognized');
  preferences.saveWallet(key, wallet);
  assert.equal(localStorage.getItem(key), null);
  assert.equal(sessionStorage.getItem(key), JSON.stringify(wallet));
  preferences.toggle();
  assert.equal(sessionStorage.getItem(key), null);
  const reopened = useStorageStore(createPinia());
  assert.equal(reopened.currentStorage.getItem(key), JSON.stringify(wallet));
  reopened.toggle();
  assert.equal(localStorage.getItem(key), null);
  assert.equal(sessionStorage.getItem(key), JSON.stringify(wallet));
});
