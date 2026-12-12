<script setup lang="ts">
import { ref, watch } from 'vue';
import { archiveFor, type HistoryPage } from '@/libs/archive';
import { edition } from '@/libs/edition';
import { clock, int, shortHash } from '@/libs/format';
import Empty from './Empty.vue';

const props = defineProps<{ address: string; chain: string }>();
const emit = defineEmits<{ (event: 'unavailable'): void }>();
// AccountTransactions is keyed by chain and address. Retain only cursors for older pages.
const cursors = ref(['']);
const page = ref<HistoryPage>();
const retry = ref(0);
const state = ref<'loading' | 'ready' | 'failed'>('loading');
watch([() => cursors.value.at(-1)!, retry], async ([before], _, cleanup) => {
  const controller = new AbortController();
  cleanup(() => controller.abort());
  state.value = 'loading';
  try {
    const api = archiveFor(edition.edition, props.chain);
    if (!api) throw new Error('Unknown archive');
    const result = await api.history(props.address, before, controller.signal);
    if (controller.signal.aborted) return;
    page.value = result;
    state.value = 'ready';
  } catch {
    if (controller.signal.aborted) return;
    state.value = 'failed';
    if (!before && !retry.value) emit('unavailable');
  }
}, { immediate: true });
</script>

<template>
  <div>
    <p v-if="state === 'loading'" class="panel-b muted" role="status">Reading archived transactions…</p>
    <Empty v-else-if="state === 'failed'" title="Archive unavailable">
      Try Sent or Received for the live node’s index.
      <template #action><button type="button" class="btn" @click="retry++">Try again</button></template>
    </Empty>
    <Empty v-else-if="!page?.transactions.length" title="No activity in these archived blocks">
      Check Sent and Received for activity outside the archive.
    </Empty>
    <div v-else class="tscroll">
      <table class="tbl">
        <thead><tr>
          <th scope="col">Height</th><th scope="col">Hash</th><th scope="col">Account role</th>
          <th scope="col">Result</th><th scope="col">Time</th>
        </tr></thead>
        <tbody>
          <tr v-for="tx in page.transactions" :key="tx.height + ':' + tx.tx_index">
            <td><RouterLink class="id" :to="`/${chain}/block/${tx.height}`">{{ int(tx.height) }}</RouterLink></td>
            <td><RouterLink class="id" :to="`/${chain}/tx/${tx.hash}`">{{ shortHash(tx.hash) }}</RouterLink></td>
            <td>{{ tx.roles.join(', ').replaceAll('_', ' ') }}</td>
            <td><span class="status" :class="tx.result_code === 0 ? 't-live' : 'status--danger'">{{ tx.result_code === 0 ? 'Success' : 'Failed' }}</span></td>
            <td class="muted">{{ clock(tx.block_time) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="panel-f">
      <span>Newest first · Only activity in archived blocks is shown. See Sent and Received for live activity.</span>
      <div v-if="cursors.length > 1 || page?.next" class="actions">
        <button type="button" class="btn btn-sm" :disabled="cursors.length === 1 || state === 'loading'" @click="cursors.pop()">Newer</button>
        <button type="button" class="btn btn-sm" :disabled="!page?.next || state !== 'ready'" @click="page?.next && cursors.push(page.next)">Older</button>
      </div>
    </div>
  </div>
</template>
