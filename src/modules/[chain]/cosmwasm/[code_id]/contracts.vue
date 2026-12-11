<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { Icon } from '@/plugins/icons';
import { useCopy } from '@/composables/useCopy';
import { int } from '@/libs/format';
import { PageRequest } from '@/types';
import { useWasmStore } from '../WasmStore';
import type { ContractInfo, PaginabledContracts } from '../types';
import PageHead from '@/components/PageHead.vue';
import Empty from '@/components/Empty.vue';
import { edition } from '@/libs/edition';

const props = defineProps(['code_id', 'chain']);

const wasmStore = useWasmStore();
const copy = useCopy();
const response = ref<PaginabledContracts | null>(null);
const reading = ref(true);
const pageRequest = new PageRequest();
// The contract whose information is open.
const selected = ref('');
const info = ref<ContractInfo | null>(null);

// The path names a code by its number, or an account as the uploader of the code its contracts run.
const byCode = computed(() => /^\d+$/.test(String(props.code_id)));
const contracts = computed(() => response.value?.contracts || response.value?.contract_addresses || []);

let run = 0;
async function pageload(p: number) {
  const mine = ++run;
  pageRequest.setPage(p);
  reading.value = true;
  selected.value = '';
  info.value = null;
  const key = `${props.chain}/${props.code_id}`;
  try {
    const res = byCode.value
      ? await wasmStore.wasmClient.getWasmCodeContracts(props.code_id, pageRequest)
      : await wasmStore.wasmClient.getWasmContractsByCreator(props.code_id, pageRequest);
    if (mine !== run || key !== `${props.chain}/${props.code_id}`) return;
    response.value = res as PaginabledContracts;
  } catch (error) {
    if (mine === run) response.value = null;
  } finally {
    if (mine === run) reading.value = false;
  }
}
watch(
  () => [props.chain, props.code_id],
  () => {
    // Nothing of the lane opened before is left under this one while its contracts are being read.
    response.value = null;
    pageload(1);
  },
  { immediate: true },
);

async function showInfo(address: string) {
  selected.value = address;
  info.value = null;
  const mine = ++run;
  try {
    const res = await wasmStore.wasmClient.getWasmContracts(address);
    if (mine === run) info.value = res.contract_info;
  } catch (error) {
    // The panel then says the information was not returned.
  }
}
</script>

<template>
  <div>
    <PageHead page="CosmWasm" :sub="byCode ? `Contracts instantiated from code #${code_id} on this ${edition.noun}.` : `Contracts whose code ${code_id} uploaded on this ${edition.noun}.`">
      <template #actions>
        <RouterLink class="btn" :to="`/${chain}/cosmwasm`"><Icon icon="mdi:arrow-left" class="text-base" />All code</RouterLink>
      </template>
    </PageHead>

    <div v-if="selected" class="cols">
      <section class="panel">
        <div class="panel-h">
          <h2>Contract</h2>
          <span class="meta">
            <span class="hash">
              <span class="mono">{{ selected }}</span>
              <button type="button" class="copy" title="Copy contract address" aria-label="Copy contract address" @click="copy(selected)"><Icon icon="mdi:content-copy" class="text-sm" /></button>
            </span>
          </span>
        </div>
        <Empty v-if="!info" icon="mdi:file-document-outline" title="Information not returned" />
        <dl v-else class="kv panel-b">
          <dt>Code</dt>
          <dd class="mono">{{ int(info.code_id) }}</dd>
          <dt>Creator</dt>
          <dd><RouterLink class="id" :to="`/${chain}/account/${info.creator}`">{{ info.creator }}</RouterLink></dd>
          <dt>Admin</dt>
          <dd><span v-if="info.admin" class="mono">{{ info.admin }}</span><span v-else class="dim">None</span></dd>
          <dt>Label</dt>
          <dd>{{ info.label || '—' }}</dd>
          <dt>Instantiated at</dt>
          <dd>block <RouterLink class="id" :to="`/${chain}/block/${info.created?.block_height}`">{{ int(info.created?.block_height) }}</RouterLink></dd>
          <dt>IBC port</dt>
          <dd><span v-if="info.ibc_port_id" class="mono">{{ info.ibc_port_id }}</span><span v-else class="dim">None</span></dd>
        </dl>
      </section>
    </div>

    <div class="cols">
      <section class="panel">
        <div class="panel-h">
          <h2>Contracts</h2>
          <span class="meta">{{ contracts.length ? `${contracts.length} on this ${edition.noun}` : '' }}</span>
        </div>
        <Empty v-if="!reading && !contracts.length" icon="mdi:file-document-multiple-outline" title="No contract returned">
          <template v-if="byCode">No contract on this {{ edition.noun }} was instantiated from code #{{ code_id }}.</template>
          <template v-else>No contract on this {{ edition.noun }} runs code that {{ code_id }} uploaded.</template>
        </Empty>
        <div v-else-if="contracts.length" class="tscroll">
          <table class="tbl">
            <thead>
              <tr>
                <th scope="col">Contract</th>
                <th scope="col" class="r">Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="address in contracts" :key="address">
                <td>
                  <RouterLink class="id" :to="`/${chain}/account/${address}`">{{ address }}</RouterLink>
                </td>
                <td class="r">
                  <button type="button" class="btn btn-sm" @click="showInfo(address)">Info</button>
                  <RouterLink class="btn btn-sm" :to="`/${chain}/cosmwasm/0/transactions?contract=${address}`">Transactions</RouterLink>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  </div>
</template>
