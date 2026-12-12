<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useBlockchain } from '@/stores';
import { PageRequest } from '@/types';
import { int } from '@/libs/format';
import { rowOfResponse, type TxRow } from '@/libs/tx';
import { archiveAddress, archiveFor } from '@/libs/archive';
import { edition } from '@/libs/edition';
import ArchiveCoverage from './ArchiveCoverage.vue';
import ArchiveHistory from './ArchiveHistory.vue';
import Empty from './Empty.vue';
import PaginationBar from './PaginationBar.vue';
import TxTable from './TxTable.vue';

const props = defineProps<{ address: string; chain: string; sequence: number }>();
const blockchain = useBlockchain();
const limit = 10;
const tabs = ['Sent', 'Received'] as const;
type Direction = typeof tabs[number];
const archived = archiveAddress(props.address) && !!archiveFor(edition.edition, props.chain);
const selected = ref<Direction | 'Archive'>(archived ? 'Archive' : 'Sent');
const unavailable = ref(false);
function useLive() {
  unavailable.value = true;
  if (selected.value === 'Archive') selected.value = 'Sent';
}

function history(direction: Direction) {
  const page = ref(1);
  const total = ref<number | null>(null);
  const rows = ref<TxRow[]>([]);
  const state = ref<'loading' | 'ready' | 'failed'>('loading');
  const retry = ref(0);
  watch([page, retry, () => blockchain.rpc], async ([pageNumber, , rpc], _, onCleanup) => {
    let current = true;
    onCleanup(() => { current = false; });
    state.value = 'loading';
    const request = new PageRequest();
    request.limit = limit;
    request.setPage(pageNumber);
    try {
      const result = direction === 'Sent'
        ? await rpc.getTxsBySender(props.address, request)
        : await rpc.getTxs(`?events=coin_received.receiver='${props.address}'`, {}, request);
      if (!current) return;
      if (!Array.isArray(result?.tx_responses)) throw new Error('Missing transaction list');
      rows.value = result.tx_responses.map(rowOfResponse);
      total.value = Number(result.pagination?.total) || Number(result.total) || rows.value.length;
      state.value = 'ready';
    } catch {
      if (current) state.value = 'failed';
    }
  }, { immediate: true });
  return { page, total, rows, state, retry };
}

// Keep separate pages so switching direction never loses the reader's place.
const lists = ref({ Sent: history('Sent'), Received: history('Received') });
const active = computed(() => lists.value[selected.value === 'Archive' ? 'Sent' : selected.value]);
const start = computed(() => (active.value.page - 1) * limit);
</script>

<template>
  <section class="panel account-history" id="transactions">
    <div class="panel-h">
      <h2>Transactions</h2>
      <div class="seg" role="group" aria-label="Transactions">
        <button v-if="archived" type="button" :aria-pressed="selected === 'Archive'" @click="selected = 'Archive'; unavailable = false">Archive</button>
        <button v-for="tab in tabs" :key="tab" type="button" :aria-pressed="selected === tab" @click="selected = tab">
          {{ tab }}<span class="count">{{ lists[tab].total === null ? '—' : int(lists[tab].total) }}</span>
        </button>
      </div>
    </div>
    <div v-if="archived" class="archive-info">
      <ArchiveCoverage :chain="chain" />
      <p v-if="unavailable" class="muted" role="status">Archive unavailable. Showing the live index.</p>
    </div>
    <ArchiveHistory v-if="archived" v-show="selected === 'Archive'" :address="address" :chain="chain" @unavailable="useLive" />
    <template v-if="selected !== 'Archive'">
      <p v-if="active.state === 'loading'" class="panel-b muted" role="status">Loading transactions…</p>
      <Empty v-else-if="active.state === 'failed'" title="Transaction history unavailable">
        The index did not answer this search.
        <template #action><button class="btn" type="button" @click="active.retry++">Try again</button></template>
      </Empty>
      <Empty v-else-if="!active.rows.length" :title="'No ' + selected.toLowerCase() + ' transactions indexed'">
        <template v-if="selected === 'Sent' && sequence">Account sequence {{ int(sequence) }}. Earlier activity may be outside this node’s index.</template>
        <template v-else>This node returned no matching transactions.</template>
      </Empty>
      <div v-else class="tscroll"><TxTable :rows="active.rows" :chain="chain" /></div>
      <div v-if="active.total" class="panel-f">
        <span v-if="active.state === 'ready' && active.rows.length">{{ int(start + 1) }}–{{ int(start + active.rows.length) }} of {{ int(active.total) }} indexed · Newest first</span>
        <PaginationBar :page="active.page" :limit="limit" :total="String(active.total)" :callback="(page: number) => active.page = page" />
      </div>
      <div class="panel-f">Sent shows sender events. Received shows coin receipts. The node may retain only part of this account’s history.</div>
    </template>
  </section>
</template>

<style scoped>
.archive-info { padding-inline: 1rem; }
.account-history { scroll-margin-top: 10rem; }
.account-history .panel-h, .account-history .panel-f { flex-wrap: wrap; }
</style>
