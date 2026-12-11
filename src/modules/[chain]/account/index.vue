<script lang="ts" setup>
import { ref, watch } from 'vue';
import { useBlockchain } from '@/stores';
import { int } from '@/libs/format';
import { PageRequest } from '@/types';
import type { AuthAccount, Pagination } from '@/types';
import PageHead from '@/components/PageHead.vue';
import PaginationBar from '@/components/PaginationBar.vue';
import Empty from '@/components/Empty.vue';
import { edition } from '@/libs/edition';

const props = defineProps(['chain']);

const blockchain = useBlockchain();

const accounts = ref<AuthAccount[]>([]);
const pageRequest = ref(new PageRequest());
const pageResponse = ref({} as Pagination);
const reading = ref(true);

watch(
  () => props.chain,
  () => {
    // Nothing of the lane opened before is left under this one while its accounts are being read.
    accounts.value = [];
    pageResponse.value = {} as Pagination;
    pageload(1);
  },
  { immediate: true },
);

function pageload(p: number) {
  const chain = props.chain;
  reading.value = true;
  pageRequest.value.setPage(p);
  blockchain.rpc?.getAuthAccounts(pageRequest.value).then(
    (x) => {
      if (props.chain !== chain) return;
      accounts.value = x.accounts || [];
      pageResponse.value = x.pagination || {};
      reading.value = false;
    },
    () => {
      if (props.chain === chain) {
        // A page that was not returned leaves neither rows nor a count.
        accounts.value = [];
        pageResponse.value = {} as Pagination;
        reading.value = false;
      }
    },
  );
}

// The auth module keeps several kinds of account, each around the same few fields but at different depths.
function findField(source: unknown, field: string): unknown {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const record = source as Record<string, unknown>;
  if (field in record) return record[field];
  for (const value of Object.values(record)) {
    const found = findField(value, field);
    if (found !== null) return found;
  }
  return null;
}
const typeOf = (account: AuthAccount) => String(account['@type'] || '').split('.').pop() || '—';
const pubkeyOf = (account: AuthAccount) => {
  const key = findField(account, 'pub_key') as { key?: string } | null;
  return key?.key || '';
};
</script>

<template>
  <div>
    <PageHead
      page="Accounts"
      :sub="`Every account the ${edition.noun}’s auth module holds, in the order it keeps them. An account’s own page opens from its address.`"
    />

    <dl class="readout">
      <div>
        <dt>Accounts</dt>
        <dd class="lead">{{ int(pageResponse.total) }}</dd>
      </div>
      <div>
        <dt>Page</dt>
        <dd>
          {{ int((pageRequest.offset || 0) / pageRequest.limit + 1) }}
          <small>of {{ int(Math.ceil(Number(pageResponse.total || 0) / pageRequest.limit)) }}</small>
        </dd>
      </div>
      <div>
        <dt>Per page</dt>
        <dd>{{ int(pageRequest.limit) }}</dd>
      </div>
    </dl>

    <div class="cols">
      <section class="panel">
        <div class="panel-h"><h2>Accounts</h2><span class="meta">{{ accounts.length }} on this page</span></div>
        <Empty v-if="!reading && !accounts.length" icon="mdi:account-outline" title="No accounts returned">
          This {{ edition.noun }}'s nodes and its API have not returned a page of accounts.
        </Empty>
        <div v-else-if="accounts.length" class="tscroll">
          <table class="tbl">
            <thead>
              <tr>
                <th scope="col">Type</th>
                <th scope="col">Address</th>
                <th scope="col" class="r">Account</th>
                <th scope="col" class="r">Sequence</th>
                <th scope="col">Public key</th>
                <th scope="col" class="r"><span class="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="account in accounts" :key="String(findField(account, 'address'))">
                <td>{{ typeOf(account) }}</td>
                <td>
                  <RouterLink class="id" :to="`/${chain}/account/${findField(account, 'address')}`">{{ findField(account, 'address') }}</RouterLink>
                </td>
                <td class="r num">#{{ int(findField(account, 'account_number') as string) }}</td>
                <td class="r num">{{ int(findField(account, 'sequence') as string) }}</td>
                <td>
                  <span v-if="pubkeyOf(account)" class="hash"><span>{{ pubkeyOf(account) }}</span></span>
                  <span v-else class="dim">—</span>
                </td>
                <td class="r">
                  <RouterLink class="btn btn-sm" :to="`/${chain}/account/${findField(account, 'address')}`">Open</RouterLink>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="pageResponse.total && Number(pageResponse.total) > pageRequest.limit" class="panel-f">
          <span>Page {{ int((pageRequest.offset || 0) / pageRequest.limit + 1) }}</span>
          <PaginationBar :total="pageResponse.total" :limit="pageRequest.limit" :callback="pageload" />
        </div>
      </section>
    </div>
  </div>
</template>
