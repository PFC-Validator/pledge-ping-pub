import test from 'node:test';
import assert from 'node:assert/strict';
import { readPower } from '../src/libs/votingPower.ts';

test('read every validator at one height even when next_key is missing', async (t) => {
  let height = '42',
    lastKey = 'B';
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    const more = url.searchParams.get('pagination.offset') !== '0';
    calls.push([
      url.pathname.split('/').pop(),
      url.searchParams.get('pagination.offset'),
    ]);
    return Response.json({
      block_height: more ? height : '42',
      pagination: { total: '2', next_key: null },
      validators: [
        { pub_key: { key: more ? lastKey : 'A' }, voting_power: '10' },
      ],
    });
  });
  const read = () =>
    readPower('https://example.org', new AbortController().signal);
  assert.equal((await read()).rows.length, 2);
  assert.deepEqual(calls, [
    ['latest', '0'],
    ['42', '1'],
  ]);
  height = '43';
  await assert.rejects(read, /Incomplete/);
  height = '42';
  lastKey = 'A';
  await assert.rejects(read, /Invalid/);
});
