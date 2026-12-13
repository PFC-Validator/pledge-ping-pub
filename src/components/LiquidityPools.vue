<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { movement, type Liquidity, type WindowKey } from '@/libs/liquidity';
import { appName, groupName, pct, signed, tone, usd, number } from '@/libs/liquidityFormat';
import { short } from '@/libs/format';

const props = defineProps<{ data: Liquidity; period: WindowKey }>();
const app = ref('');
const group = ref('');
const search = ref('');
const expanded = ref('');
const sort = ref('movement');
const take = ref(8);
const pools = computed(() => props.data.report.pools);
const apps = computed(() => [...new Set(pools.value.map((p) => p.dex))].sort());
const groups = computed(() => [...new Set(pools.value.map((p) => p.bucket))].sort());
const rows = computed(() =>
  pools.value
    .filter(
      (p) =>
        (!app.value || app.value === p.dex) &&
        (!group.value || group.value === p.bucket) &&
        p.name.toLowerCase().includes(search.value.toLowerCase().trim())
    )
    .map((p) => ({ pool: p, flow: movement(p, props.period) }))
    .sort((a, b) =>
      sort.value === 'stake' ? b.pool.now.usd - a.pool.now.usd : Math.abs(b.flow?.usd ?? 0) - Math.abs(a.flow?.usd ?? 0)
    )
);
const max = computed(() => Math.max(1, ...rows.value.map((r) => Math.abs(r.flow?.usd ?? 0))));
const price = computed(() => props.data.report.now.luna_usd);
const holdings = computed(() => props.data.current?.pools.find((p) => p.key === expanded.value));
const owners = computed(() => holdings.value?.holders.slice().sort((a, b) => b.pct - a.pct) ?? []);
const unknown = computed(() => holdings.value?.not_attributed);
watch([rows, () => props.period], () => {
  expanded.value = '';
  take.value = 8;
});
const limit = ref(10);
watch(expanded, () => (limit.value = 10));
</script>

<template>
  <section class="pools" aria-label="Rewarded pools">
    <div class="line head">
      <h2>
        Rewarded pools <span class="muted">{{ rows.length }} of {{ pools.length }}</span>
      </h2>
      <div class="filters">
        <input v-model="search" type="search" placeholder="Find a pool" aria-label="Find a pool" />
        <select v-model="group" aria-label="Alliance group">
          <option value="">All groups</option>
          <option v-for="g in groups" :key="g" :value="g">{{ groupName(g) }}</option>
        </select>
        <select v-model="app" aria-label="Pool app">
          <option value="">All apps</option>
          <option v-for="a in apps" :key="a" :value="a">{{ appName(a) }}</option>
        </select>
        <select v-model="sort" aria-label="Order pools">
          <option value="movement">Largest moves</option>
          <option value="stake">Most staked</option>
        </select>
      </div>
    </div>
    <div class="grid captions muted" aria-hidden="true">
      <span>Pool · app / group</span><span>Staked now</span><span>LP movement at final prices</span>
      <span>LP units</span><span>Gross APR · then → now</span><span>Top holder</span>
    </div>
    <p v-if="!rows.length">
      No pools match these filters. <button class="btn btn-sm" @click="group = app = search = ''">Clear filters</button>
    </p>
    <template v-for="{ pool: p, flow } in rows.slice(0, take)" :key="p.key">
      <button class="grid pool" :aria-expanded="expanded === p.key" @click="expanded = expanded === p.key ? '' : p.key">
        <span class="identity">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <path d="m4 2 4 4-4 4" stroke="currentColor" stroke-width="1.5" />
          </svg>
          <span
            ><strong>{{ p.name }}</strong
            ><small>{{ appName(p.dex) }} · {{ groupName(p.bucket) }}</small></span
          >
        </span>
        <strong><small class="mobile">Staked</small>{{ usd(p.now.usd) }}</strong>
        <span class="flow" :class="flow ? tone(flow.usd) : ''">
          <i v-if="flow"
            ><b
              :style="{
                width: (50 * Math.abs(flow.usd)) / max + '%',
                left: flow.usd < 0 ? undefined : '50%',
                right: flow.usd < 0 ? '50%' : undefined,
              }"
            ></b
          ></i>
          <span v-else></span>
          <span
            ><small class="mobile">LP movement</small
            >{{ flow ? signed(flow.usd, usd) : p[period] ? '—' : 'New to list' }}</span
          >
        </span>
        <span :class="flow ? tone(flow.pct) : ''"
          ><small class="mobile">LP units</small>{{ flow ? signed(flow.pct, pct) : '—' }}</span
        >
        <span
          ><small class="mobile">APR</small><span v-if="p[period]" class="muted">{{ pct(p[period]!.apr_pct) }} → </span
          >{{ pct(p.now.apr_pct) }}</span
        >
        <span><small class="mobile">Top holder</small>{{ p.holders ? pct(p.holders.now.top1_pct) : '—' }}</span>
      </button>
      <section v-if="expanded === p.key" class="detail" :aria-label="p.name + ' holders'">
        <div class="line">
          <strong>{{ p.name }} · {{ usd(p.now.weekly_rewards_usd) }} in weekly rewards</strong>
          <span v-if="p.holders">{{ p.holders.now.n }} accounts · largest share {{ pct(p.holders.now.top1_pct) }}</span>
        </div>
        <p v-if="!holdings">Individual positions are unavailable for this snapshot.</p>
        <template v-else>
          <p v-if="!holdings.complete" class="muted">The holder snapshot is incomplete.</p>
          <p v-if="unknown && unknown.amp_pct + unknown.direct_pct > 0.01">
            {{ pct(unknown.amp_pct + unknown.direct_pct) }} unattributed
          </p>
          <div class="owner muted">
            <span>Account</span><span>Direct</span><span>Amplified</span><span>Pool share</span
            ><span>Est. LUNA / wk</span>
          </div>
          <div class="owner" v-for="h in owners.slice(0, limit)" :key="h.a">
            <RouterLink :to="'/terra/account/' + h.a" :title="h.a">{{ short(h.a) }}</RouterLink>
            <span>{{ pct(h.direct_pct ?? 0) }}</span><span>{{ pct(h.amp_pct ?? 0) }}</span
            ><strong>{{ pct(h.pct) }}</strong>
            <span>{{ price ? number((p.now.weekly_rewards_usd * h.pct) / 100 / price) : '—' }}</span>
          </div>
          <button class="btn btn-sm" v-if="limit < owners.length" @click="limit = owners.length">
            All {{ owners.length }} holders
          </button>
        </template>
      </section>
    </template>
    <button class="more" v-if="rows.length > 8" @click="take = take === 8 ? rows.length : 8">
      {{ take === 8 ? 'Show all ' + rows.length + ' pools' : 'Show fewer pools' }}
    </button>
  </section>
</template>
<style scoped>
.head {
  margin-bottom: 12px;
}
.head h2 span {
  margin-left: 6px;
}
.filters {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.filters > * {
  font: inherit;
  background: hsl(var(--well));
  border: 1px solid hsl(var(--line));
  color: hsl(var(--text));
  border-radius: var(--r-sm);
  height: 32px;
  padding: 0 8px;
}
.filters input {
  width: 135px;
}
.grid,
.owner {
  display: grid;
  align-items: center;
  gap: 14px;
  text-align: right;
  grid-template-columns: minmax(170px, 1.3fr) 92px minmax(165px, 1.65fr) 72px 142px 77px;
  width: 100%;
  padding: 9px 10px;
}
.grid > :first-child,
.owner > :first-child {
  text-align: left;
}
.pool,
.owner,
.more {
  border-top: 1px solid var(--hairline);
}
.captions {
  background: hsl(var(--well));
}
.pool:hover,
.more:hover {
  background: var(--row-hover);
}
.pool[aria-expanded='true'] {
  background: var(--sel);
}
.pool[aria-expanded='true'] svg {
  transform: rotate(90deg);
}
.identity {
  display: flex;
  align-items: center;
  gap: 7px;
  overflow-wrap: anywhere;
}
.identity svg {
  flex: none;
  color: hsl(var(--text-3));
}
strong {
  color: hsl(var(--text));
  font-weight: 600;
}
small {
  display: block;
  font-size: var(--fs-12);
  color: hsl(var(--text-3));
  font-weight: 400;
}
.flow {
  display: grid;
  grid-template-columns: 1fr 80px;
  align-items: center;
  gap: 6px;
}
.flow i {
  height: 10px;
  background: hsl(var(--idle) / 0.1);
  position: relative;
}
.flow i:before {
  content: '';
  height: 16px;
  top: -3px;
  width: 1px;
  position: absolute;
  left: 50%;
  background: hsl(var(--text-3));
}
.flow b {
  position: absolute;
  top: 0;
  height: 100%;
  background: currentColor;
}
.detail {
  padding: 14px 20px;
  background: hsl(var(--well));
}
.owner {
  grid-template-columns: 1fr repeat(4, minmax(70px, 15%));
  padding: 6px 0;
}
.owner.muted {
  margin-top: 10px;
}
.more {
  color: hsl(var(--link));
  padding: 12px;
  width: 100%;
  border-bottom: 1px solid var(--hairline);
}
.mobile {
  display: none;
}
@container (max-width:850px) {
  .captions {
    display: none;
  }
  .mobile {
    display: block;
  }
  .grid {
    grid-template-columns: 1fr 1fr 1fr;
    gap: 10px 5px;
    padding: 12px 4px;
  }
  .identity {
    grid-column: span 2;
  }
  .flow {
    grid-column: 1/-1;
    grid-row: 2;
    grid-template-columns: 1fr 96px;
  }
  .grid > :nth-child(4) {
    text-align: left;
  }
  .grid > :nth-child(5) {
    text-align: center;
    white-space: nowrap;
  }
  .detail {
    padding: 12px 6px;
  }
  .owner {
    grid-template-columns: minmax(0, 1.45fr) 1fr 1fr 1fr 1fr;
    gap: 3px;
    font-size: var(--fs-12);
    overflow-wrap: anywhere;
  }
  .filters {
    display: grid;
    width: 100%;
    grid-template-columns: 1fr 1fr;
  }
  .filters > * {
    width: 100% !important;
    min-width: 0;
  }
}
@container (max-width:530px) {
  .owner {
    grid-template-columns: 1fr 1fr 1fr 1fr;
  }
  .owner > :first-child {
    grid-column: 1/-1;
  }
  .owner > :nth-child(2) {
    text-align: left;
  }
}
</style>
