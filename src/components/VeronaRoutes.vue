<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { clock, int } from '@/libs/format';
import {
  duration,
  portal,
  summarizeRelay,
  windows,
  type Period,
} from '@/libs/veronaRelay';

const period = ref<Period>('24h');
const report = shallowRef<ReturnType<typeof summarizeRelay>>();
const busy = ref(false);
const failed = ref(false);
const now = ref(Date.now());
const revision = ref(0);
const filter = ref<'all' | 'full' | 'partial'>('all');
const filters = ['all', 'full', 'partial'] as const;
const legs = {
  receive: 'Receive',
  ack: 'Acknowledgement',
  roundtrip: 'Round trip',
};
const grouping = ref<'operators' | 'groups' | 'relayers' | 'software'>(
  'operators'
);
const groups = {
  operators: 'Operator',
  groups: 'Memo',
  relayers: 'Wallet',
  software: 'Software',
};
const local = computed(() => report.value?.local);
const routes = computed(() => report.value?.paths || []);
const filtered = computed(() =>
  routes.value.filter(
    (p) => filter.value === 'all' || p.coverage === filter.value
  )
);
const board = computed(() => local.value?.[grouping.value] || []);
const stale = computed(
  () => report.value && now.value - report.value.generated > 600000
);
const count = (n?: number | null) => (n == null ? '—' : int(n));
watch(period, () => {
  report.value = undefined;
  filter.value = 'all';
});
watch(
  [period, revision],
  ([windowSize], _, cleanup) => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      if (signal.aborted) return;
      busy.value = true;
      try {
        const response = await fetch(
          '/ibc/stats' + (windowSize === '24h' ? '' : '/' + windowSize),
          {
            credentials: 'omit',
            redirect: 'error',
            cache: 'no-store',
            signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
          }
        );
        if (!response.ok) throw Error();
        const next = summarizeRelay(await response.json(), windowSize);
        if (!signal.aborted) {
          report.value = next;
          failed.value = false;
        }
      } catch {
        if (!signal.aborted) failed.value = true;
      } finally {
        if (!signal.aborted) {
          now.value = Date.now();
          busy.value = false;
        }
      }
    }
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 60000);
    cleanup(() => {
      controller.abort();
      clearInterval(timer);
    });
  },
  { immediate: true }
);
</script>

<template>
  <div class="verona-routes">
    <div class="toolbar">
      <div class="seg" role="group" aria-label="Relay window">
        <button
          v-for="(_, key) in windows"
          :key="key"
          :aria-pressed="period === key"
          @click="period = key"
        >
          {{ key }}
        </button>
      </div>
      <button class="btn" :disabled="busy" @click="revision++">
        {{ busy ? 'Updating…' : 'Refresh' }}
      </button>
      <span v-if="report" class="muted">
        Verona reader · {{ report.feed?.status || 'unavailable' }}
        <template v-if="report.feed?.height">
          · #{{ int(report.feed.height) }}</template
        >
        · {{ clock(report.generated) }}
      </span>
      <a class="portal" :href="portal">PFC IBC · Verona ↗</a>
    </div>
    <p v-if="failed" class="t-warn" role="status">
      {{
        report
          ? 'Refresh failed. Showing the previous report.'
          : 'Relay statistics unavailable. Try Refresh or open PFC IBC.'
      }}
    </p>
    <template v-if="report">
      <p v-if="stale || report.warnings.length" class="t-warn" role="status">
        {{ stale ? 'Report is over ten minutes old. ' : ''
        }}{{ report.warnings.join(' ') }}
      </p>
      <div class="cols cols-2">
        <section class="panel">
          <div class="panel-h">
            <h2>Packet flow</h2>
            <span class="meta"
              >Across {{ routes.length }} directional routes</span
            >
          </div>
          <div class="panel-b">
            <template v-if="routes.length">
              <div class="flow">
                <div>
                  Inbound<strong>{{ int(report.inbound) }}</strong>
                </div>
                <img src="/verona.svg" alt="Verona" width="48" />
                <div>
                  Outbound<strong>{{ int(report.outbound) }}</strong>
                </div>
              </div>
              <div
                v-if="report.inbound + report.outbound"
                class="packet-split"
                aria-hidden="true"
              >
                <i :style="{ flex: report.inbound }"></i
                ><i :style="{ flex: report.outbound }"></i>
              </div>
              <p class="muted">
                Includes packets seen by other chains. Verona’s reader can
                observe fewer events.
              </p>
            </template>
            <p v-else>No Verona routes reported in this window.</p>
          </div>
        </section>
        <section class="panel">
          <div class="panel-h">
            <h2>Observed on Verona</h2>
            <span class="meta"
              >Sent {{ count(local?.sent) }} · Timeouts
              {{ count(local?.timeouts) }}</span
            >
          </div>
          <div v-if="local" class="tscroll">
            <table class="tbl latency">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Count</th>
                  <th>Timed</th>
                  <th>P50</th>
                  <th>P95</th>
                  <th>Mean</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(label, key) in legs" :key="key">
                  <td>{{ label }}</td>
                  <td>{{ count(local[key].count) }}</td>
                  <td>{{ count(local[key].samples) }}</td>
                  <td>{{ duration(local[key].p50_ms) }}</td>
                  <td>{{ duration(local[key].p95_ms) }}</td>
                  <td>{{ duration(local[key].mean_ms) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else class="panel-b">No local reader data.</p>
          <p v-if="local" class="panel-f">
            Timed events have matching timestamps. P50 is the median and P95 is the 95th percentile.
          </p>
        </section>
      </div>
      <section class="panel routes">
        <div class="panel-h">
          <h2>Routes</h2>
          <div class="seg" role="group" aria-label="Route coverage">
            <button
              v-for="f in filters"
              :key="f"
              :aria-pressed="filter === f"
              @click="filter = f"
            >
              {{ f === 'all' ? 'All' : f === 'full' ? 'Full' : 'Partial' }}
              {{ routes.filter((p) => f === 'all' || p.coverage === f).length }}
            </button>
          </div>
        </div>
        <p v-if="!filtered.length" class="panel-b">
          No matching routes in this window.
        </p>
        <div class="tscroll" v-else>
          <table class="tbl">
            <thead>
              <tr>
                <th>Route and channels</th>
                <th>Packets</th>
                <th>Relayers</th>
                <th>Sent</th>
                <th>Received</th>
                <th>Acks</th>
                <th>Timeouts</th>
                <th>Receive P50</th>
                <th>Ack P50</th>
                <th>Trip P50</th>
                <th>Last event</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="p in filtered" :key="p.url">
                <td>
                  <a :href="p.url">{{ p.from }} → {{ p.to }} ↗</a>
                  <span class="muted">{{ p.channels }} · {{ p.coverage }}</span>
                  <small v-if="p.coverage === 'partial'">{{
                    p.observed_on?.join(', ')
                  }}</small>
                </td>
                <td data-label="Packets">{{ int(p.packets) }}</td>
                <td data-label="Relayers">{{ p.active_relayers || '—' }}</td>
                <td data-label="Sent">{{ count(p.sends) }}</td>
                <td data-label="Received">{{ count(p.receives) }}</td>
                <td data-label="Acks">{{ count(p.acks) }}</td>
                <td data-label="Timeouts">{{ count(p.expiries) }}</td>
                <td data-label="Receive P50">
                  {{ duration(p.receive.p50_ms) }}
                </td>
                <td data-label="Ack P50">{{ duration(p.ack.p50_ms) }}</td>
                <td data-label="Trip P50">
                  {{ duration(p.roundtrip.p50_ms) }}
                </td>
                <td data-label="Last event">{{ clock(p.last_seen_ms) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="panel-f">
          Full routes have readers at both ends. Partial routes monitor one
          side. P50 is the median. A dash means no observation, timing or
          attribution.
        </div>
      </section>
      <section v-if="local" class="panel">
        <div class="panel-h">
          <h2>Relayers</h2>
          <span class="meta"
            >{{ count(local.active_relayers) }} active ·
            {{ count(local.relayers?.length) }} signing wallets</span
          >
          <div class="seg" role="group" aria-label="Group relayers by">
            <button
              v-for="(name, key) in groups"
              :key="key"
              :aria-pressed="grouping === key"
              @click="grouping = key"
            >
              {{ name }}
            </button>
          </div>
        </div>
        <p v-if="!board.length" class="panel-b muted">
          No attributed relays on Verona in this window.
        </p>
        <div v-else class="tscroll">
          <table class="tbl">
            <thead>
              <tr>
                <th>{{ groups[grouping] }}</th>
                <th>Received</th>
                <th>Acknowledged</th>
                <th>Receive P50</th>
                <th>Ack P50</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, i) in board" :key="i">
                <td>
                  {{
                    row.name ||
                    row.signer ||
                    row.label ||
                    row.software ||
                    'Unknown'
                  }}
                </td>
                <td>{{ count(row.receive.count) }}</td>
                <td>{{ count(row.ack.count) }}</td>
                <td>{{ duration(row.receive.p50_ms) }}</td>
                <td>{{ duration(row.ack.p50_ms) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="board.length" class="panel-f">
          Software labels are estimates based on transaction memos.
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.toolbar,
.flow {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.toolbar {
  border-block: 1px solid hsl(var(--line));
  padding: 12px 0;
}
.portal {
  margin-left: auto;
}
.verona-routes > .panel,
.t-warn {
  margin-top: 14px;
}
.flow {
  justify-content: space-between;
  color: hsl(var(--text-2));
}
.flow div:last-child {
  text-align: right;
}
.flow strong {
  display: block;
  font: 600 38px/1.15 var(--serif);
  color: hsl(var(--text));
}
.packet-split {
  display: flex;
  gap: 2px;
  height: 9px;
  margin: 12px 0 16px;
}
.packet-split i:first-child {
  background: hsl(var(--accent-line));
}
.packet-split i:last-child {
  background: #bb8735;
}
.tbl td,
.tbl th {
  padding: 10px;
  white-space: nowrap;
}
.routes td:first-child span {
  display: block;
  font-size: 12px;
}
@media (max-width: 1050px) {
  .cols-2 {
    grid-template-columns: minmax(0, 1fr);
  }
  .routes thead {
    position: absolute;
    clip-path: inset(50%);
  }
  .routes table,
  .routes tbody {
    display: block;
  }
  .routes tbody tr {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
    padding: 14px;
    border-bottom: 1px solid hsl(var(--line));
  }
  .routes tbody td {
    border: 0;
    padding: 0;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .routes tbody td:first-child,
  .routes tbody td:last-child {
    grid-column: 1/-1;
  }
  .routes td[data-label]::before {
    content: attr(data-label);
    display: block;
    font-size: 11px;
    color: hsl(var(--text-3));
  }
}
@media (max-width: 600px) {
  .portal {
    margin-left: 0;
  }
  .latency td,
  .latency th {
    font-size: 11px;
    padding: 8px 4px;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .latency {
    table-layout: fixed;
  }
  .latency td:first-child,
  .latency th:first-child {
    width: 30%;
  }
}
</style>
