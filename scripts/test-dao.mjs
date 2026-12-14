import test from 'node:test';
import assert from 'node:assert/strict';
import { TxRaw } from 'cosmjs-types/cosmos/tx/v1beta1/tx';
import { bytesField } from '../src/libs/proto.ts';
import { readDirectory, statusOf } from '../src/libs/daoDirectory.ts';
import { eligibility, executeVote, optionsOf } from '../src/libs/daoVote.ts';

const addr = c => 'terra1' + c.repeat(58);
const row = { address: addr('a'), voting: addr('b'), group: addr('c') };
const voter = addr('d');
const mod = { address: addr('e'), status: 'enabled', prefix: 'A' };
const core = {
  version: { contract: 'crates.io:dao-dao-core' }, config: { name: 'Example' },
  voting_module: row.voting, pause_info: { unpaused: {} }, proposal_modules: [mod],
};
const proposal = { title: 'A test', start_height: 45, status: 'open', allow_revoting: false };
const entry = { id: 7, proposal };
const single = 'crates.io:dao-proposal-single';
const multiple = 'crates.io:dao-proposal-multiple';

test('raw vote transaction lengths round-trip through the Cosmos SDK codec', () => {
  for (const size of [0, 1, 127, 128, 197, 16384]) {
    const body = new Uint8Array(size).fill(42);
    assert.deepEqual(TxRaw.decode(bytesField(1, body)).bodyBytes, body);
  }
});

test('directory combines factory and module routes, verifies current CW4 and pages membership', async (t) => {
  const api = 'https://example.invalid';
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.includes('/contracts/creator/')) return Response.json({ contract_addresses: [row.address, addr('h')] });
    if (url.includes('/code/3604/')) return Response.json({ contracts: [row.voting] });
    const msg = JSON.parse(atob(decodeURIComponent(url.split('/smart/')[1])));
    const data = (() => {
      if (msg.dao) return row.address;
      if (msg.dump_state) return url.includes(addr('h')) ? { ...core, voting_module: addr('i') } : core;
      if (msg.info) return { info: { contract: url.includes(addr('i')) ? 'other' : 'crates.io:dao-voting-cw4' } };
      if (msg.group_contract) return row.group;
      if (msg.list_members) {
        const last = msg.list_members.start_after;
        return { members: !last ? [{ addr: voter, weight: 2 }] : last === voter ? [{ addr: addr('g'), weight: 3 }] : [] };
      }
      if (msg.reverse_proposals) return { proposals: [entry] };
      throw Error('Unexpected query');
    })();
    return Response.json({ data });
  });
  const found = [];
  assert.equal(await readDirectory(api, new AbortController().signal, item => found.push(item)), 0);
  assert.equal(found.length, 1);
  assert.equal(found[0].latest.id, 'A7');
  assert.deepEqual(found[0].members.map(m => m.weight), [3, 2]);
  assert.equal(found[0].state, 'Operational');
  assert.equal(statusOf(core, []), 'No voters');
  assert.equal(statusOf({ ...core, pause_info: { paused: {} } }, []), 'Paused');
});

test('directory waits for proposal block dates within the five active worker slots', async t => {
  const addresses = [...'abcdefgh'].map(addr);
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.includes('/contracts/creator/')) return Response.json({ contract_addresses: addresses });
    if (url.includes('/code/3604/')) return Response.json({ contracts: [] });
    const msg = JSON.parse(atob(decodeURIComponent(url.split('/smart/')[1])));
    if (msg.dump_state) return Response.json({ data: core });
    if (msg.info) return Response.json({ data: { info: { contract: 'crates.io:dao-voting-cw4' } } });
    if (msg.reverse_proposals) return Response.json({ data: { proposals: [entry] } });
    return Response.json({ data: null });
  });
  let active = 0, peak = 0, finished = 0;
  const missing = await readDirectory('https://example.invalid', new AbortController().signal, async () => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    finished++;
  });
  assert.equal(missing, 0);
  assert.equal(finished, addresses.length);
  assert.ok(peak <= 5);
});

function check(overrides = {}, input = entry) {
  const responses = {
    dump_state: core, proposal: input, config: { dao: row.address }, info: { info: { contract: single } },
    member: { weight: 3 }, voting_power_at_height: { height: 45, power: '3' }, get_vote: { vote: null }, ...overrides,
  };
  return eligibility(async (_address, msg) => responses[Object.keys(msg)[0]], row, mod, input, voter);
}

test('only eligible members can vote on the selected active proposal', async () => {
  assert.equal((await check()).options.length, 3);
  for (const override of [
    { member: { weight: null } }, { voting_power_at_height: { height: 45, power: '0' } },
    { voting_power_at_height: { height: 46, power: '4' } }, { config: { dao: addr('x') } },
    { dump_state: { ...core, proposal_modules: [] } }, { dump_state: { ...core, pause_info: { paused: {} } } },
    { proposal: { ...entry, proposal: { ...proposal, status: 'executed' } } },
    { proposal: { ...entry, proposal: { ...proposal, msgs: [{}] } } },
    { get_vote: { vote: { voter, vote: 'no' } } }, { get_vote: {} },
  ]) await assert.rejects(check(override));
});

test('permitted revotes omit the previous choice', async () => {
  const access = await check({ get_vote: { vote: { voter, vote: 'yes' } } },
    { ...entry, proposal: { ...proposal, allow_revoting: true } });
  assert.equal(access.prior, 'Yes');
  assert.deepEqual(access.options.map(opt => opt.value), ['no', 'abstain']);
});

test('single and multiple choice votes target the proposal module and contain no funds', () => {
  const choices = [{ title: 'A', index: 0 }, { title: 'None', index: 1 }];
  assert.deepEqual(optionsOf({ choices }, multiple)[1].value, { option_id: 1 });
  assert.throws(() => optionsOf({ choices }, single));
  assert.throws(() => optionsOf({ choices: choices.slice().reverse() }, multiple));
  for (const choice of ['yes', 'no', 'abstain', { option_id: 0 }]) {
    assert.deepEqual(executeVote({ sender: voter, module: mod.address, proposalId: 7, choice }), {
      '@type': '/cosmwasm.wasm.v1.MsgExecuteContract', sender: voter, contract: mod.address,
      msg: { vote: { proposal_id: 7, vote: choice } },
    });
  }
  assert.throws(() => executeVote({ proposalId: 7, choice: 'execute' }));
});
