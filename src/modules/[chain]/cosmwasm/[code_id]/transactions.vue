<script lang="ts" setup>
import ArchiveAdoption from '@/components/ArchiveAdoption.vue';
import { archiveFor, archiveAddress } from '@/libs/archive';
import { computed, ref, watch } from 'vue';
import { Icon } from '@/plugins/icons';
import { useRoute } from 'vue-router';
import { useBlockchain, useFormatter } from '@/stores';
import { useCopy } from '@/composables/useCopy';
import { rowOfResponse, type TxRow } from '@/libs/tx';
import { ago, int, short } from '@/libs/format';
import { PageRequest, type Coin, type Pagination } from '@/types';
import { useWasmStore } from '../WasmStore';
import type { ContractInfo, PaginabledContractStates } from '../types';
import PageHead from '@/components/PageHead.vue';
import Empty from '@/components/Empty.vue';
import PaginationBar from '@/components/PaginationBar.vue';
import TxTable from '@/components/TxTable.vue';
import JsonTree from '@/components/JsonTree.vue';
import { edition } from '@/libs/edition';

const props = defineProps(['chain']);

const route = useRoute();
const chainStore = useBlockchain();
const format = useFormatter();
const wasmStore = useWasmStore();
const copy = useCopy();

const contract = computed(() => String(route.query.contract || ''));
const info = ref<ContractInfo | null>(null);
const balances = ref<{ balances: Coin[]; pagination?: Pagination } | null>(null);
const txRows = ref<TxRow[]>([]);
const txPage = ref<Pagination | undefined>();
const models = ref<{ key: string; value: string }[]>([]);
// The state is asked for a page at a time, each with the key the page before returned: the API counts none of it
// and takes no offset to it. So which page is on show is kept here, with the keys of those reached before and
// the key to the one after.
const statePage = ref(0);
const stateKeys = ref<string[]>(['']);
const stateNext = ref('');
const reading = ref(true);

// The query sent to the contract, and what came back.
const queries = ref<string[]>([]);
const query = ref('');
const result = ref<unknown>(null);
const querying = ref(false);

const txRequest = new PageRequest();
const stateRequest = new PageRequest();
stateRequest.count_total = false;

// The lane and the contract a read was asked for. Another lane, or another contract, opened while it was out
// leaves what answered unread.
const opened = () => `${props.chain}/${contract.value}`;

async function loadInfo() {
  const key = opened();
  reading.value = true;
  info.value = null;
  balances.value = null;
  try {
    const [detail, funds] = await Promise.allSettled([
      wasmStore.wasmClient.getWasmContracts(contract.value),
      chainStore.rpc.getBankBalances(contract.value),
    ]);
    if (key !== opened()) return;
    info.value = detail.status === 'fulfilled' ? detail.value.contract_info : null;
    balances.value = funds.status === 'fulfilled' ? (funds.value as { balances: Coin[]; pagination?: Pagination }) : null;
  } finally {
    if (key === opened()) reading.value = false;
  }
  wasmStore.wasmClient
    .getWasmContractQueries(contract.value)
    .then((res) => {
      if (key !== opened()) return;
      queries.value = res || [];
      if (queries.value.length) selectQuery(queries.value[0]);
    })
    .catch(() => {
      // Without a list the query is typed by hand.
    });
}

function loadTxs(p: number) {
  const key = opened();
  txRequest.setPage(p);
  const address = contract.value;
  chainStore.rpc
    .getTxs("?order_by=2&events=execute._contract_address='{address}'", { address }, txRequest)
    .then((res) => {
      if (key !== opened()) return;
      txRows.value = (res.tx_responses || []).map(rowOfResponse);
      txPage.value = res.pagination;
    })
    .catch(() => {
      if (key !== opened()) return;
      txRows.value = [];
      txPage.value = undefined;
    });
}

// Forward is a page whose key was kept when it was first reached; back is one already loaded.
function loadState(to: number) {
  if (!contract.value || to < 0) return;
  if (to > statePage.value && !stateNext.value) return;
  if (stateKeys.value.length <= to) stateKeys.value = [...stateKeys.value.slice(0, statePage.value + 1), stateNext.value];
  const key = opened();
  stateRequest.key = stateKeys.value[to];
  statePage.value = to;
  stateNext.value = '';
  wasmStore.wasmClient
    .getWasmContractStates(contract.value, stateRequest)
    .then((x: PaginabledContractStates) => {
      if (key !== opened()) return;
      models.value = x.models || [];
      stateNext.value = x.pagination?.next_key || '';
    })
    .catch(() => {
      if (key !== opened()) return;
      models.value = [];
    });
}

function selectQuery(method: string) {
  query.value = `{"${method}":{}}`;
  result.value = null;
}

// A query the lane's node could not run comes back as an error rather than an answer.
const resultError = computed(() => {
  const reply = result.value as { code?: number; message?: string } | null;
  return reply && typeof reply === 'object' && reply.code !== undefined && reply.message ? String(reply.message) : '';
});

async function queryContract() {
  if (!query.value.trim()) return;
  const key = opened();
  querying.value = true;
  result.value = null;
  try {
    const reply = await wasmStore.wasmClient.getWasmContractSmartQuery(contract.value, query.value);
    if (key === opened()) result.value = reply;
  } catch (error) {
    if (key === opened()) result.value = { error: String(error) };
  } finally {
    if (key === opened()) querying.value = false;
  }
}

// A key and a value as the contract state stores them: base64, shown as text where it is text.
const textOf = (value: string) => {
  try {
    const decoded = new TextDecoder().decode(Uint8Array.from(atob(value), (c) => c.charCodeAt(0)));
    // Bytes that are not text are left as they are stored.
    return /^[\x20-\x7E\s]*$/.test(decoded) ? decoded : value;
  } catch (error) {
    return value;
  }
};

// The browser keeps the contracts opened on a lane, for the code page to offer again.
function remember() {
  try {
    const history = JSON.parse(localStorage.getItem('contract_history') || '{}');
    const list: string[] = Array.isArray(history[props.chain]) ? history[props.chain] : [];
    if (!list.includes(contract.value)) list.push(contract.value);
    history[props.chain] = list.slice(-10);
    localStorage.setItem('contract_history', JSON.stringify(history));
  } catch (error) {
    // The list is a convenience; losing it costs nothing.
  }
}

watch(
  () => [props.chain, contract.value],
  () => {
    txRows.value = [];
    txPage.value = undefined;
    models.value = [];
    statePage.value = 0;
    stateKeys.value = [''];
    stateNext.value = '';
    result.value = null;
    queries.value = [];
    query.value = '';
    if (!contract.value) return;
    remember();
    void loadInfo();
    loadTxs(1);
    loadState(0);
  },
  { immediate: true },
);
</script>


<template>
  <div>
    <PageHead page="CosmWasm" :sub="contract ? `The contract at ${contract} on this ${edition.noun}.` : 'No contract was named.'">
      <template #actions>
        <RouterLink class="btn" :to="`/${chain}/cosmwasm`"><Icon icon="mdi:arrow-left" class="text-base" />All code</RouterLink>
        <RouterLink v-if="contract" class="btn" :to="`/${chain}/account/${contract}`">Account</RouterLink>
        <RouterLink v-if="contract" class="btn" :to="`/${chain}/account/${contract}#contract-usage`">Contract usage</RouterLink>
      </template>
    </PageHead>

    <Empty v-if="!contract" icon="mdi:file-document-outline" title="No contract named">
      Open a contract from the code it was instantiated from.
      <template #action><RouterLink class="btn btn-primary" :to="`/${chain}/cosmwasm`">All code</RouterLink></template>
    </Empty>

    <template v-else>
      <div class="cols cols-2">
        <section class="panel">
          <div class="panel-h">
            <h2>Contract</h2>
            <span class="meta">
              <span class="hash">
                <span class="mono">{{ contract }}</span>
                <button type="button" class="copy" title="Copy contract address" aria-label="Copy contract address" @click="copy(contract)"><Icon icon="mdi:content-copy" class="text-sm" /></button>
              </span>
            </span>
          </div>
          <Empty v-if="!reading && !info" icon="mdi:file-document-outline" title="Information not returned" />
          <dl v-else-if="info" class="kv panel-b">
            <dt>Code</dt>
            <dd><RouterLink class="id" :to="`/${chain}/cosmwasm/${info.code_id}`">{{ info.code_id }}</RouterLink></dd>
            <dt>Creator</dt>
            <dd><RouterLink class="id" :to="`/${chain}/account/${info.creator}`">{{ short(info.creator) }}</RouterLink></dd>
            <dt>Admin</dt>
            <dd><span v-if="info.admin" class="mono">{{ info.admin }}</span><span v-else class="dim">None</span></dd>
            <dt>Label</dt>
            <dd>{{ info.label || '—' }}</dd>
            <dt>Instantiated at</dt>
            <dd>block <RouterLink class="id" :to="`/${chain}/block/${info.created?.block_height}`">{{ int(info.created?.block_height) }}</RouterLink></dd>
            <dt>IBC port</dt>
            <dd><span v-if="info.ibc_port_id" class="mono wrap">{{ info.ibc_port_id }}</span><span v-else class="dim">None</span></dd>
          </dl>
        </section>

        <section class="panel">
          <div class="panel-h"><h2>Balances</h2><span class="meta">held by the contract</span></div>
          <Empty v-if="!reading && !balances?.balances?.length" icon="mdi:bank-outline" title="Nothing escrowed" />
          <ul v-else-if="balances?.balances?.length" class="list">
            <li v-for="balance in balances.balances" :key="balance.denom" class="li">
              <span class="li-main">
                <span class="li-title">{{ format.formatToken(balance) }}</span>
                <span v-if="balance.denom.startsWith('ibc/')" class="li-sub mono">{{ balance.denom }}</span>
              </span>
              <span class="li-side num dim">{{ balance.amount }}</span>
            </li>
          </ul>
        </section>
      </div>

      <div class="cols">
        <section class="panel">
          <div class="panel-h"><h2>Transactions</h2><span class="meta">{{ txRows.length ? int(txPage?.total || txRows.length) : 0 }} executions</span></div>
          <Empty v-if="!txRows.length" icon="mdi:swap-horizontal" title="No execution returned">
            This {{ edition.noun }}’s API has returned no transaction that executed this contract.
          </Empty>
          <div v-else class="tscroll"><TxTable :rows="txRows" :chain="chain" /></div>
          <PaginationBar v-if="txPage?.total && Number(txPage.total) > txRequest.limit" :total="txPage.total" :limit="txRequest.limit" :callback="loadTxs" />
        </section>
      </div>

      <div class="cols cols-2">
        <section class="panel">
          <div class="panel-h"><h2>Query</h2></div>
          <form class="panel-b field" @submit.prevent="queryContract">
            <div v-if="queries.length" class="legend">
              <button v-for="method in queries" :key="method" type="button" class="chip" @click="selectQuery(method)">{{ method }}</button>
            </div>
            <textarea v-model="query" class="textarea mono" rows="4" placeholder='{ "contract_info": {} }' aria-label="Query" />
            <div class="actions">
              <button type="submit" class="btn btn-primary" :disabled="querying || !query.trim()">
                {{ querying ? 'Asking the contract…' : 'Query' }}
              </button>
              <span class="hint">A query reads the contract’s state. It changes nothing and asks for no signature.</span>
            </div>
          </form>
          <div v-if="result !== null" class="panel-b panel-b--top">
            <div v-if="resultError" class="banner" role="status">
              <span class="led led--warn"></span>
              <div class="banner-body">
                <strong>The {{ edition.noun }}’s node could not answer the query.</strong>
                <p>It changes nothing on the {{ edition.noun }}. The node’s own words are below.</p>
              </div>
            </div>
            <JsonTree :data="result" :deep="2" />
          </div>
        </section>

        <section class="panel">
          <div class="panel-h">
            <h2>State</h2>
            <span class="meta">{{ models.length ? `${int(models.length)} on this page` : '' }}</span>
          </div>
          <Empty v-if="!models.length" icon="mdi:database-outline" title="No state returned" />
          <div v-else class="tscroll">
            <table class="tbl">
              <thead>
                <tr>
                  <th scope="col">Key</th>
                  <th scope="col">Value</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="model in models" :key="model.key">
                  <td class="mono">{{ textOf(model.key) }}</td>
                  <td class="mono wrap">{{ textOf(model.value) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <!-- The API counts none of the state, so the pages are turned one at a time. -->
          <div v-if="models.length && (statePage > 0 || stateNext)" class="panel-f">
            <span>Page {{ int(statePage + 1) }}<template v-if="!stateNext"> · the last</template></span>
            <span class="inline-flex gap-1">
              <button type="button" class="btn btn-sm" :disabled="statePage === 0" @click="loadState(statePage - 1)">
                <Icon icon="mdi:chevron-left" class="text-base" />Previous
              </button>
              <button type="button" class="btn btn-sm" :disabled="!stateNext" @click="loadState(statePage + 1)">
                Next<Icon icon="mdi:chevron-right" class="text-base" />
              </button>
            </span>
          </div>
        </section>
      </div>
      <div v-if="archiveFor(edition.edition, chain) && archiveAddress(contract)" class="cols">
        <ArchiveAdoption :key="chain + contract" :chain="chain" :contract="contract" />
      </div>
    </template>
  </div>
</template>
