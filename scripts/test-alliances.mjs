import test from 'node:test';
import assert from 'node:assert/strict';
import {
  rewardsByApp,
  appVoteImpact,
  projectionRate,
  allocations,
  comparePeriods,
  groups,
  netRewards,
  sample,
  allianceReader,
} from '../src/libs/alliances.ts';

const asset = (denom, reward_weight) => ({
  denom,
  reward_weight,
  total_tokens: '1',
  is_initialized: true,
  reward_start_time: '2024-01-01T00:00:00Z',
});

test('staking shares include native stake and only active weights, including new groups', () => {
  const rows = groups(
    [
      asset('stable', '0.1'),
      asset('new', '0.05'),
      asset('off', '0'),
      { ...asset('future', '1'), reward_start_time: '2030-01-01T00:00:00Z' },
      { ...asset('empty', '1'), total_tokens: '0' },
      { ...asset('pending', '1'), is_initialized: false },
    ],
    Date.parse('2026-03-01')
  );
  assert.equal(rows.length, 6);
  assert.ok(Math.abs(rows[0].share - 0.1 / 1.15) < 1e-12);
  assert.equal(rows[0].share, rows[1].share * 2);
  assert.ok(rows.slice(2).every((g) => g.share === 0));
});

const event = (type, value) => ({ type, attributes: [{ key: 'amount', value }] });
const results = {
  finalize_block_events: [
    event('rewards', '4000ufoo,22500000.123uluna'),
    event('commission', '2500000.123uluna'),
    event('mint', '500uluna'),
    event('rewards', '20factory/contract/uluna'),
  ],
};

test('net LUNA sums decimal coins, subtracts commission and ignores unrelated events', () => {
  assert.equal(netRewards(results), 20);
  assert.equal(netRewards({ begin_block_events: results.finalize_block_events }), 20);
  assert.ok(Number.isNaN(netRewards({})));
  assert.ok(Number.isNaN(netRewards({ begin_block_events: [event('rewards', '500uluna')] })));
});

test('annual projection uses chain pace and excludes unavailable heights', async () => {
  const signal = new AbortController().signal;
  const node = { time: async (h) => 6000 * h, call: async (_, p) => (p.height === '1000' ? {} : results) };
  const estimate = await sample(node, 1000, 6000000, signal);
  assert.equal(estimate.count, 7);
  assert.equal(estimate.block, 20);
  assert.equal(estimate.year, (20 * 365 * 86400) / 6);
  assert.ok(Number.isNaN((await sample({ ...node, time: async () => NaN }, 1000, 6000000, signal)).year));
  assert.ok(Number.isNaN((await sample(node, 2, 12000, signal)).block));
});

const allocation = (id, distribution, total_vp) => ({ asset: { cw20: id }, distribution, total_vp });
test('applied weights and raw gauge votes join by asset, never by rank', () => {
  const applied = [allocation('a', '.8'), { asset: { native: 'lp' }, distribution: '.2' }];
  const gauge = { total_gauge_vp: '100', assets: [allocation('b', '0', '1'), allocation('a', '.8', '79')] };
  const rows = allocations(applied, gauge);
  assert.deepEqual(
    rows.map((e) => [e.id, e.share, e.votes]),
    [
      ['a', 0.8, 0.79],
      ['lp', 0.2, undefined],
      ['b', 0, 0.01],
    ]
  );
  assert.throws(() => allocations([allocation('a', '.97')]));
  assert.throws(() => allocations([allocation('a', '.5'), allocation('a', '.5')]));
});

test('provisional allocations retain dropped pools without changing the applied distribution', () => {
  const now = allocations([allocation('a', '.8'), allocation('b', '.2')]);
  const next = comparePeriods(now, [allocation('b', '.9'), allocation('new', '.1')]);
  assert.deepEqual(
    next.map((e) => [e.id, e.previous, e.share]),
    [
      ['b', 0.2, 0.9],
      ['new', 0, 0.1],
      ['a', 0.8, 0],
    ]
  );
  assert.equal(now[0].share, 0.8);
});

test('discover connectors on the selected chain and preserve the split if next period is missing', async (t) => {
  const replies = {
    all_addresses: [
      ['CONNECTOR__custom', 'issuer'],
      ['ASSET_GAUGE', 'gauge'],
      ['ASSET_STAKING__custom', 'staking'],
    ],
    config: { alliance_token_denom: 'factory/issuer/vt', fee: '0', reward_denom: 'uluna' },
    reward_distribution: [allocation('pool', '1')],
    distributions: [{ gauge: 'custom', period: 9, total_gauge_vp: '3', assets: [allocation('pool', '1', '3')] }],
  };
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.ok(url.startsWith('https://lane.example/'));
    const query = JSON.parse(atob(decodeURIComponent(url.split('/').pop())));
    if (query.distributions?.time) return new Response(null, { status: 503 });
    return Response.json({ data: replies[Object.keys(query)[0]] });
  });
  const rows = groups([asset('factory/issuer/vt', '0.1')], Date.parse('2026-01-01'));
  await allianceReader('https://lane.example', new AbortController().signal).routes(rows);
  assert.equal(rows[0].name, 'TLA-Custom');
  assert.equal(rows[0].exits[0].share, 1);
  assert.equal(rows[0].preview, undefined);
});

test('the verified pool factory distinguishes identical pairs and supports both LP formats', async (t) => {
  const reader = allianceReader('https://lane.example', new AbortController().signal);
  let issuer = 'terra14x9fr055x5hvr48hzy2t4q7kvjvfttsvxusa4xsdcy702mnzsvuqprer8r';
  let lp = 'terra1lp';
  let pairAddress = 'terra1pool';
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (!url.includes('/smart/')) return Response.json({ contract_info: { creator: issuer } });
    const query = JSON.parse(atob(decodeURIComponent(url.split('/').pop())));
    return Response.json({
      data: query.minter
        ? { minter: 'terra1pool' }
        : { contract_addr: pairAddress, liquidity_token: lp, asset_infos: [{ native_token: { denom: 'uluna' } }] },
    });
  });
  assert.equal((await reader.destination('terra1lp', '')).app, 'Astroport');
  issuer = 'terra1f4cr4sr5eulp3f2us8unu6qv8a5rhjltqsg7ujjx6f2mrlqh923sljwhn3';
  lp = { token: { contract_addr: 'terra1lp' } };
  assert.equal((await reader.destination('terra1lp', '')).app, 'SkeletonSwap');
  assert.equal(await reader.destination('terra1other', ''), undefined);
  const id = 'factory/terra1pool/uLP';
  lp = { native_token: { denom: id } };
  assert.equal((await reader.destination(id, 'terra1pool')).app, 'SkeletonSwap');
  issuer = 'other';
  assert.equal((await reader.destination(id, 'terra1pool')).app, 'Unknown app');
  pairAddress = 'another pool';
  assert.equal(await reader.destination(id, 'terra1pool'), undefined);
});

test('a lending proxy with no LP reports its own app, never a swap venue', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) =>
    Response.json(
      url.includes('/smart/')
        ? { data: null }
        : { contract_info: { creator: 'terra1y6hfmr3lxxj6srduhlfz96x7sga2984pr757a0nrfuqxa9rqxapqcjv4zz' } }
    )
  );
  const reader = allianceReader('https://lane.example', new AbortController().signal);
  assert.deepEqual(await reader.destination('terra1proxy', ''), { app: 'Credia lending', address: 'terra1proxy' });
});

test('app totals weight applied exits by group, including separate routes to the same app', () => {
  const a = {
    share: 0.08,
    exits: [
      { id: 'one', share: 0.5 },
      { id: 'two', share: 0.25 },
      { id: 'three', share: 0.25 },
    ],
    preview: { exits: [{ id: 'four', share: 1 }] },
  };
  const b = {
    share: 0.04,
    exits: [
      { id: 'one', share: 1 },
      { id: 'voteOnly', share: 0 },
    ],
  };
  const data = rewardsByApp([a, b, { share: 0, exits: [{ id: 'inactive', share: 1 }] }], {
    one: { app: 'Astroport' },
    two: { app: 'Astroport' },
    three: { app: 'SkeletonSwap' },
  });
  assert.equal(data.pending, 0);
  assert.equal(data.missing, 0);
  assert.deepEqual(
    data.rows.map((r) => [r.app, r.fraction]),
    [
      ['Astroport', 0.1],
      ['SkeletonSwap', 0.02],
    ]
  );
  assert.deepEqual(
    data.rows[0].sources.map((s) => [s.group, s.exits.length, s.fraction]),
    [
      [a, 2, 0.06],
      [b, 1, 0.04],
    ]
  );
});

test('app totals wait for lookups and leave unidentified incentives out of known apps', () => {
  const rows = [
    {
      share: 0.1,
      exits: [
        { id: 'x', share: 0.5 },
        { id: 'y', share: 0.5 },
      ],
    },
    { share: 0.05, exits: [] },
    {
      share: 0.01,
      exits: [
        { id: 'backing', app: 'Alliance DAO', share: 0.9 },
        { id: 'treasury', app: 'Alliance DAO', share: 0.1 },
      ],
    },
  ];
  const waiting = rewardsByApp(rows, { x: { app: 'Astroport' } });
  assert.equal(waiting.pending, 1);
  assert.deepEqual(waiting.rows, []);
  for (const y of [{}, { app: 'Unknown app' }]) {
    const result = rewardsByApp(rows, { x: { app: 'Astroport' }, y });
    assert.equal(result.pending, 0);
    assert.equal(result.missing, 0.1);
    assert.equal(result.rows.length, 2);
    assert.equal(result.rows[1].app, 'Alliance DAO');
    assert.ok(Math.abs(result.rows.reduce((sum, r) => sum + r.fraction, result.missing) - 0.16) < 1e-12);
  }
});

const votingGroup = (denom, share, exits, future) => ({
  denom,
  share,
  exits,
  staking: 'staking',
  period: 214,
  preview: { period: 215, exits: future },
});
const pools = { a: { app: 'A' }, b: { app: 'B' }, c: { app: 'C' }, d: { app: 'D' } };
const route = (id, share) => ({ id, share });
test('app vote comparison keeps new and dropped apps, sums weighted groups and holds fixed rewards steady', () => {
  const groups = [
    votingGroup('one', 0.1, [route('a', 1)], [route('b', 0.5), route('c', 0.5)]),
    votingGroup('two', 0.05, [route('b', 1)], [route('c', 1)]),
    { denom: 'fixed', share: 0.01, exits: [route('d', 1)] },
    { denom: 'off', share: 0, staking: 'idle', exits: [] },
  ];
  const { period, rows } = appVoteImpact(groups, pools);
  assert.equal(period, 215);
  assert.deepEqual(
    rows.map((r) => [r.app, r.now, r.next, r.delta]),
    [
      ['C', 0, 0.1, 0.1],
      ['B', 0.05, 0.05, 0],
      ['D', 0.01, 0.01, 0],
      ['A', 0.1, 0, -0.1],
    ]
  );
  assert.deepEqual(
    rows[1].sources.map((s) => [s.group.denom, s.delta]),
    [
      ['one', 0.05],
      ['two', -0.05],
    ]
  );
  assert.equal(
    rows.reduce((sum, r) => sum + r.delta, 0),
    0
  );
  assert.equal(groups[0].exits[0].id, 'a');
});
test('missing previews, mixed periods and unresolved apps do not produce artificial losses', () => {
  const g = votingGroup('one', 0.1, [route('a', 1)], [route('b', 1)]);
  const h = votingGroup('two', 0.05, [route('b', 1)], [route('c', 1)]);
  for (const invalid of [
    { ...h, preview: undefined },
    { ...h, preview: { ...h.preview, period: 216 } },
    { ...h, exits: [] },
  ]) {
    assert.equal(appVoteImpact([g, invalid], pools).rows, undefined);
  }
  for (const unresolved of [{ a: pools.a }, { a: pools.a, b: {} }, { a: pools.a, b: { app: 'Unknown app' } }]) {
    assert.equal(appVoteImpact([g], unresolved).rows, undefined);
  }
});
test('the same reward rate drives weekly, per-block and annual comparisons', () => {
  const basis = { block: 2, year: 36500 };
  assert.equal(projectionRate(basis, '7 days'), 700);
  assert.equal(projectionRate(basis, 'Per block'), 2);
  assert.equal(projectionRate(basis, '12 months'), 36500);
  assert.ok(Number.isNaN(projectionRate(undefined, '7 days')));
});

test('CW20 pools verify the LP and factory and match reserves by asset even in reverse order', async (t) => {
  const reader = allianceReader('https://lane.example', new AbortController().signal);
  const assets = ['PAXG', 'WBTC'].map((denom) => ({ native_token: { denom } }));
  let creator = 'terra14x9fr055x5hvr48hzy2t4q7kvjvfttsvxusa4xsdcy702mnzsvuqprer8r';
  let unavailable = false;
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (!url.includes('/smart/')) return Response.json({ contract_info: { creator } });
    const query = JSON.parse(atob(decodeURIComponent(url.split('/').pop())));
    if (query.pair) return Response.json({ data: {
      contract_addr: 'terra1pool', liquidity_token: 'terra1lp', asset_infos: assets, pair_type: { custom: 'concentrated' },
    } });
    if (unavailable) return new Response(null, { status: 503 });
    return Response.json({ data: { assets: [{ info: assets[1], amount: '12' }, { info: assets[0], amount: '34' }] } });
  });
  const pool = await reader.cw20Pool('terra1pool', 'terra1lp');
  assert.equal(pool.kind, 'concentrated');
  assert.deepEqual(pool.reserves, ['34', '12']);
  assert.equal(await reader.cw20Pool('terra1pool', 'terra1other'), undefined);
  unavailable = true;
  assert.deepEqual((await reader.cw20Pool('terra1pool')).reserves, [undefined, undefined]);
  creator = 'other';
  assert.equal(await reader.cw20Pool('terra1pool'), undefined);
});
