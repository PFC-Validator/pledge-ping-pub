<script setup lang="ts">
import { computed, ref } from 'vue';
import { archiveAddress, archiveFor } from '@/libs/archive';
import { edition } from '@/libs/edition';
import { clock, int, shortHash } from '@/libs/format';
import { useArchivePages } from '@/composables/useArchivePages';
import ArchiveCoverage from './ArchiveCoverage.vue';
import ArchivePageStatus from './ArchivePageStatus.vue';

const props = defineProps<{ chain: string; contract: string }>();
const request = computed(() => {
  const api = archiveFor(edition.edition, props.chain);
  const address = props.contract;
  if (api) return async (_: string, signal: AbortSignal) => {
    const data = await api.adoption(address, signal);
    return { rows: data.cohorts, next: '' };
  };
});
const { rows, state, retry } = useArchivePages(request);
const total = computed(() => rows.value.reduce((sum, month) => sum + month.senders, 0));
const largest = computed(() => rows.value.reduce((max, month) => Math.max(max, month.senders), 1));
const input = ref('');
const sender = ref('');
const callsRequest = computed(() => {
  const api = archiveFor(edition.edition, props.chain);
  const contract = props.contract;
  const caller = sender.value;
  if (api && archiveAddress(caller)) return (before: string, signal: AbortSignal) => api.senderCalls(contract, caller, before, signal);
});
const calls = useArchivePages(callsRequest);
const oldest = computed(() => calls.rows.value.at(-1));
</script>

<template>
  <section class="panel">
    <div class="panel-h"><h2>Contract adoption</h2><span v-if="state === 'ready'" class="meta">{{ int(total) }} distinct senders</span></div>
    <div class="panel-b">
      <ArchiveCoverage :chain="chain" />
      <p class="muted">Each address is counted in the UTC month of its first successful direct call in the archived blocks.</p>
    </div>
    <div v-if="rows.length" class="tscroll">
      <table class="tbl">
        <thead><tr><th>First observed month</th><th>New senders</th></tr></thead>
        <tbody><tr v-for="row in rows" :key="row.month"><td>{{ row.month }}</td>
          <td class="num"><meter aria-hidden="true" min="0" :max="largest" :value="row.senders"></meter> {{ int(row.senders) }}</td>
        </tr></tbody>
      </table>
    </div>
    <ArchivePageStatus :state="state" more="" :empty="!rows.length" empty-text="No successful direct calls in the archived blocks." @retry="retry" />
    <div class="panel-b">
      <form class="actions" @submit.prevent="archiveAddress(input.trim()) && (sender = input.trim())">
        <input v-model="input" class="input input-bordered" aria-label="Contract sender address" placeholder="Sender address" />
        <button class="btn btn-sm" :disabled="!archiveAddress(input.trim())">Find sender’s first call</button>
      </form>
      <p v-if="sender && oldest" class="panel-f">
        <span>{{ calls.next.value ? 'Oldest call loaded' : 'First observed call' }} · {{ clock(oldest.time) }}</span>
        <RouterLink class="id" :to="`/${chain}/tx/${oldest.hash}`">{{ shortHash(oldest.hash) }}</RouterLink>
      </p>
      <ArchivePageStatus v-if="sender" :state="calls.state.value" :more="calls.next.value" :empty="!oldest"
        empty-text="No matching direct call in the loaded records." @more="calls.more" @retry="calls.retry" />
    </div>
  </section>
</template>
