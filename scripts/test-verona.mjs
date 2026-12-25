import assert from 'node:assert/strict';
import test from 'node:test';
import { archiveRange, packets, rpcHead } from '../src/libs/verona.ts';
import { archiveFor } from '../src/libs/archive.ts';

const signal = new AbortController().signal;
const chain = 'xion-mainnet-1';

test('Verona reads only its own archive, RPC and packet window', async (t) => {
  assert.equal(archiveFor('verona', 'verona'), null);
  const archive = {
    chainId: chain,
    firstHeight: 27232700,
    lastHeight: 27234322,
  };
  const result = {
    node_info: { network: chain },
    sync_info: { latest_block_height: '0', catching_up: true },
  };
  const feed = {
    chain_id: chain,
    missing_blocks: 14,
    rejected_blocks: 0,
    evicted_events: 1,
    events: [
      {
        kind: 'send_packet',
        height: 27233448,
        sequence: '10861',
        src: { chain, channel: 'channel-2' },
        dst: { chain: 'noble-1', channel: 'channel-113' },
      },
    ],
  };
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    assert.equal(init.credentials, 'omit');
    switch (path) {
      case '/graphql':
        assert.equal(init.method, 'POST');
        assert.match(
          JSON.parse(init.body).query,
          /archive\{chainId firstHeight lastHeight\}/
        );
        return Response.json({ data: { archive } });
      case '/rpc/status':
        return Response.json({ result });
      case '/ibc/observations':
        return Response.json(feed);
      default:
        assert.fail(path);
    }
  });
  assert.deepEqual(await archiveRange(signal), {
    first: 27232700,
    last: 27234322,
  });
  assert.deepEqual(await rpcHead(signal), { height: 0, syncing: true });
  assert.deepEqual(await packets(signal), feed);
  feed.events = [];
  assert.deepEqual(await packets(signal), feed);
  archive.chainId = result.node_info.network = feed.chain_id = 'phoenix-1';
  for (const read of [archiveRange, rpcHead, packets])
    await assert.rejects(read(signal), /Invalid Verona/);
});
