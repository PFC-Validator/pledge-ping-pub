<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { Icon } from '@/plugins/icons';
import { useCopy } from '@/composables/useCopy';
import { int } from '@/libs/format';
import WasmCodeDetails from '@/components/WasmCodeDetails.vue';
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
const keys = ref(['']);
const page = ref(0);
const nextKey = computed(() => response.value?.pagination?.next_key);
const loadingInfo = ref(false);
// The contract whose information is open.
const selected = ref('');
const info = ref<ContractInfo | null>(null);

// The path names a code by its number, or a creator by address.
const byCode = computed(() => /^\d+$/.test(String(props.code_id)));
const contracts = computed(() => response.value?.contracts || response.value?.contract_addresses || []);

let run = 0;
async function pageload(p: number) {
  const mine = ++run;
  if (p > page.value && nextKey.value) keys.value[p] = nextKey.value;
  reading.value = true;
  selected.value = '';
  info.value = null;
  const key = `${props.chain}/${props.code_id}`;
  try {
    const res = byCode.value
      ? await wasmStore.wasmClient.getWasmCodeContracts(props.code_id, keys.value[p])
      : await wasmStore.wasmClient.getWasmContractsByCreator(props.code_id, keys.value[p]);
    if (mine !== run || key !== `${props.chain}/${props.code_id}`) return;
    response.value = res;
    page.value = p;
  } catch (error) {
    if (mine === run) response.value = null;
  } finally {
    if (mine === run) reading.value = false;
  }
}
watch(
  [() => props.chain, () => props.code_id, () => wasmStore.wasmClient],
  () => {
    // Nothing of the lane opened before is left under this one while its contracts are being read.
    response.value = null;
    run++;
    keys.value = [''];
    page.value = 0;
    selected.value = '';
    reading.value = true;
    if (wasmStore.wasmClient.endpoint) pageload(0);
  },
  { immediate: true },
);

async function showInfo(address: string) {
  if (selected.value === address) {
    selected.value = '';
    return;
  }
  loadingInfo.value = true;
  selected.value = address;
  info.value = null;
  const mine = ++run;
  try {
    const res = await wasmStore.wasmClient.getWasmContracts(address);
    if (mine === run) info.value = res.contract_info;
  } catch (error) {
    // Keep the list available when the individual lookup fails.
  } finally {
    if (mine === run) loadingInfo.value = false;
  }
}
</script>

<route>
{ alias: '/:chain/cosmwasm/:code_id' }
</route>

<template>
  <div>
    <PageHead :page="byCode ? `CosmWasm · Code #${code_id}` : 'CosmWasm'" :sub="byCode ? undefined : `Contracts created by ${code_id}.`">
      <template #actions>
        <RouterLink class="btn" :to="`/${chain}/cosmwasm`"><Icon icon="mdi:arrow-left" class="text-base" />All code</RouterLink>
      </template>
    </PageHead>

    <WasmCodeDetails v-if="byCode && wasmStore.wasmClient.endpoint"
      :key="chain + '/' + code_id + '/' + wasmStore.wasmClient.endpoint" :chain="chain" :id="code_id" />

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
        <div v-if="loadingInfo" class="panel-b dim">Reading contract…</div>
        <Empty v-else-if="!info" icon="mdi:file-document-outline" title="Information not returned" />
        <dl v-else class="kv panel-b">
          <dt>Code</dt>
          <dd><RouterLink class="id" :to="`/${chain}/cosmwasm/${info.code_id}`">#{{ info.code_id }}</RouterLink></dd>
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
          <h2>{{ byCode ? 'Contracts using this code' : 'Contracts' }}</h2>
          <span v-if="contracts.length" class="meta">{{ contracts.length }} {{ page || nextKey ? 'on this page' : 'on this ' + edition.noun }}</span>
        </div>
        <div v-if="reading" class="panel-b dim">Reading contracts…</div>
        <div v-else-if="!response" class="panel-b">Contracts unavailable. <button class="btn btn-sm" @click="pageload(page)">Retry</button></div>
        <Empty v-else-if="!contracts.length" icon="mdi:file-document-multiple-outline" title="No contracts found" />
        <div v-else-if="contracts.length" class="tscroll">
          <table class="tbl contracts">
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
                  <button type="button" class="btn btn-sm" :aria-expanded="selected === address" @click="showInfo(address)">{{ selected === address ? 'Close' : 'Info' }}</button>
                  <RouterLink class="btn btn-sm" :to="`/${chain}/account/${address}#contract-usage`">Usage</RouterLink>
                  <RouterLink class="btn btn-sm" :to="`/${chain}/cosmwasm/${byCode ? code_id : 0}/transactions?contract=${address}`">Query</RouterLink>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="page || nextKey" class="panel-f">
          <span>Page {{ page + 1 }}</span>
          <span>
            <button type="button" class="btn btn-sm" :disabled="reading || !page" @click="pageload(page - 1)">Previous</button>
            <button type="button" class="btn btn-sm" :disabled="reading || !nextKey" @click="pageload(page + 1)">Next</button>
          </span>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.contracts .btn + .btn { margin-left: 6px; }
.contracts .r { white-space: nowrap; }
@media (max-width: 800px) {
  .contracts, tbody, tr, td { display: block; }
  .contracts thead { position: absolute; clip-path: inset(50%); }
  .contracts td:first-child { border: 0; }
  .contracts .id, .kv .id { white-space: normal; overflow-wrap: anywhere; }
  .contracts .r { text-align: left; }
}
</style>
