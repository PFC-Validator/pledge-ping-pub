import type { Block } from '@/types';

export function validHeight(height: unknown): boolean {
  return (typeof height === 'number' || (typeof height === 'string' && /^[0-9]+$/.test(height)))
    && Number.isSafeInteger(Number(height)) && Number(height) > 0;
}

// A long gap should cost no more than a short catch-up. Prefer the last few
// blocks that can still be displayed and stop when the page changes lanes.
export async function recentBlocks(
  client: { block(height: number): Promise<Block> },
  latest: Block,
  previous: string | undefined,
  limit: number,
  current: () => boolean,
): Promise<Block[]> {
  const { height, chain_id } = latest.block.header;
  if (!validHeight(height)) return [];
  if (!validHeight(previous)) return [latest];
  const end = Number(height);
  const first = Math.max(Number(previous) + 1, end - 8, end - limit + 1);
  const blocks: Block[] = [];
  for (let h = first; h < end; h++) {
    if (!current()) return [];
    const block = await client.block(h).catch(() => null);
    if (block?.block?.header?.chain_id === chain_id && Number(block.block.header.height) === h) blocks.push(block);
  }
  return current() ? [...blocks, latest] : [];
}
