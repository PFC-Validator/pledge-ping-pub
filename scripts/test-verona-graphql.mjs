import assert from 'node:assert/strict';
import test from 'node:test';
import { catalog, coverage } from '../src/libs/veronaGraphql.ts';

const signal = new AbortController().signal;
const range = (startHeight, endHeight) => ({ startHeight, endHeight });
const page = (coverage, nextAfter = null) => ({
  archive: {
    chainId: 'xion-mainnet-1',
    firstHeight: 5,
    lastHeight: 12,
    coverage,
    nextAfter,
  },
});
function serve(t, ...pages) {
  const queries = [];
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    assert.equal(path, '/graphql');
    assert.equal(options.method, 'POST');
    queries.push(JSON.parse(options.body).query);
    const data = pages.shift();
    return Response.json({ data });
  });
  return queries;
}
test('coverage counts inclusive ranges, preserves holes across pages and freezes the tip', async (t) => {
  const second = page([range(10, 13)]);
  second.archive.lastHeight = 13;
  const queries = serve(t, page([range(5, 7)], 5), second);
  assert.deepEqual(await coverage(signal), {
    ranges: [range(5, 7), range(10, 12)],
    gaps: [range(8, 9)],
    total: 6,
  });
  assert.match(queries[1], /after:5/);
});
test('empty archive differs from unavailable or malformed coverage', async (t) => {
  const empty = page([]);
  empty.archive.firstHeight = empty.archive.lastHeight = null;
  const wrong = page([range(5, 12)]);
  wrong.archive.chainId = 'phoenix-1';
  serve(
    t,
    empty,
    wrong,
    page([range(5, 8)]),
    page([range(5, 8), range(8, 12)]),
    page([range(5, 6)], 0)
  );
  assert.equal((await coverage(signal)).total, 0);
  for (let i = 0; i < 4; i++) await assert.rejects(coverage(signal));
});
test('query catalog uses live argument types and return fields', async (t) => {
  const item = { kind: 'OBJECT', name: 'Block' };
  const type = { kind: 'LIST', ofType: { kind: 'NON_NULL', ofType: item } };
  const field = {
    name: 'blocks',
    type,
    args: [{ name: 'limit', type: { name: 'Int' } }],
  };
  serve(t, {
    ...page([]),
    __schema: {
      queryType: { fields: [field] },
      types: [{ name: 'Block', fields: [{ name: 'height' }] }],
    },
  });
  const [f] = await catalog(signal);
  assert.equal(f.returns, '[Block!]');
  assert.deepEqual(f.args, ['limit: Int']);
  assert.deepEqual(f.selections, ['height']);
});
