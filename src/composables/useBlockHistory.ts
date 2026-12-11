import { computed, shallowRef, watch } from 'vue';
import type { NodeClient } from '@/libs/node';

interface BlockMeta {
  header: { height: string; time: string; proposer_address: string };
  num_txs: string;
  block_size: string;
}

// The blockchain method returns up to 20 headers in one call, newest first.
// Only compare consecutive heights, even if a node has pruned part of the range.
export function useBlockHistory(client: () => NodeClient | undefined, height: () => string | undefined) {
  const history = shallowRef<BlockMeta[]>([]);
  const unavailable = shallowRef(false);
  watch([client, height], async ([node, head], [previous], onCleanup) => {
    if (node !== previous || !head) history.value = [];
    unavailable.value = false;
    if (!node || !head) return;
    let current = true;
    onCleanup(() => { current = false; });
    const result = await node.call<{ block_metas: BlockMeta[] }>('blockchain', {
      minHeight: String(Math.max(1, Number(head) - 19)),
      maxHeight: head,
    }).catch(() => null);
    if (!current) return;
    history.value = (result?.block_metas || []).filter((meta) =>
      meta.header?.height && Number.isFinite(Date.parse(meta.header.time))).reverse();
    unavailable.value = !history.value.length;
  }, { immediate: true });

  const blocks = computed(() => history.value.map((item, i, list) => {
    const header = item.header;
    const before = list[i - 1]?.header;
    const time = Date.parse(header.time);
    const elapsed = before && Number(before.height) + 1 === Number(header.height)
      ? time - Date.parse(before.time) : 0;
    return {
      height: header.height,
      time,
      proposer: header.proposer_address,
      txs: Number(item.num_txs),
      bytes: Number(item.block_size),
      seconds: elapsed > 0 ? elapsed / 1000 : null,
    };
  }));
  const intervals = computed(() => blocks.value.flatMap((block) => block.seconds ?? []));
  const mean = computed(() => intervals.value.length
    ? intervals.value.reduce((sum, value) => sum + value, 0) / intervals.value.length : null);
  return { blocks, mean, unavailable };
}
