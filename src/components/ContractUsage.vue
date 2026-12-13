<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue';
import { useRoute } from 'vue-router';
import { useBlockchain } from '@/stores';
import { int, short, shortHash } from '@/libs/format';
import { contractLabel } from '@/libs/contracts';
import { contractCalls } from '@/libs/wasm';
import { actionOf } from '@/libs/tx';
import { readTx } from '@/libs/transaction';
import { readEvents } from '@/libs/rpc';
import type { NodeTx } from '@/libs/node';
import { useWasmStore } from '@/modules/[chain]/cosmwasm/WasmStore';
import type { HistoryEntry } from '@/modules/[chain]/cosmwasm/types';
import JsonTree from './JsonTree.vue';

const props = defineProps<{ address: string; chain: string }>();
const route = useRoute();
const node = useBlockchain().node;
const client = useWasmStore().wasmClient;
const panel = ref<HTMLElement>();
const history = ref<HistoryEntry[]>([]);
const selected = ref('');
const names = ref<Record<string, string>>({});
const loading = ref(false);
const per = 10;
// These indexes overlap. Keep a cursor per event type and decode each transaction once.
const sources = ['execute', 'instantiate', 'migrate', 'wasm'].map((type) => ({ type, page: 1, more: true }));
const failed = ref<string[]>([]);
const more = ref(false);
type Row = ReturnType<typeof contractCalls>[number] & { hash: string; height: string };
const rows = shallowRef<Row[]>([]);
const seen = new Set<string>();
const count = computed(() => new Set(rows.value.map((row) => row.hash)).size);

function calls(item: NodeTx): Row[] {
  if (seen.has(item.hash)) return [];
  seen.add(item.hash);
  const tx = readTx(item, '')?.response.tx as { body?: { messages?: Record<string, unknown>[] } } | undefined;
  const groups = contractCalls(props.address, readEvents(item.tx_result?.events), tx?.body?.messages || []);
  return groups.map((group) => {
    const target = group.message?.contract;
    if (target && !group.direct && !(target in names.value)) {
      names.value[target] = '';
      contractLabel(client.endpoint, target).then((name) => { names.value[target] = name; });
    }
    return { ...group, height: item.height, hash: item.hash };
  });
}

async function load(retry = false) {
  if (loading.value) return;
  loading.value = true;
  const pending = sources.filter((source) => source.more && failed.value.includes(source.type) === retry);
  try {
    const results = await Promise.all(pending.map(async (source) => {
      const result = await node.indexed(`${source.type}._contract_address='${props.address}'`, source.page, per);
      if (!result) {
        if (!failed.value.includes(source.type)) failed.value.push(source.type);
        return [];
      }
      failed.value = failed.value.filter((type) => type !== source.type);
      source.more = result.items.length > 0 && source.page * per < result.total;
      source.page++;
      return result.items.flatMap(calls);
    }));
    rows.value = [...rows.value, ...results.flat()].sort((a, b) => Number(b.height) - Number(a.height));
    more.value = sources.some((source) => source.more && !failed.value.includes(source.type));
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  if (route.hash === '#contract-usage') panel.value?.scrollIntoView();
  client.getWasmContractHistory(props.address).then((result) => {
    history.value = result.entries || [];
  }).catch(() => { /* Usage is independent of the code history endpoint. */ });
  load();
});
</script>

<template>
  <div id="contract-usage" ref="panel" class="cols usage">
    <section class="panel">
      <div class="panel-h">
        <h2>Contract usage</h2>
        <span v-if="count" class="meta">{{ int(count) }} indexed {{ count === 1 ? 'transaction' : 'transactions' }} shown</span>
      </div>
      <div v-if="history.length" class="panel-b code-path">
        <span class="dim">Code history</span>
        <template v-for="(entry, i) in history" :key="i">
          <span v-if="i" class="dim">→</span>
          <RouterLink class="id" :to="`/${chain}/cosmwasm/${entry.code_id}`" :title="`Block ${int(entry.updated.block_height)}`">#{{ entry.code_id }}</RouterLink>
        </template>
        <button class="btn btn-sm" type="button" :aria-expanded="selected === 'history'" @click="selected = selected === 'history' ? '' : 'history'">
          {{ selected === 'history' ? 'Hide' : 'Show' }} deployment messages
        </button>
      </div>
      <div v-if="selected === 'history'" class="panel-b">
        <div v-for="(entry, i) in history" :key="i" class="payload">
          {{ entry.operation.endsWith('_INIT') ? 'Instantiated' : 'Migrated' }} at
          <RouterLink class="id" :to="`/${chain}/block/${entry.updated.block_height}`">{{ int(entry.updated.block_height) }}</RouterLink>
          · Code #{{ entry.code_id }}
          <JsonTree :data="entry.msg" :deep="1" />
        </div>
      </div>
      <div v-if="failed.length" class="panel-b" role="status">
        Index unavailable for {{ failed.join(', ') }}.
        <button type="button" class="btn btn-sm" :disabled="loading" @click="load(true)">Retry</button>
      </div>
      <div v-if="!rows.length && !failed.length" class="panel-b dim">{{ loading ? 'Reading contract events…' : 'No matching events in this node’s index.' }}</div>
      <div v-if="rows.length" class="tscroll">
        <table class="tbl">
          <thead>
            <tr><th>Block / Tx</th><th>Message sender</th><th>First contract</th><th>Action here</th><th class="r">Details</th></tr>
          </thead>
          <tbody>
            <template v-for="row in rows" :key="row.hash + row.index">
              <tr class="call">
                <td data-label="Block / Tx">
                  <RouterLink class="id" :to="`/${chain}/block/${row.height}`">{{ int(row.height) }}</RouterLink>
                  <RouterLink class="id minor" :title="row.hash" :to="`/${chain}/tx/${row.hash}`">{{ shortHash(row.hash) }}</RouterLink>
                </td>
                <td data-label="Sender">
                  <RouterLink v-if="row.message?.sender" class="id" :title="row.message.sender"
                    :to="`/${chain}/account/${row.message.sender}`">{{ short(row.message.sender) }}</RouterLink>
                  <span v-else class="dim">—</span>
                </td>
                <td data-label="First contract">
                  <span v-if="row.direct">Direct call</span>
                  <template v-else-if="row.message?.contract">
                    <RouterLink class="id" :title="row.message.contract" :to="`/${chain}/account/${row.message.contract}`">{{ short(row.message.contract) }}</RouterLink>
                    <span class="minor dim">{{ names[row.message.contract] }}</span>
                  </template>
                  <span v-else>{{ row.message?.['@type']?.split('.').pop()?.replace(/^Msg/, '') || '—' }}</span>
                </td>
                <td data-label="Action here">
                  <span class="mono">{{ row.actions.join(' · ') }}</span>
                  <RouterLink v-for="id in row.codes" :key="id" class="id minor" :to="`/${chain}/cosmwasm/${id}`">{{ row.migrated ? 'Migrated to' : 'Code' }} #{{ id }}</RouterLink>
                </td>
                <td class="r inspect">
                  <button type="button" class="btn btn-sm" :aria-expanded="selected === row.hash + row.index"
                    @click="selected = selected === row.hash + row.index ? '' : row.hash + row.index">
                    {{ selected === row.hash + row.index ? 'Hide' : 'Inspect' }}
                  </button>
                </td>
              </tr>
              <tr v-if="selected === row.hash + row.index">
                <td colspan="5">
                  <div class="payload">
                    <template v-if="row.message">
                      <strong>Top-level message {{ row.index + 1 }}<template v-if="actionOf(row.message)"> · {{ actionOf(row.message) }}</template></strong>
                      <JsonTree :data="row.message" :deep="3" />
                    </template>
                    <template v-if="row.mentions.length">
                      <strong>Other events mentioning this address</strong>
                      <JsonTree :data="row.mentions" :deep="3" />
                    </template>
                    <strong>Events at this contract</strong>
                    <JsonTree :data="row.events" :deep="2" />
                  </div>
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
      <div class="panel-f">
        <span>Includes calls routed through other contracts. Coverage depends on the node’s event index.</span>
        <button v-if="more" class="btn btn-sm" type="button" :disabled="loading" @click="load()">{{ loading ? 'Reading…' : 'Show more' }}</button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.usage { scroll-margin-top: 154px; }
.code-path { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.code-path button { margin-left: auto; }
.minor { display: block; font-size: 12px; margin-top: 3px; }
span.minor { max-width: 26ch; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
.payload { white-space: normal; max-width: min(960px, 85vw); overflow: auto; }
.payload + .payload { margin-top: 16px; }
@media (max-width: 760px) {
  .code-path button { margin-left: 0; }
  .tbl, tbody, tr, td { display: block; }
  thead { position: absolute; clip-path: inset(50%); }
  .call { position: relative; padding: 10px 14px; border-top: 1px solid var(--hairline); }
  .call td { border: none; padding: 3px 0; min-width: 0; overflow-wrap: anywhere; }
  .call td[data-label] { display: grid; grid-template-columns: 7.5em minmax(0, 1fr); }
  td[data-label]::before { content: attr(data-label); color: hsl(var(--text-2)); }
  .minor { grid-column: 2; margin: 0; }
  .inspect { position: absolute; top: 10px; right: 12px; }
  .payload { max-width: calc(100vw - 58px); }
}
</style>
