<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { useBaseStore, useBlockchain, useDistributionStore, useMarket } from '@/stores';
import { int, percent } from '@/libs/format';
import { DISTRIBUTION } from '@/libs/state';
import { read } from '@/libs/proto';
import { dollars } from '@/libs/tokens';
import type { Coin } from '@/types';
import { useWorth } from '@/composables/useWorth';
import PageHead from '@/components/PageHead.vue';
import Empty from '@/components/Empty.vue';
import CoinLines from '@/components/CoinLines.vue';
import { edition } from '@/libs/edition';

const props = defineProps(['chain']);

const blockchain = useBlockchain();
const distribution = useDistributionStore();
const market = useMarket();
const worth = useWorth();

// What the distribution module holds for governance to spend, or null until it has answered.
const pool = ref<Coin[] | null>(null);
const failed = ref(false);
let run = 0;

async function load() {
  const mine = ++run;
  pool.value = null;
  failed.value = false;
  const rpc = blockchain.rpc;
  if (!rpc) return;
  const held = await rpc.getDistributionCommunityPool().catch(() => null);
  if (mine !== run) return;
  if (held?.pool) pool.value = held.pool;
  else failed.value = true;
}

// The distribution module names coins it holds nothing of; they are left out.
const coins = computed(() => (pool.value || []).filter((coin) => Number(coin.amount) > 0));
const poolWorth = computed(() => worth.of(coins.value));
worth.track(() => coins.value);
watch(() => [props.chain, blockchain.rpc], load, { immediate: true });
// The share of every fee and reward the chain distributes that is paid into the pool.
const tax = computed(() => Number(distribution.params?.community_tax));

// Sample a fixed range once per visit. A pruned height leaves a gap in both adjacent intervals.
const base = useBaseStore();
const native = computed(() => blockchain.current?.assets?.[0]);
const samples = ref<{ height: number; balance: bigint | null }[]>([]);
const selected = ref<number | null>(null);
const ready = computed(() => Boolean(base.latest?.block?.header?.height && coins.value.length));
watch([ready, () => blockchain.node, native], async ([loaded, node, asset], _, onCleanup) => {
  samples.value = [];
  selected.value = null;
  if (!loaded || !node || !asset) return;
  let canceled = false;
  onCleanup(() => { canceled = true; });
  const end = Number(base.latest?.block?.header?.height);
  const count = Math.min(10, Math.floor((end - 1) / 100));
  const query = DISTRIBUTION.communityPool;
  const sample = async (height: number) => {
    const balance = await node.query(query.path, new Uint8Array(), (bytes) => {
      const pool = read(query.answers, bytes).pool as Coin[];
      const amount = pool.find((coin) => coin.denom === asset.base)?.amount || '0';
      // Subtract fixed-point balances before converting a small change to floating point.
      const [whole, fraction = ''] = amount.split('.');
      return BigInt(whole + fraction.padEnd(18, '0'));
    }, height).catch(() => null);
    return { height, balance };
  };
  const points = [];
  for (let i = count; i >= 0; i -= 3) {
    const heights = Array.from({ length: Math.min(i + 1, 3) }, (_, j) => end - (i - j) * 100);
    points.push(...await Promise.all(heights.map(sample)));
    if (canceled) return;
  }
  samples.value = points;
}, { immediate: true });

const change = (before: bigint | null, after: bigint | null) =>
  before === null || after === null ? null : Number(after - before) / 1e18;
const intervals = computed(() => samples.value.slice(1).map(({ height, balance }, i) => ({
  height, delta: change(samples.value[i].balance, balance),
})));
const changes = computed(() => intervals.value.flatMap(({ delta }) => delta === null ? [] : [delta]));
const low = computed(() => Math.min(0, ...changes.value));
const high = computed(() => Math.max(0, ...changes.value));
const scale = computed(() => high.value - low.value || 1);
const net = computed(() => {
  const points = samples.value;
  return points.length > 1 ? change(points[0].balance, points[points.length - 1].balance) : null;
});
function units(value: number | null) {
  if (value === null) return 'Unavailable';
  const exponent = Math.max(0, ...(native.value?.denom_units || []).map((unit) => Number(unit.exponent)));
  const micro = exponent === 6 && Math.abs(value) < 10000;
  const amount = micro ? value : value / 10 ** exponent;
  return amount.toLocaleString('en-US', { signDisplay: 'exceptZero', maximumSignificantDigits: 5 })
    + ' ' + (micro ? 'µ' : '') + native.value?.symbol;
}
</script>

<route>
  {
    meta: {
      i18n: 'community-pool',
      order: 4
    }
  }
</route>

<template>
  <div>
    <PageHead
      page="Community pool"
    >
      <template #actions><RouterLink class="btn" :to="`/${chain}/gov`">Governance proposals</RouterLink></template>
    </PageHead>

    <section v-if="coins.length" class="panel treasury">
      <div class="valuation">
        <h2>{{ market.priced && poolWorth?.usd ? 'Estimated value of priced assets' : 'Assets in the pool' }}</h2>
        <strong class="num">{{ market.priced && poolWorth?.usd ? dollars(poolWorth.usd) : int(coins.length) }}</strong>
        <p v-if="poolWorth?.usd">{{ int(coins.length - poolWorth.unpriced) }} of {{ int(coins.length) }} assets priced</p>
        <p>Community tax <b class="num">{{ Number.isFinite(tax) ? percent(tax) : '—' }}</b></p>
      </div>
      <div v-if="changes.length" class="delta-chart">
        <div class="delta-heading">
          <h2>{{ native?.symbol }} balance change per 100 blocks</h2>
          <span class="num" v-if="net !== null">{{ units(net) }} over {{ int(intervals.length * 100) }} blocks</span>
        </div>
        <div class="delta-bars" :style="{ '--zero': -low / scale * 100 + '%' }">
          <button v-for="({ height, delta }, i) in intervals" :key="height" type="button"
            :aria-label="`100 blocks ending at ${height}, ${units(delta)}`"
            :aria-pressed="selected === i" @click="selected = selected === i ? null : i">
            <span v-if="delta !== null && delta !== 0" :class="{ negative: delta < 0 }"
              :style="{ height: Math.abs(delta) / scale * 100 + '%', bottom: (Math.min(delta, 0) - low) / scale * 100 + '%' }"></span>
            <span v-else class="dim">{{ delta === 0 ? '0' : '—' }}</span>
          </button>
        </div>
        <div class="delta-axis num">
          <span>#{{ int(samples[0].height) }}</span>
          <span v-if="selected !== null">#{{ int(intervals[selected].height) }} · {{ units(intervals[selected].delta) }}</span>
          <span v-else>Peak {{ units(high) }}<template v-if="low < 0"> · Low {{ units(low) }}</template></span>
          <span>#{{ int(samples[samples.length - 1].height) }}</span>
        </div>
      </div>
      <div v-else class="panel-b dim">{{ samples.length ? 'Historical balances unavailable at this node.' : 'Reading historical balances…' }}</div>
    </section>

    <div class="cols">
      <section class="panel">
        <div class="panel-h">
          <h2>Holdings</h2>
          <span class="meta">{{ pool ? `${int(coins.length)} coin${coins.length === 1 ? '' : 's'}` : failed ? 'Unavailable' : 'Reading…' }}</span>
        </div>
        <Empty v-if="failed" icon="mdi:hand-coin-outline" title="Community pool unavailable">
          The endpoint did not return holdings.
          <template #action><button class="btn" type="button" @click="load">Try again</button></template>
        </Empty>
        <Empty v-else-if="pool !== null && !coins.length" icon="mdi:hand-coin-outline" title="Nothing is held">
          The distribution module of this {{ edition.noun }} holds nothing in its community pool.
        </Empty>
        <template v-else-if="coins.length">
          <p v-if="poolWorth?.usd" class="holdings-scale">
            Dots show USD value on a logarithmic scale. Percentages show the share of priced holdings.
          </p>
          <CoinLines
            :coins="coins"
            :total="poolWorth"
            :to="(denom: string) => `/${chain}/assets/${encodeURIComponent(denom)}`"
            compare-value
          />
        </template>
        <div v-else class="panel-b"><p class="muted">Reading the community pool…</p></div>
        <div class="panel-f">Governance proposals can spend these funds. The community tax sets the pool’s share of distributed rewards.</div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.treasury {
  display: grid;
  grid-template-columns: minmax(15rem, 1fr) minmax(0, 2.4fr);
  margin-top: 12px;
  align-items: center;
}
.valuation, .delta-chart { padding: 18px 20px; }
.valuation { border-right: 1px solid var(--hairline); }
.treasury h2 { font-size: var(--fs-14); font-weight: 600; }
.valuation strong { display: block; font-size: var(--fs-28); margin: 4px 0; }
.valuation p, .delta-axis { font-size: var(--fs-12); color: hsl(var(--text-2)); }
.valuation p + p { margin-top: 8px; }
.delta-heading, .delta-axis {
  display: flex;
  gap: 4px 12px;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
}
.delta-heading .num { font-size: var(--fs-12); }
.delta-bars {
  position: relative;
  display: flex;
  height: 82px;
  margin: 14px 0 8px;
}
.delta-bars::before {
  content: '';
  position: absolute;
  inset-inline: 0;
  bottom: var(--zero);
  border-top: 1px solid hsl(var(--line-strong));
}
.delta-bars button { flex: 1; position: relative; }
.delta-bars button:hover, .delta-bars button[aria-pressed='true'] { background: hsl(var(--info) / .12); }
.delta-bars span:not(.dim) {
  position: absolute;
  inset-inline: 9%;
  background: hsl(var(--live) / .8);
  border-top: 2px solid hsl(var(--live));
}
.delta-bars span.negative { background: hsl(var(--danger)); border: 0; }
@media (max-width: 740px) {
  .treasury { grid-template-columns: 1fr; }
  .valuation, .delta-chart { padding: 14px; }
  .valuation { border-right: 0; border-bottom: 1px solid var(--hairline); }
  .delta-axis span:nth-child(2) { order: 3; width: 100%; text-align: center; }
}
.holdings-scale {
  margin: 0;
  padding: 8px 14px;
  border-bottom: 1px solid var(--hairline);
  color: hsl(var(--text-2));
  font-size: var(--fs-12);
}
</style>
