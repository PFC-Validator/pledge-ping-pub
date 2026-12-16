import test from 'node:test';
import assert from 'node:assert/strict';
import { chainReport, movementSummary } from '../src/libs/chainLiquidity.ts';
import { loadChainReport } from '../src/libs/liquidity.ts';

const key = 'cw20:terra1pool';
const pool = {
  Total: '150',
  ULunaPerUnit: '2000000',
  Unattributed: '1',
  Weight: '0.25',
  Positions: {
    alice: { Direct: '70', Amplified: '10' },
    bob: { Direct: '69', Amplified: '0' },
    empty: { Direct: '0', Amplified: '0' },
  },
  EstimatedWeeklyLuna: '10',
  EstimatedAPRPercent: '78.3',
  EstimatedWeeklyLunaByWallet: { alice: '5.2' },
};
const baseline = {
  StartHeight: 10,
  StartTime: '2026-11-15T10:00Z',
  DeltaUnits: '50',
  FlowULuna: '50000000',
  RepricingULuna: '150000000',
};
const group = { Pools: { [key]: pool }, Movement: { '30d': { [key]: baseline } } };
const report = {
  Version: 1,
  Height: 100,
  Time: '2026-12-15T10:00Z',
  Groups: { stable: group },
  Rewards: {
    After: '2026-12-14T20:00Z',
    Through: '2026-12-15T10:00Z',
    Intervals: 4,
    ObservedWeeklyLuna: '100',
    TheoreticalWeeklyLuna: '80',
  },
};
const parse = (changes = {}, current) =>
  chainReport({
    tlaLiquidityShadow: JSON.stringify({ ...report, ...changes }),
    tlaLiquidity: { current },
  });

test('published labels carry no balances or rewards into group-specific registrations', () => {
  const current = JSON.stringify({
    pools: [{ key, name: 'Example', dex: 'Astroport', Total: '888', EstimatedAPRPercent: 0 }],
  });
  const data = parse({ Groups: { stable: group, project: { ...group, DistributionChanged: true } } }, current);
  const [a, b] = data.rows;
  assert.equal(a.name, 'Example');
  assert.equal(a.app, 'Astroport');
  assert.notEqual(a.id, b.id);
  assert.equal(a.staked, 300);
  assert.equal(a.apr, 78.3);
  assert.equal(a.weekly, 10);
  assert.equal(a.positions[0].weekly, 5.2);
  assert.equal(a.positions.length, 2);
  assert.equal(
    a.positions.reduce((sum, h) => sum + h.balance, a.residual),
    a.total
  );
  assert.equal(b.weekly, null);
  assert.equal(b.apr, null);
  assert.equal(b.positions[0].weekly, null);
  assert.equal(data.hours, 14);
  assert.equal(data.observed, 100);
  assert.equal(data.theoretical, 80);
});

test('priced totals use the intersection, while unpriced LP changes still have percentages', () => {
  const other = {
    Pools: { [key]: { ...pool, ULunaPerUnit: null } },
    Movement: { '30d': { [key]: { ...baseline, RepricingULuna: null } } },
  };
  const { rows } = parse({ Groups: { stable: group, project: other } }, 'bad labels');
  assert.equal(rows[1].name, undefined);
  assert.equal(rows[1].staked, null);
  assert.equal(rows[1].d30.percent, 50);
  assert.deepEqual(movementSummary(rows, 'd30'), { compared: 2, priced: 1, flow: 50, price: 150, net: 200 });
  assert.equal(rows[0].d90, null);
  assert.deepEqual(movementSummary(rows, 'd90'), { compared: 0, priced: 0, flow: null, price: null, net: null });
});

test('opening zero, true zero movement and large raw balances remain distinguishable', () => {
  const amount = '9007199254740993001';
  const stable = {
    Pools: { [key]: { ...pool, Total: amount } },
    Movement: {
      '30d': { [key]: { ...baseline, DeltaUnits: '9007199254740993000' } },
      '90d': { [key]: { ...baseline, DeltaUnits: amount } },
    },
  };
  const { rows } = parse({ Groups: { stable } });
  assert.equal(rows[0].d30.percent, 100 * Number('9007199254740993000'));
  assert.equal(rows[0].d90.percent, null);
  const flat = {
    ...group,
    Movement: { '90d': { [key]: { ...baseline, DeltaUnits: '0', FlowULuna: '0', RepricingULuna: '0' } } },
  };
  const result = parse({ Groups: { stable: flat }, Rewards: null });
  assert.equal(result.observed, null);
  assert.equal(result.rows[0].d90.percent, 0);
  assert.equal(movementSummary(result.rows, 'd90').net, 0);
});

test('malformed or unavailable chain reports cannot turn into published or zero data', async (t) => {
  assert.throws(() => parse({ Version: 2 }));
  assert.throws(() => parse({ Groups: {} }));
  assert.throws(() => parse({ Groups: { stable: { Pools: { [key]: { ...pool, Total: 123 } } } } }));
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://graphql.phoenix.pfc.zone/graphql');
    assert.match(JSON.parse(options.body).query, /tlaLiquidityShadow/);
    return Response.json({ data: { tlaLiquidityShadow: null, tlaLiquidity: { current: '{}' } } });
  });
  const response = await loadChainReport(new AbortController().signal);
  assert.throws(() => chainReport(response));
  assert.equal(fetch.mock.callCount(), 1);
});
