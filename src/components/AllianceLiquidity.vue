<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { bridge, loadLiquidity, samples, snapshotRoot, type Liquidity, type WindowKey } from '@/libs/liquidity';
import { usd, pct, signed, tone, day } from '@/libs/liquidityFormat';
import { useRoute, useRouter } from 'vue-router';
import ChainLiquidity from './ChainLiquidity.vue';
import LiquidityPools from './LiquidityPools.vue';
import LiquidityWallets from './LiquidityWallets.vue';

const props = defineProps<{ reload: number }>();
const route = useRoute();
const router = useRouter();
const native = computed(() => route.query.source === 'chain');
function selectSource(source?: 'chain') {
  void router.replace({ query: { ...route.query, source } });
}
const data = shallowRef<Liquidity>();
const windowKey = ref<WindowKey>('d30');
const busy = ref(false);
const failed = ref(false);
const retry = ref(0);
watch(
  [() => props.reload, retry, native],
  async (_, __, cleanup) => {
    failed.value = false;
    busy.value = !native.value;
    if (native.value) return;
    const controller = new AbortController();
    cleanup(() => controller.abort());
    try {
      const result = await loadLiquidity(controller.signal);
      if (!controller.signal.aborted) data.value = result;
    } catch {
      if (!controller.signal.aborted) failed.value = true;
    } finally {
      if (!controller.signal.aborted) busy.value = false;
    }
  },
  { immediate: true }
);
const r = computed(() => data.value?.report);
const old = computed(() => r.value?.[windowKey.value]);
const now = computed(() => r.value?.now);
const stale = computed(() => r.value && Date.now() - Date.parse(r.value.as_of) > 48 * 3600000);
const compact = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 0,
});
const compactUsd = (v: number) => (v >= 1_000_000 ? '$' + (v / 1_000_000).toFixed(2) + 'M' : compact.format(v));
const selectedStep = ref<string>();
watch(windowKey, () => (selectedStep.value = undefined));
const steps = computed(() => {
  if (!r.value) return [];
  const rows = bridge(r.value, windowKey.value);
  const lo = Math.min(0, ...rows.map((s) => s.to));
  const span = Math.max(1, ...rows.map((s) => s.to)) - lo;
  return rows.map((s) => ({
    ...s,
    name: s.delta === null ? day(s.label) : s.label,
    value: s.delta === null ? usd(s.to) : signed(s.delta, usd),
    compact: s.delta === null ? compactUsd(s.to) : signed(s.delta, compactUsd),
    bottom: (100 * (Math.min(s.from, s.to) - lo)) / span,
    height: (100 * Math.abs(s.to - s.from)) / span,
    end: (100 * (s.to - lo)) / span,
  }));
});
const detail = computed(() => steps.value.find((s) => s.label === selectedStep.value));
const points = computed(() => (r.value ? samples(r.value, windowKey.value) : []));
const cursor = ref<number>();
const notes = ref<HTMLDetailsElement>();
function viewNotes() {
  if (!notes.value) return;
  notes.value.open = true;
  notes.value.scrollIntoView({ block: 'nearest' });
  notes.value.querySelector('summary')?.focus();
}
watch(points, () => (cursor.value = undefined));
const sampleIndex = computed(() => cursor.value ?? points.value.length - 1);
const inspected = computed(() => points.value[sampleIndex.value]);
const charts = computed(() => {
  const rows = points.value;
  if (!rows.length) return [];
  const start = Date.parse(rows[0].d);
  const duration = Date.parse(rows[rows.length - 1].d) - start;
  return (['staked_usd', 'apr_pct'] as const).map((key) => {
    const max = Math.max(1, ...rows.map((p) => p[key]));
    const values = rows.map((p) => ({ x: (100 * (Date.parse(p.d) - start)) / duration, y: 94 - (86 * p[key]) / max }));
    return {
      key,
      label: key === 'apr_pct' ? 'Gross APR' : 'Staked value',
      format: key === 'apr_pct' ? pct : usd,
      values,
      path: values.map((v) => v.x + ',' + v.y).join(' '),
    };
  });
});
function inspect(event: PointerEvent) {
  if (event.pointerType === 'touch') return;
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const x = ((event.clientX - box.left) / box.width) * 100;
  cursor.value = charts.value[0].values.reduce((a, v, i, vs) => (Math.abs(v.x - x) < Math.abs(vs[a].x - x) ? i : a), 0);
}
function relative(a: number, b: number) {
  if (!a) return b ? 'increased from zero' : 'stayed at zero';
  if (a === b) return 'held steady';
  return (b > a ? 'rose ' : 'fell ') + pct(Math.abs(100 * (b / a - 1)));
}
</script>

<template>
  <section class="liquidity" aria-label="TLA liquidity" :aria-busy="busy">
    <div class="line controls">
      <div class="seg" role="group" aria-label="Liquidity source">
        <button :aria-pressed="!native" @click="selectSource()">Published history</button>
        <button :aria-pressed="native" @click="selectSource('chain')">On-chain pools</button>
      </div>
      <div class="seg" role="group" aria-label="Pool comparison period">
        <button :aria-pressed="windowKey === 'd30'" @click="windowKey = 'd30'">30 days</button>
        <button :aria-pressed="windowKey === 'd90'" @click="windowKey = 'd90'">90 days</button>
      </div>
    </div>
    <ChainLiquidity v-if="native" :reload="reload" :period="windowKey" />
    <p v-if="busy && !data" role="status">Reading pool and wallet snapshots…</p>
    <p v-if="failed" role="alert" class="warning">
      {{ data ? 'Refresh failed. Showing the previous snapshot.' : 'The liquidity snapshots are unavailable.' }}
      <button class="btn btn-sm" @click="retry++">Retry</button>
    </p>
    <template v-if="!native && data && r && old && now">
      <div class="line period">
        <div>
          <strong>{{ day(old.d, old.d.slice(0, 4) !== now.d.slice(0, 4)) }} – {{ day(now.d, true) }}</strong>
          <span class="muted">
            ·
            {{
              busy ? 'Refreshing…' : data.source === 'Phoenix GraphQL' ? 'TLA via Phoenix GraphQL' : data.source
            }}</span
          >
          <button v-if="data.gaps.length || r.repaired_pool_days" class="data-notes" @click="viewNotes">
            Data notes
          </button>
          <span v-if="stale" class="warning"> · Older snapshot</span>
        </div>
      </div>
      <div class="overview">
        <section>
          <h2>
            LP movement <b :class="tone(old.because.liquidity_usd)">{{ signed(old.because.liquidity_usd, usd) }}</b>
          </h2>
          <p v-if="detail" aria-live="polite">
            {{ detail.name }}
            <strong :class="detail.delta === null ? '' : tone(detail.delta)">{{ detail.value }}</strong>
            <template v-if="detail.delta !== null"> · {{ usd(detail.from) }} → {{ usd(detail.to) }}</template>
          </p>
          <p v-else>
            Total change with prices and pool changes
            <strong :class="tone(old.change_usd)">{{ signed(old.change_usd, usd) }}</strong>
          </p>
          <div class="waterfall" role="group" aria-label="Waterfall of changes in staked value">
            <button
              v-for="s in steps"
              :key="s.label"
              class="column-step"
              :class="s.delta === null ? 'total' : tone(s.delta)"
              :aria-label="s.name + ' ' + s.value"
              :aria-pressed="s.label === selectedStep"
              :title="s.name + ' · ' + s.value"
              @click="selectedStep = s.label === selectedStep ? undefined : s.label"
            >
              <span class="column-plot" aria-hidden="true">
                <i :style="{ bottom: s.bottom + '%', height: s.height + '%', minHeight: s.height ? '2px' : '0' }"></i>
                <span class="connector" :style="{ bottom: s.end + '%' }"></span>
                <strong :style="{ bottom: s.bottom + s.height + '%' }">
                  <span class="exact">{{ s.value }}</span><span class="compact">{{ s.compact }}</span>
                </strong>
              </span>
              <span class="column-name">{{ s.name }}</span>
            </button>
          </div>
        </section>
        <section>
          <h2>
            Gross APR <b>{{ pct(old.apr_pct) }} → {{ pct(now.apr_pct) }}</b>
          </h2>
          <p>
            Weekly rewards {{ relative(old.weekly_rewards_usd, now.weekly_rewards_usd) }} in USD. Staked value
            {{ relative(old.staked_usd, now.staked_usd) }}.
          </p>
          <div class="trends" v-if="inspected">
            <div
              class="plot"
              @pointermove="inspect"
              @pointerleave="$event.pointerType === 'mouse' && (cursor = undefined)"
            >
              <div v-for="chart in charts" :key="chart.key" class="trace" :class="chart.key">
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                  <polyline
                    :points="chart.path"
                    stroke="currentColor"
                    stroke-width="2.5"
                    vector-effect="non-scaling-stroke"
                    fill="none"
                  />
                </svg>
                <i
                  v-for="(v, i) in chart.values"
                  :key="i"
                  :style="{ left: v.x + '%', top: v.y + '%' }"
                  :class="{ picked: points[i] === inspected }"
                ></i>
              </div>
              <div class="cross" :style="{ left: charts[0].values[sampleIndex].x + '%' }"></div>
              <input
                type="range"
                min="0"
                :max="points.length - 1"
                :value="sampleIndex"
                :aria-valuetext="day(inspected.d) + ', ' + usd(inspected.staked_usd) + ', ' + pct(inspected.apr_pct)"
                aria-label="Inspect snapshot"
                @input="cursor = Number(($event.target as HTMLInputElement).value)"
              />
            </div>
            <aside>
              <strong>{{ day(inspected.d) }}</strong>
              <div v-for="c in charts" :key="c.key">
                {{ c.label }}<b :class="c.key">{{ c.format(inspected[c.key]) }}</b>
              </div>
              <div>
                Rewards / wk<b>{{ usd(inspected.weekly_rewards_usd) }}</b>
              </div>
            </aside>
            <div class="line axis">
              <span>{{ day(old.d) }}</span><span>{{ day(now.d) }}</span>
            </div>
          </div>
        </section>
      </div>
      <p class="explanation">
        <strong
          v-if="
            now.apr_pct > old.apr_pct &&
            now.weekly_rewards_usd < old.weekly_rewards_usd &&
            now.staked_usd < old.staked_usd
          "
        >
          APR rose because staked value fell faster than rewards.
        </strong>
        <strong v-else>Annualized rewards divided by staked value</strong>
        <span>Weekly rewards {{ usd(old.weekly_rewards_usd) }} → {{ usd(now.weekly_rewards_usd) }}</span>
        <span>Staked value {{ usd(old.staked_usd) }} → {{ usd(now.staked_usd) }}</span>
      </p>
      <LiquidityPools :data="data" :period="windowKey" />
      <LiquidityWallets v-if="r.holders" :data="data" :holders="r.holders" />
      <p v-else>Wallet comparisons are unavailable for this snapshot.</p>
      <details ref="notes" class="notes">
        <summary>Sources and calculations</summary>
        <p v-if="data.coverage">Archive snapshot · {{ data.coverage }}</p>
        <ul v-if="data.gaps.length" class="coverage-notes">
          <li v-for="gap in data.gaps" :key="gap">{{ gap }}</li>
        </ul>
        <p>
          Pool comparisons use the reward list at each date. For continuing pools, LP movement is the change in staked
          LP units at the final unit price. Repricing uses the starting units. Pools entering or leaving the list count
          at their full value. LP stake can also change through compounding or fees.
        </p>
        <p>
          Gross APR divides annualized LUNA rewards in USD by the staked value at each date, before protocol deductions
          and excluding trading fees. The lines connect sampled dates. Wallet estimates use each address’s share of pool
          rewards before fees. Claims may differ.
        </p>
        <p v-if="r.repaired_pool_days">
          The source adjusted {{ r.repaired_pool_days }} pool-day valuations using typical prices where reported pool
          sizes were inconsistent.
        </p>
        <p>
          Source · {{ data.source }} · <a :href="snapshotRoot + 'then-now.json'">TLA pool history</a> ·
          <a :href="snapshotRoot + 'current.json'">Holder snapshot</a> ·
          <a :href="snapshotRoot + 'earning.json'">Reward estimates</a>
        </p>
      </details>
    </template>
  </section>
</template>

<style scoped>
.liquidity {
  font-size: var(--fs-13);
  color: hsl(var(--text-2));
  line-height: 1.5;
}
.liquidity :deep(.line) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 14px;
}
.liquidity :deep(h2) {
  font-size: var(--fs-16);
  font-weight: 600;
  letter-spacing: -0.02em;
  color: hsl(var(--text));
}
.liquidity :deep(.muted),
.notes {
  color: hsl(var(--text-3));
  font-size: var(--fs-12);
}
.liquidity :deep(.positive),
.apr_pct {
  color: hsl(var(--live-text));
}
.liquidity :deep(.negative) {
  color: hsl(var(--danger-text));
}
.warning {
  color: hsl(var(--warn-text));
}
.controls {
  padding-bottom: 10px;
}
.period {
  padding: 10px 0;
  border-block: 1px solid hsl(var(--line));
}
.overview {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
  gap: 28px;
  margin: 20px 0 16px;
}
.explanation {
  display: flex;
  gap: 4px 10px;
  flex-wrap: wrap;
  align-items: baseline;
  border-block: 1px solid var(--hairline);
  padding: 10px 0;
  margin-bottom: 26px;
}
.explanation strong {
  color: hsl(var(--text));
  margin-right: 8px;
}
.overview section + section {
  border-left: 1px solid hsl(var(--line));
  padding-left: 28px;
}
.overview h2 {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  align-items: baseline;
}
.overview h2 b {
  font-size: var(--fs-20);
  font-weight: 600;
}
.overview p {
  margin-top: 4px;
}
.overview > section:first-child {
  container-type: inline-size;
}
.waterfall {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  margin-top: 12px;
  font-size: var(--fs-12);
}
.column-step {
  display: flex;
  flex-direction: column;
  padding: 24px 0 0;
  align-items: stretch;
  text-align: center;
  min-width: 0;
}
.column-step:hover,
.column-step[aria-pressed='true'] {
  background: var(--row-hover);
}
.column-plot {
  position: relative;
  height: 140px;
  border-bottom: 1px solid hsl(var(--line));
}
.column-plot i {
  position: absolute;
  inset-inline: 18%;
  background: currentColor;
}
.connector {
  position: absolute;
  left: 82%;
  width: 36%;
  border-top: 1px dashed hsl(var(--text-3) / 0.8);
}
.column-step:last-child .connector {
  display: none;
}
.column-plot strong {
  position: absolute;
  inset-inline: 0;
  margin-bottom: 4px;
  font-weight: 600;
  white-space: nowrap;
}
.column-name {
  padding-top: 7px;
  color: hsl(var(--text-2));
  text-wrap: balance;
}
.column-step.total {
  color: hsl(var(--text));
  font-weight: 600;
}
.column-step:first-child i {
  background: hsl(var(--info));
}
.column-step:last-child i {
  background: hsl(var(--live));
}
.compact {
  display: none;
}
@container (max-width: 545px) {
  .exact {
    display: none;
  }
  .compact {
    display: inline;
  }
  .column-name {
    padding-inline: 2px;
  }
}
@container (max-width: 420px) {
  .waterfall {
    font-size: var(--fs-11);
  }
  .column-name {
    overflow-wrap: anywhere;
  }
}
.trends {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 6px 18px;
  margin: 20px 0 0 5px;
}
.plot {
  position: relative;
  display: grid;
  gap: 12px;
  align-content: stretch;
}
.trace {
  position: relative;
  border-block: 1px solid var(--hairline);
  min-height: 70px;
}
.trace svg,
.plot input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.trace i {
  position: absolute;
  border: 2px solid currentColor;
  transform: translate(-50%, -50%);
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: hsl(var(--panel));
}
.trace .picked {
  width: 10px;
  height: 10px;
  background: currentColor;
}
.cross {
  position: absolute;
  border-left: 1px dashed hsl(var(--text-3) / 0.65);
  height: 100%;
}
.plot input {
  opacity: 0;
  cursor: crosshair;
  margin: 0;
}
.plot:focus-within {
  outline: 2px solid hsl(var(--link));
  outline-offset: 5px;
}
.staked_usd {
  color: hsl(var(--info));
}
.axis,
aside {
  font-size: var(--fs-12);
  color: hsl(var(--text-3));
}
aside {
  display: grid;
  gap: 5px;
  text-align: right;
  min-width: 93px;
}
aside b {
  display: block;
  font-size: var(--fs-14);
}
.coverage-notes {
  overflow-wrap: anywhere;
  list-style: disc;
  margin: 10px 18px;
  color: hsl(var(--warn-text));
}
.data-notes {
  margin-left: 10px;
  color: hsl(var(--link));
  font-size: var(--fs-12);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.notes {
  padding: 16px 0;
  border-top: 1px solid hsl(var(--line));
  margin-top: 22px;
}
.notes summary {
  cursor: pointer;
  color: hsl(var(--text));
}
.notes p {
  max-width: 90ch;
  margin-top: 10px;
}
@container (max-width:850px) {
  .overview {
    grid-template-columns: minmax(0, 1fr);
    gap: 15px;
  }
  .overview section + section {
    border-left: 0;
    border-top: 1px solid var(--hairline);
    padding: 15px 0 0;
  }
}
@container (max-width:450px) {
  .overview h2 b {
    font-size: var(--fs-16);
  }
}
</style>
