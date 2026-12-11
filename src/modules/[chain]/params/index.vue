<script lang="ts" setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useBaseStore, useBlockchain, useFormatter, useMintStore, useParamStore, useStakingStore } from '@/stores';
import { int, paramName, paramValue, percent } from '@/libs/format';
import PageHead from '@/components/PageHead.vue';
import Empty from '@/components/Empty.vue';
import { edition } from '@/libs/edition';

const props = defineProps(['chain']);

const store = useParamStore();
const base = useBaseStore();
const blockchain = useBlockchain();
const mint = useMintStore();
const staking = useStakingStore();
const format = useFormatter();
const reading = ref(true);
// The whole of the staking token in existence, in base units.
const supply = ref('');
// What the lanes carried from the fork is said as such. A chain that is no rehearsal keeps its own state, and
// said so.
const sub = edition.rehearsal
  ? 'Module parameters as this lane carries them. Governance sets them, so lanes can differ after a fork.'
  : 'Module parameters as this chain carries them. Governance sets them.';

// Everything the page shows is read for one lane: the module parameters, what the node says about itself, and
// how much of the staking token there is.
async function load() {
  reading.value = true;
  const chain = props.chain;
  supply.value = '';
  await Promise.allSettled([
    store.handleBaseBlockLatest(),
    store.handleMintParam(),
    store.handleStakingParams(),
    store.handleGovernanceParams(),
    store.handleDistributionParams(),
    store.handleSlashingParams(),
    store.handleAbciInfo(),
  ]);
  if (props.chain !== chain) return;
  reading.value = false;
  // The supply is asked for once the staking parameters have named the token.
  try {
    const res = await blockchain.rpc?.getBankSupplyByDenom(token.value);
    if (props.chain === chain) supply.value = res?.amount?.amount || '';
  } catch (error) {
    // Without the supply the readout shows the bonded tokens alone.
  }
}
onMounted(load);
watch(() => props.chain, load);

type Item = { subtitle: string; value: unknown };

// A parameter group as a panel: its parameters by name, each with what it is set to.
const groups = computed(() =>
  [
    { title: 'Governance', icon: 'mdi:vote-outline', items: store.gov.items },
    { title: 'Staking', icon: 'mdi:account-group-outline', items: store.staking.items },
    { title: 'Slashing', icon: 'mdi:alert-outline', items: store.slashing.items },
    { title: 'Distribution', icon: 'mdi:swap-horizontal', items: store.distribution.items },
    { title: 'Mint', icon: 'mdi:water-outline', items: store.mint.items },
  ].filter((group) => group.items?.length),
);

const field = (items: unknown, key: string) => {
  const list = Array.isArray(items) ? (items as Item[]) : [];
  return list.find((x) => x.subtitle === key)?.value;
};

// What the node says about itself. Lists and nested objects are counted, not spelled out.
const node = computed(() => {
  const out: { label: string; value: string }[] = [];
  const add = (items: unknown) => {
    (Array.isArray(items) ? (items as Item[]) : []).forEach((item) => {
      const value = item.value;
      if (Array.isArray(value)) out.push({ label: paramName(item.subtitle), value: `${value.length} entries` });
      else if (value && typeof value === 'object') out.push({ label: paramName(item.subtitle), value: `${Object.keys(value).length} fields` });
      else out.push({ label: paramName(item.subtitle), value: String(value ?? '—') });
    });
  };
  add(store.appVersion.items);
  add(store.nodeVersion.items);
  return out;
});

// The staking token, named and scaled as the lane carries it: uluna is counted in LUNA.
const token = computed(() => String(field(store.staking.items, 'bond_denom') || staking.params.bond_denom || ''));
const unit = computed(() => token.value.replace(/^u/, '').toUpperCase());
const bonded = computed(() => staking.pool?.bonded_tokens || '');
// A quantity of the staking token as a figure without its unit.
const figure = (base: string) => (Number(base) ? format.formatToken({ amount: String(base), denom: token.value }, false, '0,0') : '—');
// The share of the staking token that is bonded.
const ratio = computed(() => (Number(bonded.value) && Number(supply.value) ? percent(Number(bonded.value) / Number(supply.value)) : '—'));
</script>

<route>
{
  meta: {
    i18n: 'parameters',
    order: 50
  }
}
</route>

<template>
  <div>
    <PageHead
      page="Parameters"
      :sub="sub"
    />

    <dl class="readout">
      <div>
        <dt>Chain ID</dt>
        <dd>{{ base?.latest?.block?.header?.chain_id || '—' }}</dd>
      </div>
      <div>
        <dt>Height</dt>
        <dd>{{ int(String(field(store.chain.items, 'height') || '')) }}</dd>
      </div>
      <div>
        <dt>Inflation</dt>
        <dd>{{ mint.inflation ? paramValue(mint.inflation) : '—' }}</dd>
      </div>
      <div>
        <dt>Bonded ratio</dt>
        <dd>{{ ratio }}</dd>
      </div>
      <div>
        <dt>Bonded</dt>
        <dd>{{ figure(bonded) }}<small v-if="bonded"> {{ unit }}</small></dd>
      </div>
      <div>
        <dt>Supply</dt>
        <dd>{{ figure(supply) }}<small v-if="supply"> {{ unit }}</small></dd>
      </div>
    </dl>

    <Empty v-if="!reading && !groups.length" icon="mdi:sliders" title="Parameters not returned">
      This {{ edition.noun }}’s nodes and its API have not returned its module parameters. Nothing here is live until one of them does.
    </Empty>

    <div v-else class="pack">
      <section v-for="group in groups" :key="group.title" class="panel">
        <div class="panel-h">
          <h2>{{ group.title }}</h2>
          <span class="meta">{{ group.items.length }}</span>
        </div>
        <dl class="kv panel-b">
          <template v-for="item in group.items" :key="item.subtitle">
            <dt>{{ paramName(item.subtitle) }}</dt>
            <dd class="mono">{{ paramValue(item.value) }}</dd>
          </template>
        </dl>
      </section>

      <section class="panel">
        <div class="panel-h">
          <h2>Node</h2>
          <span class="meta">{{ field(store.appVersion.items, 'version') || '' }}</span>
        </div>
        <Empty v-if="!node.length && !reading" icon="mdi:server" title="Node information not returned" />
        <dl v-else class="kv panel-b">
          <template v-for="line in node" :key="line.label">
            <dt>{{ line.label }}</dt>
            <dd class="mono wrap">{{ line.value }}</dd>
          </template>
        </dl>
      </section>
    </div>
  </div>
</template>
