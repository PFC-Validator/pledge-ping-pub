import test from 'node:test';
import assert from 'node:assert/strict';
import {
  display,
  poolState,
  preview,
  units,
  loadPool,
} from '../src/libs/liquidStaking.ts';

const target = {
  validator: 'terravaloper1' + 'a'.repeat(38),
  eligible: true,
  weight: '100',
  delegated: '0',
  target: '0',
};
const sample = {
  pool: {
    bond_denom: 'uluna',
    receipt_denom: 'uxluna',
    backing: '0',
    supply: '0',
    pause: { paused: false, reason: '' },
    pending_rewards: '0',
    queued_shares: '0',
  },
  params: {
    deposits_disabled: false,
    min_initial_deposit: '1000000',
    min_locked_shares: '1000',
    max_epoch_mint_floor: '1000000000000',
    max_epoch_mint_bps: 1000,
  },
  epoch: {
    number: '0',
    next_boundary: '2026-12-17T16:48:43Z',
    supply_at_boundary: '0',
    minted: '0',
  },
  targets: [],
};

test('a live module with an empty roster only permits a hypothetical first receipt', () => {
  const pool = poolState(sample);
  assert.match(pool.blocker, /eligible validator/);
  assert.match(preview(pool, '0.999999').error, /first deposit/);
  assert.equal(display(preview(pool, '1').shares), '0.999');
  assert.equal(preview(pool, '10.000001').shares, 9999001n);
});

test('the first mint counts locked shares toward the epoch allowance', () => {
  const pool = poolState({
    ...sample,
    targets: [target],
    epoch: { ...sample.epoch, minted: '999999000000' },
  });
  assert.equal(pool.blocker, '');
  assert.equal(preview(pool, '1').shares, 999000n);
  assert.match(preview(pool, '1.000001').error, /allowance/);
});

test('active pool estimates floor the ratio, do not lock again and preserve integer precision', () => {
  const pool = poolState({
    ...sample,
    targets: [target],
    pool: {
      ...sample.pool,
      supply: '2000000000000000000',
      backing: '3000000000000000000',
    },
    epoch: {
      ...sample.epoch,
      supply_at_boundary: '2000000000000000000',
      minted: '5',
    },
  });
  assert.equal(pool.remaining, 199999999999999995n);
  assert.equal(preview(pool, '1').shares, 666666n);
  assert.equal(
    display(preview(pool, '30000000000.123456').shares),
    '20,000,000,000.082304'
  );
  assert.match(preview(pool, '0.000001').error, /zero/);
  for (const text of ['1e2', '-1', '0.0000001', '1,000', '', '1x'])
    assert.equal(units(text), undefined);
});

test('paused, disabled, ineligible, exhausted and inconsistent pools withhold deposit preparation', () => {
  const ready = { ...sample, targets: [target] };
  for (const patch of [
    { pool: { ...ready.pool, pause: { paused: true, reason: 'halt' } } },
    { params: { ...ready.params, deposits_disabled: true } },
    { targets: [{ ...target, eligible: false }] },
    { epoch: { ...ready.epoch, minted: ready.params.max_epoch_mint_floor } },
    { pool: { ...ready.pool, backing: '20' } },
  ])
    assert.ok(poolState({ ...ready, ...patch }).blocker);
  for (const patch of [
    { receipt_denom: 'unknown' },
    { supply: '-1' },
    { pause: {} },
  ])
    assert.throws(() =>
      poolState({ ...ready, pool: { ...ready.pool, ...patch } })
    );
});

test('partial module responses never imply a working pool', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => {
    const key = url.split('/').at(-1);
    return key === 'targets'
      ? new Response(null, { status: 501 })
      : Response.json(key === 'pool' ? sample.pool : { [key]: sample[key] });
  });
  await assert.rejects(
    loadPool('https://test.invalid', new AbortController().signal),
    /query failed/
  );
});
