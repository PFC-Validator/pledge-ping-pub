<script lang="ts" setup>
import { computed, onMounted, ref, watch } from 'vue';
import { Icon } from '@/plugins/icons';
import { useRouter } from 'vue-router';
import { int, short } from '@/libs/format';
import { useWasmStore } from './WasmStore';
import type { PaginabledCodeInfos } from './types';
import PageHead from '@/components/PageHead.vue';
import Empty from '@/components/Empty.vue';
import { edition } from '@/libs/edition';

const props = defineProps(['chain']);

const router = useRouter();
const wasmStore = useWasmStore();
const codes = ref<PaginabledCodeInfos | null>(null);
const reading = ref(true);
// The key each page of code is asked with, from the first onwards, and which page is on show. The API counts
// nothing, so a page is known to be the last only when it comes back without a key to the next.
const keys = ref<string[]>(['']);
const page = ref(0);
const nextKey = computed(() => codes.value?.pagination?.next_key || '');
// What the lanes carried from the fork is said as such. A chain that is no rehearsal keeps its own state, and is
// said so.
const sub = edition.rehearsal
  ? 'Code stored on the lane. Permissions and contract state are carried from the fork.'
  : 'Code stored on the chain, with the permission each was stored under.';

async function pageload(p: number) {
  reading.value = true;
  const chain = props.chain;
  try {
    const res = await wasmStore.wasmClient.getWasmCodeList(keys.value[p]);
    if (chain !== props.chain) return;
    codes.value = res;
    page.value = p;
  } catch (error) {
    if (chain === props.chain) codes.value = null;
  } finally {
    if (chain === props.chain) reading.value = false;
  }
}
onMounted(() => pageload(0));
watch(
  () => props.chain,
  () => {
    // Nothing of the lane opened before is left under this one while its code is being read.
    codes.value = null;
    page.value = 0;
    keys.value = [''];
    pageload(0);
  },
);
// Forward is a page whose key was kept when it was first reached; back is one already loaded.
function turn(to: number) {
  if (to < 0) return;
  if (to > page.value && !nextKey.value) return;
  if (keys.value.length <= to) keys.value = [...keys.value.slice(0, page.value + 1), nextKey.value];
  pageload(to);
}

const rows = computed(() => codes.value?.code_infos || []);
// Who may instantiate a contract from a piece of code.
const permission = (code: (typeof rows.value)[number]) => {
  const rule = code.instantiate_permission;
  if (!rule?.permission || rule.permission === 'Everybody') return 'Everybody';
  const who = [rule.address, ...(rule.addresses || [])].filter(Boolean);
  return rule.permission === 'Nobody' ? 'Nobody' : `${rule.permission}${who.length ? ` · ${who.map(short).join(', ')}` : ''}`;
};

// A contract by its address, or every contract whose code an account uploaded.
const field = ref<'contract' | 'creator'>('contract');
const address = ref('');
function find() {
  const target = address.value.trim();
  if (!target) return;
  router.push(
    field.value === 'creator'
      ? `/${props.chain}/cosmwasm/${target}/contracts`
      : `/${props.chain}/cosmwasm/0/transactions?contract=${target}`,
  );
}

// Contracts opened on this lane before, kept by the browser.
const recent = computed<string[]>(() => {
  try {
    const history = JSON.parse(localStorage.getItem('contract_history') || '{}');
    return Array.isArray(history[props.chain]) ? history[props.chain].slice().reverse() : [];
  } catch (error) {
    return [];
  }
});
</script>

<route>
    {
    meta: {
        i18n: 'cosmwasm'
    }
    }
  </route>

<template>
  <div>
    <PageHead page="CosmWasm" :sub="sub" />

    <div class="cols">
      <section class="panel">
        <div class="panel-h"><h2>Code</h2><span class="meta">{{ rows.length ? `page ${page + 1} · ${rows.length} codes` : '' }}</span></div>
        <Empty v-if="!reading && !rows.length" icon="mdi:code-braces" title="No code returned">
          This {{ edition.noun }}’s API has not returned the code it stores. Nothing here is live until it answers.
        </Empty>
        <div v-else-if="rows.length" class="tscroll">
          <table class="tbl">
            <thead>
              <tr>
                <th scope="col" class="r">Code ID</th>
                <th scope="col">Data hash</th>
                <th scope="col">Creator</th>
                <th scope="col">Instantiate permission</th>
                <th scope="col" class="r"><span class="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="code in rows" :key="code.code_id">
                <td class="r"><RouterLink class="id" :to="`/${chain}/cosmwasm/${code.code_id}/contracts`">{{ int(code.code_id) }}</RouterLink></td>
                <td><span class="mono hash" :title="code.data_hash"><span>{{ code.data_hash }}</span></span></td>
                <td>
                  <RouterLink class="id" :to="`/${chain}/account/${code.creator}`" :title="code.creator">{{ short(code.creator) }}</RouterLink>
                </td>
                <td>{{ permission(code) }}</td>
                <td class="r">
                  <RouterLink class="btn btn-sm" :to="`/${chain}/cosmwasm/${code.code_id}/contracts`">Open</RouterLink>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="rows.length && (page > 0 || nextKey)" class="panel-f">
          <span>Page {{ int(page + 1) }}<template v-if="!nextKey"> · the last</template></span>
          <span class="inline-flex gap-1">
            <button type="button" class="btn btn-sm" :disabled="page === 0 || reading" @click="turn(page - 1)">
              <Icon icon="mdi:chevron-left" class="text-base" />Previous
            </button>
            <button type="button" class="btn btn-sm" :disabled="!nextKey || reading" @click="turn(page + 1)">
              Next<Icon icon="mdi:chevron-right" class="text-base" />
            </button>
          </span>
        </div>
      </section>
    </div>

    <div class="cols cols-2">
      <section class="panel">
        <div class="panel-h"><h2>Find contracts</h2></div>
        <form class="panel-b find" @submit.prevent="find">
          <div class="seg" role="group" aria-label="Find by">
            <button type="button" :aria-pressed="field === 'contract'" @click="field = 'contract'">One contract</button>
            <button type="button" :aria-pressed="field === 'creator'" @click="field = 'creator'">By uploader</button>
          </div>
          <input v-model="address" class="input mono" placeholder="Contract address, or the account that uploaded the code" aria-label="Address" />
          <button type="submit" class="btn btn-primary" :disabled="!address.trim()"><Icon icon="mdi:magnify" class="text-base" />Find</button>
        </form>
      </section>

      <section class="panel">
        <div class="panel-h"><h2>Recent contracts</h2><span class="meta">on this {{ edition.noun }}, kept by this browser</span></div>
        <Empty v-if="!recent.length" icon="mdi:history" title="None opened yet" />
        <ul v-else class="list">
          <li v-for="item in recent" :key="item" class="li">
            <span class="li-main">
              <RouterLink class="li-title mono" :to="`/${chain}/cosmwasm/0/transactions?contract=${item}`">{{ item }}</RouterLink>
            </span>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
