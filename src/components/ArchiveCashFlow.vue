<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { FlowDirection, FlowMonth, FlowTotal, FlowTransfer } from '@/libs/archive';
import { selectedArchive } from '@/composables/useArchive';
import { clock, int, shortHash } from '@/libs/format';
import { useArchivePages } from '@/composables/useArchivePages';
import ArchiveCoverage from './ArchiveCoverage.vue';
import ArchivePageStatus from './ArchivePageStatus.vue';

const props = defineProps<{ chain: string; address: string }>();
const direction = ref<FlowDirection>('in');
const selection = ref<FlowMonth>();
const partner = ref('');
const height = ref<number>();
const api = computed(() => selectedArchive(props.chain));

// A height, month or counterparty selected in one archive may not exist in the other.
watch(api, () => {
  height.value = undefined;
  reset(direction.value);
});

const totalsRequest = computed(() => {
  const client = api.value;
  const month = selection.value;
  const flow = direction.value;
  const address = props.address;
  if (!client || partner.value) return;
  return async (after: string, signal: AbortSignal) => {
    if (!height.value) {
      const ranges = await client.coverage(signal);
      signal.throwIfAborted();
      height.value = ranges.at(-1)?.end_height;
    }
    if (!height.value) return { rows: [], next: '' };
    return client.flowTotals(address, flow, height.value, month, after, signal);
  };
});
const totals = useArchivePages<FlowTotal>(totalsRequest);
const transfersRequest = computed(() => {
  const client = api.value;
  const month = selection.value;
  const counterparty = partner.value;
  const max = height.value;
  const flow = direction.value;
  const address = props.address;
  if (client && month && counterparty && max) {
    return (before: string, signal: AbortSignal) => client.transfers(address, flow, max, month, counterparty, before, signal);
  }
});
const transfers = useArchivePages<FlowTransfer>(transfersRequest);
const current = computed(() => partner.value ? transfers : totals);
const maxima = computed(() => {
  const values = new Map<string, bigint>();
  for (const row of totals.rows.value) {
    const value = BigInt(row.amount);
    if (value > (values.get(row.denom) ?? BigInt(0))) values.set(row.denom, value);
  }
  return values;
});
const formatUnits = (amount: string) => BigInt(amount).toLocaleString('en-US');
function share(row: FlowTotal) {
  const max = maxima.value.get(row.denom);
  return max ? Number(BigInt(row.amount) * BigInt(1000) / max) / 10 : 0;
}
function reset(flow: FlowDirection) {
  direction.value = flow;
  selection.value = undefined;
  partner.value = '';
}
function inspect(row: FlowTotal) {
  if (selection.value) partner.value = row.group;
  else selection.value = { month: row.group, denom: row.denom };
}
</script>

<template>
  <section class="panel">
    <div class="panel-h">
      <h2>Native cash flow</h2>
      <div class="seg" role="group" aria-label="Transfer direction">
        <button type="button" :aria-pressed="direction === 'in'" @click="reset('in')">Inflows</button>
        <button type="button" :aria-pressed="direction === 'out'" @click="reset('out')">Outflows</button>
      </div>
    </div>
    <div class="panel-b">
      <ArchiveCoverage :chain="chain" />
      <p class="muted">Successful native transfers in base units. Self-transfers are excluded.<template v-if="height"> Report through block {{ int(height) }}.</template></p>
    </div>
    <div v-if="selection" class="panel-f">
      <button class="btn btn-sm" type="button" @click="reset(direction)">All months</button>
      <button v-if="partner" class="btn btn-sm" type="button" @click="partner = ''">All counterparties</button>
      <span>{{ selection.month }} UTC · {{ selection.denom }}</span>
      <span v-if="partner" class="mono">{{ partner }}</span>
    </div>
    <div v-if="!partner && totals.rows.value.length" class="tscroll">
      <table class="tbl">
        <thead><tr><th>{{ selection ? 'Counterparty' : 'Month (UTC)' }}</th><th>Denomination</th><th>Amount</th><th>Transfers</th></tr></thead>
        <tbody>
          <tr v-for="row in totals.rows.value" :key="row.group + ':' + row.denom">
            <td><button class="id flow-link" type="button" @click="inspect(row)">{{ row.group }}</button></td>
            <td class="mono">{{ row.denom }}</td>
            <td class="num">{{ formatUnits(row.amount) }}
              <span class="flow-bar" aria-hidden="true" :style="{ width: share(row) + '%' }"></span>
            </td>
            <td class="num">{{ int(row.transfer_count) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="partner && transfers.rows.value.length" class="tscroll">
      <table class="tbl">
        <thead><tr><th>Time</th><th>Transaction</th><th>Amount ({{ selection?.denom }})</th></tr></thead>
        <tbody>
          <tr v-for="row in transfers.rows.value" :key="row.hash + ':' + row.transfer_index">
            <td>{{ clock(row.block_time) }}</td>
            <td><RouterLink class="id" :to="`/${chain}/tx/${row.hash}`">{{ shortHash(row.hash) }}</RouterLink></td>
            <td class="num">{{ formatUnits(row.amount) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <ArchivePageStatus :state="current.state.value" :more="current.next.value" :empty="!current.rows.value.length"
      empty-text="No matching transfers in the archived blocks." @more="current.more()" @retry="current.retry()" />
  </section>
</template>

<style scoped>
.flow-link { text-decoration: underline; text-underline-offset: .15em; }
.flow-bar { display: block; height: .2rem; margin-top: .25rem; background: currentColor; opacity: .45; }
</style>
