import test from 'node:test';
import assert from 'node:assert/strict';
import { bridge, movement, samples, liquidityData, loadLiquidity } from '../src/libs/liquidity.ts';

const point = (d, staked_usd) => ({ d, staked_usd, weekly_rewards_usd: 100, apr_pct: 20 });
const start = (d) => ({
  ...point(d, 1000),
  change_usd: -350,
  because: { liquidity_usd: -200, price_usd: -100, pools_joined_usd: 50, pools_dropped_usd: -100 },
});
const pool = {
  key: 'cw20:lp',
  name: 'LP',
  bucket: 'stable',
  dex: 'astroport',
  now: { lp: 100, usd: 400, apr_pct: 34, weekly_rewards_usd: 30 },
  d30: { lp: 150, usd: 700, apr_pct: 20 },
  d90: null,
};
const stats = { accounts: 1, luna_wk_then: 5, luna_wk_now: 10 };
const holders = {
  since: '2026-11-27',
  read_at: '2026-12-13T08:00:00Z',
  now: { accounts_n: 5, top_pct: [1, 5, 10] },
  then: { accounts_n: 6, top_pct: [1, 5, 10] },
  rewards_now: { top_pct: [3, 6, 12] },
  earning: { since: '2026-11-27', left: stats, cut: stats, added: stats, new: stats, about_the_same: stats },
};
const report = {
  holders,
  as_of: '2026-12-13',
  now: point('2026-12-13', 650),
  d30: start('2026-11-13'),
  d90: start('2026-09-14'),
  series: [point('2026-10-01', 930), point('2026-11-22', 750), point('2026-12-13', 650)],
  pools: [pool],
};
const address = 'terra1' + 'a'.repeat(38);
const current = {
  capturedAt: holders.read_at,
  pools: [{ key: 'cw20:lp', holders: [{ a: address, pct: 15, amp_pct: 10, direct_pct: 5 }] }],
};
const earning = {
  as_of: report.as_of,
  since: holders.since,
  accounts: { [address]: { c: 'same', usd: [200, 220], luna_wk: [5, 10] } },
};
const enc = JSON.stringify;

test('separate changes in LP quantity, price and list membership', () => {
  const move = movement(pool, 'd30');
  assert.equal(move.usd, -200);
  assert.ok(Math.abs(move.pct + 100 / 3) < 1e-8);
  assert.equal(movement(pool, 'd90'), undefined);
  assert.equal(movement({ ...pool, now: { ...pool.now, lp: 0 } }, 'd30'), undefined);
  assert.equal(movement({ ...pool, now: { ...pool.now, lp: 150 } }, 'd30').usd, 0);
  assert.deepEqual(
    bridge(report, 'd30').map((s) => s.to),
    [1000, 800, 700, 600, 650, 650]
  );
});

test('period sampling keeps exact endpoint values and excludes out-of-window dates', () => {
  assert.deepEqual(
    samples(report, 'd30').map((s) => s.d),
    ['2026-11-13', '2026-11-22', '2026-12-13']
  );
  assert.equal(samples(report, 'd90').length, 4);
});

test('malformed or unreconciled snapshots cannot be displayed as zero flows', () => {
  assert.throws(() => liquidityData({ ...report, d30: { ...report.d30, change_usd: 0 } }));
  assert.throws(() => liquidityData({ ...report, now: { ...report.now, staked_usd: null } }));
  assert.throws(() => liquidityData({ ...report, pools: [{ ...pool, now: { ...pool.now, lp: -10 } }] }));
});

test('missing, mismatched or malformed details leave the summary intact', () => {
  const r = liquidityData(
    report,
    { ...current, capturedAt: '2026-12-10T10:30:00Z' },
    { ...earning, since: report.d90.d }
  );
  assert.equal(r.current, undefined);
  assert.equal(r.earning, undefined);
  assert.equal(r.report.holders.since, holders.since);
  assert.equal(liquidityData(report, 'bad', 'bad').report.now.d, report.as_of);
  assert.equal(
    liquidityData(report, { ...current, pools: [{ key: 'a', holders: [{ a: 'bad', pct: 5 }] }] }).current,
    undefined
  );
});

test('GraphQL accepts the agreed string fields in a single request', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(opts.method, 'POST');
    assert.equal(url, 'https://graphql.phoenix.pfc.zone/graphql');
    assert.match(JSON.parse(opts.body).query, /tlaLiquidity\s*\{\s*thenNow current earning/);
    return Response.json({
      data: {
        tlaLiquidity: {
          coverage: '20 observations',
          asOf: report.as_of,
          gaps: ['repaired pool day'],
          thenNow: enc(report),
          current: enc(current),
          earning: enc(earning),
        },
      },
    });
  });
  const data = await loadLiquidity(new AbortController().signal);
  assert.equal(mock.mock.callCount(), 1);
  assert.equal(data.source, 'Phoenix GraphQL');
  assert.equal(data.coverage, '20 observations');
  assert.deepEqual(data.gaps, ['repaired pool day']);
  assert.equal(data.earning.accounts[address].luna_wk[1], 10);
  assert.equal(data.current.pools[0].holders[0].amp_pct, 10);
});

test('unavailable GraphQL uses published snapshots and labels partial data', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.endsWith('/graphql')) return Response.json({ errors: [{ message: 'unavailable' }] });
    if (url.endsWith('then-now.json')) return Response.json(report);
    if (url.endsWith('current.json')) return Response.json(current);
    return new Response('', { status: 503 });
  });
  const data = await loadLiquidity(new AbortController().signal);
  assert.equal(data.source, 'TLA snapshots');
  assert.ok(data.current);
  assert.equal(data.earning, undefined);
});

test('cancellation never starts a fallback request', async (t) => {
  const controller = new AbortController();
  const mock = t.mock.method(globalThis, 'fetch', async () => {
    controller.abort();
    throw controller.signal.reason;
  });
  await assert.rejects(loadLiquidity(controller.signal), { name: 'AbortError' });
  assert.equal(mock.mock.callCount(), 1);
});
