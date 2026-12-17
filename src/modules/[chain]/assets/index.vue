<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { useBlockchain, useMarket, useStakingStore, useTokens } from '@/stores';
import { int } from '@/libs/format';
import { dollars, figure, price, shortName, type Token, type TokenKind } from '@/libs/tokens';
import PageHead from '@/components/PageHead.vue';
import Empty from '@/components/Empty.vue';
import PaginationBar from '@/components/PaginationBar.vue';
import TokenFace from '@/components/TokenFace.vue';
import { edition } from '@/libs/edition';

const props = defineProps(['chain']);

const blockchain = useBlockchain();
const catalog = useTokens();
const market = useMarket();
// The token that is staked with, which leads the list whatever it is worth.
const bond = computed(() => useStakingStore().params?.bond_denom || blockchain.current?.assets?.[0]?.base || '');

/* ---------- what the chain holds ---------- */

// One asset: a denomination the bank holds, what it is, how much of it there is, and what one of it goes for.
interface Row {
  denom: string;
  amount: string;
  token?: Token;
  unit?: number;
}

// Every denomination the bank holds, or null until the chain has answered.
const supply = ref<{ denom: string; amount: string }[] | null>(null);

async function load() {
  const chain = props.chain;
  supply.value = null;
  if (!blockchain.rpc) return;
  try {
    const held = await catalog.bankOfLane();
    // Another chain was opened while this one's bank was being read.
    if (chain !== props.chain) return;
    // Every token is named from the bank's own list of what it calls each, in the one read.
    await catalog.seed(held.coins, held.metadatas);
    if (chain !== props.chain) return;
    supply.value = held.coins;
  } catch (error) {
    if (chain === props.chain) supply.value = [];
  }
}
watch(() => [props.chain, blockchain.rpc], load, { immediate: true });

// The coins the market is asked for: the one the chain's file names for a token, or the one it is known by from
// where it arrived.
const listed = computed(() => {
  const ids = new Set<string>();
  for (const row of supply.value || []) {
    const id = market.coinOf(row.denom)?.id || catalog.tokens[catalog.key(row.denom)]?.coin;
    if (id) ids.add(id);
  }
  return [...ids];
});
watch(listed, (ids) => void market.load(ids), { immediate: true });

/* ---------- what is shown ---------- */

const KINDS: { key: 'all' | TokenKind; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'native', label: 'Native' },
  { key: 'ibc', label: 'IBC' },
  { key: 'issued', label: 'Token factory' },
  { key: 'pool', label: 'Pool tokens' },
];
const type = ref<'all' | TokenKind>('all');
const query = ref('');
const PAGE = 50;
const page = ref(1);

// What one of a token goes for in dollars, where the market lists it.
const unitOf = (denom: string): number | undefined => {
  const token = catalog.tokens[catalog.key(denom)];
  if (!token) return undefined;
  return market.usd(market.coinOf(denom)?.id, 1) ?? market.usd(token.coin, 1);
};
const kindOf = (row: Row): TokenKind => row.token?.kind || 'native';
const of = (coin: { denom: string; amount: string }): Row => ({ ...coin, token: catalog.tokens[catalog.key(coin.denom)], unit: unitOf(coin.denom) });
// How many of an asset there are, in its own unit.
const quantity = (row: Row) => Number(row.amount) / 10 ** (row.token?.decimals || 0);
const worth = (row: Row) => (row.unit === undefined ? undefined : quantity(row) * row.unit);

const all = computed(() => (supply.value || []).map(of));
// How many of each kind there are, for the filters to say.
const counts = computed(() => {
  const found = {} as Record<string, number>;
  for (const row of all.value) found[kindOf(row)] = (found[kindOf(row)] || 0) + 1;
  return found;
});
// What the market covers: how many assets it prices, and what the chain holds of them.
const priced = computed(() => {
  const values = all.value.map(worth).filter((value): value is number => value !== undefined);
  return { coins: values.length, usd: values.reduce((sum, value) => sum + value, 0) };
});

const view = computed(() => {
  const needle = query.value.trim().toLowerCase();
  return all.value
    .filter((row) => type.value === 'all' || kindOf(row) === type.value)
    .filter(
      (row) =>
        !needle ||
        row.denom.toLowerCase().includes(needle) ||
        (row.token?.symbol || '').toLowerCase().includes(needle) ||
        (row.token?.name || '').toLowerCase().includes(needle) ||
        (row.token?.path || '').toLowerCase().includes(needle),
    )
    // The staking token first, as on the supply page. Then the dearest first, and what has no price follows, by
    // name.
    .sort(
      (a, b) =>
        Number(b.denom === bond.value) - Number(a.denom === bond.value) ||
        (b.unit !== undefined ? 1 : 0) - (a.unit !== undefined ? 1 : 0) ||
        (worth(b) ?? 0) - (worth(a) ?? 0) ||
        (a.token?.symbol || a.denom).localeCompare(b.token?.symbol || b.denom),
    );
});
const shown = computed(() => view.value.slice((page.value - 1) * PAGE, page.value * PAGE));
// A narrower list starts again at its first page.
watch([type, query, () => props.chain], () => {
  page.value = 1;
});

const labelOf = (row: Row) => KINDS.find((kind) => kind.key === kindOf(row))?.label || 'Native';
// Where an asset came from, as the line under its name. A long path is shortened in the middle, keeping where it
// entered the chain and what it arrived as.
const origin = (row: Row) => {
  const token = row.token;
  if (token?.kind === 'ibc') {
    if (!token.path) return shortName(row.denom);
    const steps = token.path.split('/');
    return `via ${steps.length > 3 ? `${steps.slice(0, 2).join('/')}/…/${steps[steps.length - 1]}` : token.path}`;
  }
  if (token?.kind === 'issued') return `issued by ${row.denom.split('/')[1]}`;
  if (token?.kind === 'pool') return `the pool contract ${row.denom.split('/')[1]}'s`;
  return row.denom;
};
// What is said of a token beside its name: the channel it came through, as its kind is its own column, and when
// the chain has not said how it counts.
const tags = (row: Row) => [
  ...(row.token?.kind === 'ibc' && row.token.channel ? [`channel-${row.token.channel}`] : []),
  ...(row.token && !row.token.exact ? ['Base units'] : []),
];
const sub = `Every token the bank module of this ${edition.noun} holds, and how much of each there is${
  market.priced ? ' and what the market gives for it' : ''
}.`;
</script>

<route>
  {
    meta: {
      i18n: 'assets',
      order: 16
    }
  }
</route>

<template>
  <div>
    <PageHead page="Assets" :sub="sub">
      <template #actions>
        <input v-model="query" class="input input-sm w-72" type="search" placeholder="Filter by name or denomination" aria-label="Filter assets" />
      </template>
    </PageHead>

    <dl class="readout">
      <div>
        <dt>Assets</dt>
        <dd class="lead">{{ supply ? int(supply.length) : '…' }}</dd>
      </div>
      <div v-for="kind in KINDS.slice(1)" :key="kind.key">
        <dt>{{ kind.label }}</dt>
        <dd>{{ counts[kind.key] ? int(counts[kind.key]) : '—' }}</dd>
      </div>
      <!-- What the market covers comes last: the chain's own count leads. -->
      <div v-if="market.priced">
        <dt>With a market price</dt>
        <dd>{{ priced.coins ? int(priced.coins) : '—' }}<small v-if="priced.usd">· {{ dollars(priced.usd) }}</small></dd>
      </div>
    </dl>

    <div class="cols">
      <section class="panel">
        <div class="panel-h">
          <h2>Assets</h2>
          <div class="seg" role="group" aria-label="Kind of asset">
            <button v-for="kind in KINDS" :key="kind.key" type="button" :aria-pressed="type === kind.key" @click="type = kind.key">
              {{ kind.label }}<span v-if="kind.key !== 'all' && counts[kind.key]" class="count">{{ counts[kind.key] }}</span>
            </button>
          </div>
        </div>

        <Empty v-if="supply === null" icon="mdi:bank-outline" title="Reading the assets…" />
        <Empty v-else-if="!all.length" icon="mdi:bank-off-outline" title="Supply not returned">
          This {{ edition.noun }}’s nodes and its API have not returned what its bank module holds. Nothing here is live until one of them does.
        </Empty>
        <Empty v-else-if="!view.length" icon="mdi:magnify-close" title="No asset of that kind">
          Nothing among this {{ edition.noun }}’s {{ int(all.length) }} assets is of that kind and answers the filter.
          <template #action>
            <button type="button" class="btn" @click="query = ''; type = 'all'">Show every asset</button>
          </template>
        </Empty>
        <div v-else class="tscroll">
          <table class="tbl">
            <thead>
              <tr>
                <th scope="col">Asset</th>
                <th scope="col">Type</th>
                <th v-if="market.priced" scope="col" class="r">Price</th>
                <th scope="col" class="r">Supply</th>
                <th v-if="market.priced" scope="col" class="r">Value</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in shown" :key="row.denom">
                <td>
                  <span class="asset">
                    <TokenFace v-if="row.token" :token="row.token" />
                    <span class="asset-text">
                      <RouterLink class="asset-name" :to="`/${chain}/assets/${encodeURIComponent(row.denom)}`">{{
                        row.token?.symbol || shortName(row.denom)
                      }}</RouterLink>
                      <span class="hint">{{ origin(row) }}</span>
                      <span v-if="row.token" class="tags">
                        <span v-for="tag in tags(row)" :key="tag" class="tag">{{ tag }}</span>
                      </span>
                    </span>
                  </span>
                </td>
                <td>{{ labelOf(row) }}</td>
                <td v-if="market.priced" class="r num">
                  <span v-if="row.unit !== undefined">{{ price(row.unit) }}</span>
                  <span v-else class="dim" title="The market lists nothing under this token">Not priced</span>
                </td>
                <td class="r num">{{ figure(quantity(row)) }} <span class="dim">{{ row.token?.symbol || '' }}</span></td>
                <td v-if="market.priced" class="r num">
                  <span v-if="worth(row) !== undefined">{{ dollars(worth(row)) }}</span>
                  <span v-else class="dim">—</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="view.length > PAGE" class="panel-f">
          <span>Page {{ int(page) }} of {{ int(Math.ceil(view.length / PAGE)) }} · {{ int(view.length) }} assets</span>
          <PaginationBar :total="String(view.length)" :limit="PAGE" :callback="(p: number) => (page = p)" />
        </div>
      </section>
    </div>
  </div>
</template>
