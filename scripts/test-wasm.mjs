import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { contractCalls, verifiedWasm } from '../src/libs/wasm.ts';

const checksum = (bytes) => createHash('sha256').update(bytes).digest('hex').toUpperCase();

test('Wasm download verifies the binary header and SHA-256 before saving', () => {
  const bytes = Buffer.from('0061736d01000000', 'hex');
  assert.deepEqual(Buffer.from(verifiedWasm(bytes.toString('base64'), checksum(bytes))), bytes);
  assert.throws(() => verifiedWasm(bytes.toString('base64'), '00'.repeat(32)), /Checksum/);
  const invalid = Buffer.from('not Wasm');
  assert.throws(() => verifiedWasm(invalid.toString('base64'), checksum(invalid)), /header/);
});

function event(type, address, fields) {
  return {
    type,
    attributes: Object.entries({ _contract_address: address, ...fields }).map(([key, value]) => ({ key, value })),
  };
}

test('routed proposal execution keeps the entry message separate from the DAO events', () => {
  const entry = { sender: 'voter', contract: 'proposal', msg: { execute: { proposal_id: 4 } } };
  const events = [
    event('wasm', 'proposal', { msg_index: '1', action: 'execute', dao: 'dao' }),
    event('execute', 'dao', { msg_index: '1' }),
    event('wasm', 'dao', { msg_index: '1', action: 'execute_proposal_hook' }),
    event('migrate', 'dao', { msg_index: '1', code_id: '4112' }),
    event('migrate', 'other', { msg_index: '1', code_id: '41' }),
  ];
  const rows = contractCalls('dao', events, [{ contract: 'other' }, entry]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].message, entry);
  assert.equal(rows[0].direct, false);
  assert.equal(rows[0].migrated, true);
  assert.deepEqual(rows[0].codes, ['4112']);
  assert.deepEqual(rows[0].actions, ['execute_proposal_hook']);
  assert.deepEqual(rows[0].events, events.slice(1, 4));
  assert.deepEqual(rows[0].mentions, [events[0]]);
});

test('distinct calls in one transaction keep their own sender and action', () => {
  const messages = [{ sender: 'one', contract: 'token' }, { sender: 'two', contract: 'router' }];
  const events = [
    event('wasm', 'token', { msg_index: '0', action: 'transfer' }),
    event('wasm', 'token', { msg_index: '1', action: 'send' }),
  ];
  const rows = contractCalls('token', events, messages);
  assert.deepEqual(rows.map((row) => [row.message.sender, row.direct, ...row.actions]),
    [['one', true, 'transfer'], ['two', false, 'send']]);
});

test('unindexed events cannot be attributed to one of several messages', () => {
  const events = [event('instantiate', 'dao', { code_id: '3594' })];
  const first = { sender: 'factory' };
  assert.equal(contractCalls('dao', events, [first])[0].message, first);
  assert.equal(contractCalls('dao', events, [first, {}])[0].message, undefined);
  assert.deepEqual(contractCalls('other', events, [first]), []);
});

test('only a unique runtime address identifies the origin of a contract event', () => {
  const call = event('wasm', 'token', { action: 'transfer' });
  for (const value of ['token', 'other']) {
    const ambiguous = { ...call, attributes: [...call.attributes, { key: '_contract_address', value }] };
    assert.deepEqual(contractCalls('token', [ambiguous], []), []);
    assert.deepEqual(contractCalls('other', [ambiguous], []), []);
  }
  assert.deepEqual(contractCalls('token', [event('transfer', 'token', {})], []), []);
});
