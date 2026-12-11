<script lang="ts" setup>
import { onMounted, ref, watch } from 'vue';
import { useBlockchain, useFormatter, useStakingStore } from '@/stores';
import { int } from '@/libs/format';
import { issuedName } from '@/libs/tokens';
import { PageRequest, type Coin, type DenomMetadata, type Pagination } from '@/types';
import type { Asset } from '@/types/chaindata';
import PageHead from '@/components/PageHead.vue';
import Empty from '@/components/Empty.vue';
import PaginationBar from '@/components/PaginationBar.vue';
import { edition } from '@/libs/edition';

const props = defineProps(['chain']);

const format = useFormatter();
const chainStore = useBlockchain();
const staking = useStakingStore();

// What is held under one denomination: how much, and what the bank module calls it.
interface Row {
  denom: string;
  amount: string;
  base: string;
  display: string;
  units: string;
  logo?: string;
  // Whether it is the token that is staked with.
  staking?: boolean;
}

const list = ref<Row[]>([]);
const reading = ref(true);
const pageRequest = new PageRequest();
const page = ref<Pagination | undefined>();

// The lane's own description of a token when it has one, otherwise what the bank module records for the denomination.
function describe(coin: Coin, metadatas: DenomMetadata[]): Row {
  const asset = chainStore.current?.assets?.find((x) => x.base === coin.denom) as Asset | undefined;
  const bond = chainStore.current?.assets?.find((x) => x.base === staking.params.bond_denom) || chainStore.current?.assets?.[0];
  const metadata = metadatas.find((x) => x.base === coin.denom);
  const units = (metadata?.denom_units || asset?.denom_units || []).map((x) => `${x.denom} · 10^${x.exponent}`);
  return {
    denom: asset?.symbol || metadata?.symbol || issuedName(coin.denom) || coin.denom,
    amount: int(format.tokenAmountNumber({ amount: coin.amount, denom: coin.denom })),
    base: coin.denom,
    display: metadata?.display || metadata?.description || coin.denom,
    units: units.join(', '),
    logo: asset?.logo_URIs?.svg || asset?.logo_URIs?.png,
    staking: !!bond && bond.base === coin.denom,
  };
}

async function pageload(p: number) {
  pageRequest.setPage(p);
  reading.value = true;
  const chain = props.chain;
  try {
    const metadatas = (await chainStore.rpc.getBankDenomMetadata()).metadatas || [];
    const [supply, own] = await Promise.all([
      chainStore.rpc.getBankSupply(pageRequest),
      // The staking token is read on its own as well, so that it can lead whatever page is open. The staking
      // parameters name it, and may not be read yet: then the page holds what the bank returns, in its order.
      staking.params.bond_denom ? chainStore.rpc.getBankSupplyByDenom(staking.params.bond_denom).catch(() => null) : null,
    ]);
    if (chain !== props.chain) return;
    const rows = (supply.supply || []).map((coin: Coin) => describe(coin, metadatas));
    const lead = rows.find((row) => row.staking) || (own?.amount ? describe(own.amount, metadatas) : null);
    list.value = lead ? [lead, ...rows.filter((row) => !row.staking)] : rows;
    page.value = supply.pagination;
  } catch (error) {
    if (chain === props.chain) {
      list.value = [];
      page.value = undefined;
    }
  } finally {
    if (chain === props.chain) reading.value = false;
  }
}

onMounted(() => pageload(1));
watch(
  () => props.chain,
  () => {
    // Nothing of the lane opened before is left under this one while its supply is being read.
    list.value = [];
    page.value = undefined;
    pageload(1);
  },
);
</script>

<route>
    {
    meta: {
        i18n: 'supply',
        order: 17
      }
    }
  </route>

<template>
  <div>
    <PageHead page="Supply" :sub="`What the bank module holds on this ${edition.noun}, one denomination to a row.`" />

    <div class="cols">
      <section class="panel">
        <div class="panel-h">
          <h2>Supply</h2>
          <span class="meta">{{ int(page?.total) }} denominations · staking token first</span>
        </div>
        <Empty v-if="!reading && !list.length" icon="mdi:bank-outline" title="Supply not returned">
          This {{ edition.noun }}’s nodes and its API have not returned what it holds. Nothing here is live until one of them does.
        </Empty>
        <div v-else-if="list.length" class="tscroll">
          <table class="tbl">
            <thead>
              <tr>
                <th scope="col">Asset</th>
                <th scope="col" class="r">Amount</th>
                <th scope="col">Base</th>
                <th scope="col">Units</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in list" :key="row.base">
                <td>
                  <span class="who">
                    <img v-if="row.logo" class="mg mg--img" :src="row.logo" alt="" />
                    <span v-else class="mg dim">{{ row.denom.slice(0, 2).toUpperCase() }}</span>
                    <span class="who-text">
                      <span class="who-name">{{ row.denom }}</span>
                      <span v-if="row.display !== row.base" class="who-sub">{{ row.display }}</span>
                    </span>
                    <span v-if="row.staking" class="chip chip--live">Staking token</span>
                  </span>
                </td>
                <td class="r num">{{ row.amount }}</td>
                <td><span class="mono hash"><span>{{ row.base }}</span></span></td>
                <td class="dim">{{ row.units || '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="page?.total && Number(page.total) > pageRequest.limit" class="panel-f">
          <span>Page {{ pageRequest.offset! / pageRequest.limit + 1 }}</span>
          <PaginationBar :total="page.total" :limit="pageRequest.limit" :callback="pageload" />
        </div>
      </section>
    </div>
  </div>
</template>
