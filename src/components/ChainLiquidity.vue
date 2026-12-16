<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { chainReport, movementSummary, type ChainReport } from '@/libs/chainLiquidity';
import { loadChainReport, type WindowKey } from '@/libs/liquidity';
import { number, pct, signed, tone, day, groupName, appName } from '@/libs/liquidityFormat';
import { short } from '@/libs/format';

const props = defineProps<{ reload: number; period: WindowKey }>();
const report = shallowRef<ChainReport>();
const busy = ref(false);
const failed = ref(false);
const retry = ref(0);
watch(
  [() => props.reload, retry],
  async (_, __, cleanup) => {
    const controller = new AbortController();
    cleanup(() => controller.abort());
    busy.value = true;
    failed.value = false;
    try {
      const data = await loadChainReport(controller.signal);
      if (!controller.signal.aborted) report.value = chainReport(data);
    } catch {
      if (!controller.signal.aborted) failed.value = true;
    } finally {
      if (!controller.signal.aborted) busy.value = false;
    }
  },
  { immediate: true }
);

const group = ref('');
const search = ref('');
const open = ref('');
const groups = computed(() => [...new Set(report.value?.rows.map((p) => p.group))].sort());
const rows = computed(() => {
  const term = search.value.trim().toLowerCase();
  const result = (report.value?.rows ?? [])
    .filter(
      (p) =>
        (!group.value || p.group === group.value) &&
        [p.name, p.app, p.key].some((field) => field?.toLowerCase().includes(term))
    )
    .map((p) => ({ ...p, move: p[props.period] }));
  const size = (p: (typeof result)[number]) => (p.move?.flow == null ? -1 : Math.abs(p.move.flow));
  return result.sort((a, b) => size(b) - size(a) || a.key.localeCompare(b.key));
});
const scale = computed(() => Math.max(1, ...rows.value.map((p) => Math.abs(p.move?.flow ?? 0))));
const summary = computed(() => movementSummary(rows.value, props.period));
const days = computed(() => (props.period === 'd30' ? 30 : 90));
const methods: Record<string, string> = {
  luna_reserve: 'LUNA reserve ratio',
  two_markets: 'Both assets priced separately',
  one_market_equal_value: 'One asset priced, equal values assumed',
  creda_supply_index: 'Creda supply index',
};
function unitChange(row: (typeof rows.value)[number]) {
  if (!row.move) return '—';
  if (row.move.percent === null) return row.total > 0 ? 'From zero' : 'Empty';
  return signed(row.move.percent, (v) => (v > 0 && v < 0.05 ? '<0.05%' : pct(v)));
}
const stamp = (time: string) => day(time, true) + ' · ' + new Date(time).toISOString().slice(11, 16) + ' UTC';
const amount = (v: number) => (v > 0 && v < 1 ? '<1' : number(v));
const show = (v: number | null) => (v === null ? '—' : amount(v));
const change = (v: number | null) => (v === null ? '—' : signed(v, amount));
const direction = (v: number | null) => (v === null ? 'muted' : tone(v));
const raw = (n: bigint) => n.toLocaleString('en-US');
</script>

<template>
  <section aria-label="Phoenix pool balances" :aria-busy="busy">
    <p v-if="busy && !report" role="status">Reading on-chain pool balances…</p>
    <p v-if="failed" class="warning" role="alert">
      {{
        report
          ? 'Refresh failed. Showing the previous block.'
          : 'The on-chain report is unavailable. Published history is still available separately.'
      }}
      <button class="btn btn-sm" @click="retry++">Retry</button>
    </p>
    <template v-if="report">
      <div class="line stamp">
        <span>
          Phoenix · <RouterLink :to="'/terra/block/' + report.height">#{{ number(report.height) }}</RouterLink> ·
          {{ stamp(report.time) }}
          <span v-if="busy"> · Refreshing…</span>
          <span v-else-if="Date.now() - Date.parse(report.time) > 7200000" class="warning"> · Over two hours old</span>
        </span>
        <span>On-chain preview · Estimates may differ from published history</span>
      </div>
      <details>
        <summary>Sources, assumptions and data gaps ({{ report.gaps.length }})</summary>
        <p>
          Phoenix GraphQL supplies group balances, prices and rewards. TLA supplies pool and app names when available.
          Each group counts its own registrations.
        </p>
        <p>
          Repricing applies the change in spot price to closing units. A single priced leg assumes equal reserve values.
          Thin markets can distort valuations.
        </p>
        <p>
          Pool and wallet estimates use recent settlements and applied weights. Gross APR annualizes rewards at current
          stake value before fees. A dash means no estimate is available.
        </p>
        <p v-for="gap in report.gaps" :key="gap">{{ gap }}</p>
      </details>
      <div class="overview">
        <section>
          <h2>
            {{ days }}-day change in staked value
            <span class="muted">LUNA · {{ group || search ? 'Filtered pools' : 'All groups' }}</span>
          </h2>
          <div class="metrics">
            <div>
              LP units<strong :class="direction(summary.flow)">{{ change(summary.flow) }}</strong>
            </div>
            <div>
              Repricing<strong :class="direction(summary.price)">{{ change(summary.price) }}</strong>
            </div>
            <div>
              Net change<strong>{{ change(summary.net) }}</strong>
            </div>
          </div>
          <p>
            Pools with a baseline · {{ summary.compared }} of {{ rows.length }}. Priced at both dates ·
            {{ summary.priced }}.
          </p>
        </section>
        <section>
          <h2>Weekly reward estimates <span class="muted">LUNA · All groups</span></h2>
          <div class="metrics">
            <div>
              Settlement rate<strong>{{ show(report.observed) }}</strong>
            </div>
            <div>
              Issuance model<strong>{{ show(report.theoretical) }}</strong>
            </div>
          </div>
          <p v-if="report.observed !== null">
            Extrapolated from {{ report.intervals }} settlement intervals over {{ report.hours?.toFixed(1) }} hours.
          </p>
          <p v-else>Insufficient settlement data for a weekly rate.</p>
        </section>
      </div>
      <div class="line">
        <h2>
          LP movement <span class="muted">{{ rows.length }} {{ rows.length === 1 ? 'pool' : 'pools' }}</span>
        </h2>
        <div class="filters">
          <input
            v-model="search"
            type="search"
            placeholder="Pool, app or asset"
            aria-label="Search pools, apps or assets"
          />
          <select v-model="group" aria-label="Alliance group">
            <option value="">All groups</option>
            <option v-for="name in groups" :key="name" :value="name">{{ groupName(name) }}</option>
          </select>
        </div>
      </div>
      <p class="key">
        Bars value the net change in LP units at opening prices, including compounding and adjustments. Select a pool
        for holders and pricing.
      </p>
      <div class="pool head muted" aria-hidden="true">
        <span>Pool · App / Group</span><span>Staked LUNA</span><span>Change in LP units · LUNA</span
        ><span>LP units</span><span>Est. LUNA/wk</span><span>Gross APR</span>
      </div>
      <p v-if="!rows.length" role="status">
        No matching pools.
        <button
          class="btn btn-sm"
          @click="
            group = '';
            search = '';
          "
        >
          Clear filters
        </button>
      </p>
      <template v-for="p in rows" :key="p.id">
        <button class="pool" :aria-expanded="open === p.id" @click="open = open === p.id ? '' : p.id">
          <span class="identity"
            ><span aria-hidden="true">{{ open === p.id ? '−' : '+' }}</span
            ><span
              ><b>{{ p.name || short(p.key) }}</b>
              <small>{{ p.app ? appName(p.app) + ' / ' : '' }}{{ groupName(p.group) }}</small></span
            ></span
          >
          <span><small class="mobile">Staked LUNA</small>{{ p.staked === null ? 'Unpriced' : show(p.staked) }}</span>
          <span class="movement-bar" :class="direction(p.move?.flow ?? null)">
            <small class="mobile">LP Δ in LUNA</small>
            <span class="axis" aria-hidden="true">
              <i
                v-if="p.move?.flow"
                :style="{
                  width: (50 * Math.abs(p.move.flow)) / scale + '%',
                  left: 50 + (50 * Math.min(p.move.flow, 0)) / scale + '%',
                }"
              ></i>
            </span>
            {{ !p.move ? 'No baseline' : p.move.flow === null ? 'Unpriced' : change(p.move.flow) }}
          </span>
          <span><small class="mobile">LP units</small>{{ unitChange(p) }}</span>
          <span><small class="mobile">Est. LUNA/wk</small>{{ show(p.weekly) }}</span>
          <span><small class="mobile">Gross APR</small>{{ p.apr === null ? '—' : pct(p.apr) }}</span>
        </button>
        <section v-if="open === p.id" class="detail" :aria-label="p.name || p.key">
          <p v-if="p.move">
            Since <RouterLink :to="'/terra/block/' + p.move.height">{{ stamp(p.move.time) }}</RouterLink> ·
            {{ raw(p.move.delta) }} net units · Repricing {{ change(p.move.price) }} LUNA
          </p>
          <p v-else>No comparable balance for the {{ days }}-day window.</p>
          <p>{{ p.key }} · {{ raw(p.total) }} atomic units · {{ raw(p.residual) }} unattributed</p>
          <p v-if="p.changed" class="warning">Distribution changed during the interval. Pool estimates are withheld.</p>
          <p v-else-if="p.weight !== null">{{ pct(p.weight * 100) }} of the applied group allocation</p>
          <p v-if="p.method">
            Pricing · {{ methods[p.method] ?? p.method }}
            <template v-for="market in p.markets" :key="market">
              · <RouterLink :to="'/terra/account/' + market" :title="market">{{ short(market) }}</RouterLink></template
            >
          </p>
          <p v-else>No current quote available.</p>
          <div v-if="p.positions.length" class="holder muted">
            <span>{{ p.positions.length }} holders · Share</span><span>Direct units</span><span>Amplified units</span
            ><span>Est. LUNA/wk</span>
          </div>
          <div v-for="h in p.positions" :key="h.address" class="holder">
            <span
              ><RouterLink :to="'/terra/account/' + h.address" :title="h.address">{{ short(h.address) }}</RouterLink>
              <span v-if="p.total > 0" class="muted"> · {{ pct((100 * Number(h.balance)) / Number(p.total)) }}</span>
            </span>
            <span><small class="mobile">Direct</small>{{ raw(h.direct) }}</span
            ><span><small class="mobile">Amplified</small>{{ raw(h.amplified) }}</span>
            <span><small class="mobile">Est. LUNA/wk</small>{{ show(h.weekly) }}</span>
          </div>
        </section>
      </template>
    </template>
  </section>
</template>

<style scoped>
details {
  padding-bottom: 10px;
  overflow-wrap: anywhere;
  font-size: var(--fs-12);
}
summary {
  cursor: pointer;
  color: hsl(var(--link));
}
.stamp {
  border-top: 1px solid var(--hairline);
  padding: 10px 0;
  overflow-wrap: anywhere;
}
.stamp,
.key,
.overview p,
small {
  color: hsl(var(--text-3));
  font-size: var(--fs-12);
}
.warning {
  color: hsl(var(--warn-text));
}
.overview {
  display: grid;
  grid-template-columns: 1.35fr 1fr;
  border-block: 1px solid var(--hairline);
  margin-bottom: 24px;
  padding: 18px 0;
  gap: 22px;
}
.overview section + section {
  border-left: 1px solid var(--hairline);
  padding-left: 22px;
}
h2 span {
  font-weight: 400;
  letter-spacing: normal;
  margin-left: 6px;
}
.metrics {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  margin: 12px 0;
}
strong,
b {
  color: hsl(var(--text));
  font-weight: 600;
}
strong {
  font-size: clamp(16px, 2.1cqw, 26px);
  letter-spacing: -0.035em;
  display: block;
}
.filters {
  display: flex;
  gap: 6px;
}
.filters > * {
  font: inherit;
  background: hsl(var(--well));
  border: 1px solid hsl(var(--line));
  color: hsl(var(--text));
  border-radius: var(--r-sm);
  height: 32px;
  padding: 0 8px;
  min-width: 0;
}
.filters input {
  width: 160px;
}
.key {
  margin: 6px 0 12px;
}
.pool,
.holder {
  display: grid;
  align-items: center;
  gap: 12px;
  text-align: right;
  width: 100%;
  padding: 10px 8px;
  border-top: 1px solid var(--hairline);
  overflow-wrap: anywhere;
}
.pool {
  grid-template-columns: minmax(162px, 1.25fr) 100px minmax(192px, 2fr) 82px 100px 72px;
}
.pool > :first-child,
.holder > :first-child {
  text-align: left;
}
.head,
.detail {
  background: hsl(var(--well));
}
button.pool:hover {
  background: var(--row-hover);
}
button.pool[aria-expanded='true'] {
  background: var(--sel);
}
.identity {
  display: flex;
  align-items: center;
  gap: 10px;
}
small {
  display: block;
}
.movement-bar {
  display: grid;
  grid-template-columns: 1fr 92px;
  gap: 8px;
  align-items: center;
}
.axis {
  display: block;
  position: relative;
  height: 18px;
  background: linear-gradient(var(--hairline), var(--hairline)) center/100% 1px no-repeat;
}
.axis:before {
  content: '';
  position: absolute;
  left: 50%;
  height: 100%;
  border-left: 1px solid hsl(var(--text-3));
}
.axis i {
  position: absolute;
  height: 8px;
  top: 5px;
  background: currentColor;
  min-width: 1px;
}
.detail {
  padding: 12px 16px;
  overflow-wrap: anywhere;
}
.detail p,
details p {
  margin: 5px 0;
}
.holder {
  grid-template-columns: 1.4fr 1fr 1fr 0.7fr;
  padding: 6px 0;
}
.mobile {
  position: absolute;
  clip-path: inset(50%);
  width: 1px;
  height: 1px;
  overflow: hidden;
}
@container (max-width:880px) {
  .overview {
    grid-template-columns: 1fr;
    gap: 12px;
  }
  .overview section + section {
    border: none;
    border-top: 1px solid var(--hairline);
    padding: 12px 0 0;
  }
  .metrics {
    justify-content: start;
    gap: 0;
    margin: 6px 0;
  }
  .metrics div {
    flex: 1;
  }
  .pool {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px 4px;
    padding: 12px 2px;
  }
  .head,
  .holder.muted {
    display: none;
  }
  .mobile {
    position: static;
    clip-path: none;
    width: auto;
    height: auto;
  }
  .identity {
    grid-column: span 2;
  }
  .movement-bar {
    grid-column: 1/-1;
    grid-row: 2;
    grid-template-columns: auto 1fr 90px;
  }
  .pool > :nth-child(4),
  .holder > :nth-child(2) {
    text-align: left;
  }
  .pool > :nth-child(5),
  .holder > :nth-child(3) {
    text-align: center;
  }
  .holder {
    grid-template-columns: repeat(3, 1fr);
    gap: 4px;
    font-size: var(--fs-12);
  }
  .holder > :first-child {
    grid-column: 1/-1;
  }
}
@container (max-width:430px) {
  .metrics {
    font-size: var(--fs-12);
  }
  strong {
    font-size: clamp(12px, 4.15cqw, 16px);
  }
  .filters {
    width: 100%;
  }
  .filters input {
    flex: 1;
  }
  .detail {
    padding: 8px;
  }
}
</style>
