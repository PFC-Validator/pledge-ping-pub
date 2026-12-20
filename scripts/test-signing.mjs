import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const json = file => JSON.parse(readFileSync(new URL('../' + file, import.meta.url), 'utf8'));

test('editions with duplicate lane IDs must keep signing disabled', () => {
  for (const name of ['pledge', 'phoenix', 'verona']) {
    const edition = json('editions/' + name + '.json');
    const folder = 'chains/' + edition.chains + '/';
    const ids = readdirSync(new URL('../' + folder, import.meta.url))
      .filter(file => file.endsWith('.json'))
      .map(file => json(folder + file).chain_id);
    assert.ok(ids.length && ids.every(Boolean));
    if (new Set(ids).size !== ids.length) assert.equal(edition.sharedChainId, true);
  }
});
