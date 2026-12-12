<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { Icon } from '@/plugins/icons';
import { useBaseStore, useBlockchain } from '@/stores';
import { useSearch } from '@/stores/useSearch';
import { rowOfFound, type TxRow } from '@/libs/tx';
import type { Found } from '@/libs/node';
import { int } from '@/libs/format';
import ArchiveCoverage from '@/components/ArchiveCoverage.vue';
import PageHead from '@/components/PageHead.vue';
import TxTable from '@/components/TxTable.vue';
import Empty from '@/components/Empty.vue';
import PaginationBar from '@/components/PaginationBar.vue';
import { edition, emptyBlocks } from '@/libs/edition';

const props = defineProps(['chain']);

const base = useBaseStore();
const blockchain = useBlockchain();
const search = useSearch();

// A page holds this many transactions. The first reading looks this many blocks back, and then ten times as far at
// a time, for as long as the node's index holds less than the pages ask for.
const PAGE = 25;
const LOOK = 600;

// A page is being read, has been read, holds nothing the node has indexed, or was not answered by the node.
const state = ref<'reading' | 'ready' | 'empty' | 'refused'>('reading');
const rows = ref<TxRow[]>([]);
const total = ref(0);
const page = ref(1);
// How far back was read, and where the head stood then: the pages after the first are read as far back, and the
// first is read again once the head has moved a page's worth of blocks on.
const back = ref(LOOK);
const headAt = ref(0);
// Whether none of the lane's nodes answered and its API passed the list on. An API gives a search's first hundred
// however far back it reaches, so nothing is read further back for it.
const passed = ref(false);
// Whether the reading went back to the chain's first block, or to where the node's index begins.
const whole = computed(() => headAt.value > 0 && headAt.value - back.value <= 0);
// Where the list was read from, as its caption says: the last so many blocks, the whole index, or what the API passed on.
const scope = computed(() => {
  if (passed.value) return 'the API passed on';
  return whole.value ? 'in the node’s index' : `in the last ${int(back.value)} blocks`;
});

// A transaction's time, placed between the newest and the oldest block on its page, by its height between theirs.
function placed(height: number, ends: { height: number; time: number }[]): string | undefined {
  const [top, bottom] = ends;
  const span = top.height - bottom.height;
  if (!Number.isFinite(top.time)) return undefined;
  if (!Number.isFinite(bottom.time) || span <= 0) return new Date(top.time).toISOString();
  return new Date(top.time - ((top.height - height) * (top.time - bottom.time)) / span).toISOString();
}

// Whether the reading to come is the first page read again. Such a reading leaves what the page holds in place
// until the new reading is in.
let again = false;
// The lane the list was last read for. Another lane's list starts from the nearest blocks whatever the last one
// had to be read.
let readFor = '';

async function load() {
  const chain = props.chain;
  const node = blockchain.node;
  const wanted = page.value;
  // Another page, or another lane, was opened while this one is being read.
  const stale = () => chain !== props.chain || node !== blockchain.node || wanted !== page.value;
  const refresh = again;
  again = false;
  if (chain !== readFor) {
    readFor = chain;
    back.value = LOOK;
    headAt.value = 0;
  }
  if (!refresh) {
    rows.value = [];
    state.value = 'reading';
  }
  try {
    const head = Number(base.latest?.block?.header?.height || 0) || Number((await node.block()).block.header.height);
    let found: Found[] = [];
    let count = 0;
    let relayed = false;
    let answered = false;
    // The first page starts from the nearest blocks, unless this lane's list has been read further back for; the
    // other pages are read as far back as the list was.
    let span = wanted === 1 ? Math.max(LOOK, back.value) : back.value;
    // The index is asked further back until it holds what the pages ask for, or the whole chain has been asked for.
    // An asking that is not answered ends it: what was found before then stands.
    for (;;) {
      if (stale()) return;
      try {
        ({ found, total: count, relayed } = await node.txs(`tx.height>=${Math.max(head - span + 1, 1)}`, wanted, PAGE));
        answered = true;
      } catch (error) {
        break;
      }
      back.value = span;
      if (relayed || count >= wanted * PAGE || head - span <= 0) break;
      span = Math.min(span * 10, head);
    }
    // Neither one of the lane's nodes nor its API answered.
    if (!answered) throw new Error('Neither a node nor the API answered');
    const heightOf = (item: Found) => Number(('node' in item ? item.node.height : item.api.height) || 0);
    // The times of the first and the last block the page stands in. A time the node does not give leaves the
    // transactions on the page without one.
    const heights = [...new Set(found.map(heightOf))].sort((a, b) => b - a);
    const ends = await Promise.all(
      [heights[0], heights[heights.length - 1]].map((height) =>
        height
          ? node
              .time(height)
              .then((time) => ({ height, time }))
              .catch(() => ({ height, time: NaN }))
          : Promise.resolve({ height, time: NaN }),
      ),
    );
    if (stale()) return;
    headAt.value = head;
    total.value = count;
    passed.value = relayed;
    // A transaction the API passed on carries its own time; one a node keeps in its index is placed on the page.
    rows.value = found.map((item) => rowOfFound(item, 'node' in item ? placed(heightOf(item), ends) : undefined));
    state.value = rows.value.length ? 'ready' : 'empty';
  } catch (error) {
    // A reading that came back too late, or one that was a refresh and was not answered, leaves the page as it is.
    if (!refresh && !stale()) state.value = 'refused';
  }
}
watch(() => [props.chain, page.value, blockchain.node], load, { immediate: true });

// The first page is read again once the head has moved on by as many blocks as it takes to fill a page.
watch(
  () => Number(base.latest?.block?.header?.height || 0),
  (head) => {
    if (page.value === 1 && headAt.value && head - headAt.value >= PAGE && state.value !== 'reading') {
      again = true;
      void load();
    }
  },
);
</script>

<route>
    {
    meta: {
        i18n: 'tx',
        order: 5
    }
    }
  </route>

<template>
  <div>
    <PageHead
      page="Transactions"
      :sub="`The latest transactions the ${edition.noun}’s node has indexed, newest first, decoded in the browser. Open one by its hash through search.`"
    >
      <template #actions>
        <button type="button" class="btn" @click="search.show()">
          <Icon icon="mdi:magnify" class="text-base" />Search
        </button>
      </template>
    </PageHead>
    <ArchiveCoverage :chain="chain" />

    <div class="cols">
      <section class="panel">
        <div class="panel-h">
          <h2>Transactions</h2>
          <span v-if="state === 'ready'" class="meta">{{ int(rows.length) }} of {{ int(total) }} {{ scope }}</span>
        </div>

        <Empty v-if="state === 'reading'" icon="mdi:swap-horizontal" title="Reading the node’s index…" />
        <Empty v-else-if="state === 'refused'" icon="mdi:server-network-off" title="Nothing answered">
          The {{ edition.noun }}’s nodes were asked for its latest transactions, and its API behind them, and none answered.
          <template #action>
            <button type="button" class="btn" @click="load()"><Icon icon="mdi:refresh" class="text-base" />Try again</button>
          </template>
        </Empty>
        <Empty v-else-if="state === 'empty'" icon="mdi:swap-horizontal" title="No transaction indexed">
          The node’s index holds no transaction {{ whole ? '' : `for the last ${int(back)} blocks` }}. {{ emptyBlocks }}
        </Empty>
        <div v-else class="tscroll"><TxTable :rows="rows" :chain="chain" /></div>
        <div v-if="state !== 'refused'" class="panel-f">
          <span v-if="passed">
            None of this {{ edition.noun }}’s nodes answered, so the list was read from its API. An API passes on the first
            hundred of what its node’s index holds {{ whole ? 'as far back as its index reaches' : `for the last ${int(back)} blocks` }}.
            A transaction’s own page carries what it says in full.
          </span>
          <span v-else>
            This list is what the node’s index holds {{ whole ? 'as far back as its index reaches' : `for the last ${int(back)} blocks` }}. A
            transaction’s own page carries what it says in full. Times are read from the first and the last block on
            the page and placed between them.
          </span>
          <PaginationBar :total="String(total)" :limit="PAGE" :page="page" :callback="(p: number) => (page = p)" />
        </div>
      </section>
    </div>
  </div>
</template>
