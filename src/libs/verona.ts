const chain = 'xion-mainnet-1';

type PacketEnd = { chain: string; channel: string };
type Packet = {
  kind: string;
  src: PacketEnd;
  dst: PacketEnd;
  height: number;
  sequence: string;
};
type Observations = {
  chain_id: string;
  events: Packet[];
  missing_blocks: number;
  rejected_blocks: number;
  evicted_events: number;
};

export async function read(path: string, signal: AbortSignal, query?: string) {
  const response = await fetch(path, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(9000)]),
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    ...(query && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    }),
  });
  if (!response.ok) throw Error('Service unavailable');
  const data = await response.json();
  if (path === '/rpc/status' && response.headers.get('X-Verona-Source') === 'burnt') data.backup = true;
  return data;
}

const count = (n: number) => Number.isSafeInteger(n) && n >= 0;

export async function archiveRange(signal: AbortSignal) {
  const result = await read(
    '/graphql',
    signal,
    '{archive{chainId firstHeight lastHeight}}'
  );
  const archive = result.data?.archive;
  if (
    result.errors?.length ||
    archive?.chainId !== chain ||
    !count(archive.firstHeight) ||
    !archive.firstHeight ||
    !count(archive.lastHeight) ||
    archive.lastHeight < archive.firstHeight
  ) {
    throw Error('Invalid Verona archive');
  }
  return {
    first: Number(archive.firstHeight),
    last: Number(archive.lastHeight),
  };
}

export async function rpcHead(signal: AbortSignal) {
  const { result, backup } = await read('/rpc/status', signal);
  const height = Number(result?.sync_info?.latest_block_height);
  const syncing = result?.sync_info?.catching_up;
  if (
    result?.node_info?.network !== chain ||
    !count(height) ||
    typeof syncing !== 'boolean' ||
    (!syncing && !height)
  ) {
    throw Error('Invalid Verona RPC status');
  }
  return { height, syncing, ...(backup && { backup: true }) };
}

export async function packets(signal: AbortSignal) {
  const feed: Observations = await read('/ibc/observations', signal);
  if (
    feed.chain_id !== chain ||
    !Array.isArray(feed.events) ||
    ![feed.missing_blocks, feed.rejected_blocks, feed.evicted_events].every(
      count
    ) ||
    !feed.events.every(
      (e) =>
        count(e.height) &&
        e.height > 0 &&
        typeof e.kind === 'string' &&
        /^\d+$/.test(e.sequence) &&
        [e.src, e.dst].some((end) => end.chain === chain) &&
        [e.src, e.dst].every(
          (end) =>
            typeof end.chain === 'string' && /^channel-\d+$/.test(end.channel)
        )
    )
  ) {
    throw Error('Invalid Verona observations');
  }
  return feed;
}
