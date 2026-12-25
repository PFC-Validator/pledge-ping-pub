<script setup lang="ts">
import { computed, shallowRef, ref, watch, onUnmounted } from 'vue';
import { useRoute } from 'vue-router';
import PageHead from '@/components/PageHead.vue';
import VotingPower from '@/components/VotingPower.vue';
import RelayMetrics from '@/components/RelayMetrics.vue';
import VeronaIBC from '@/components/VeronaIBC.vue';
import VeronaAccounts from '@/components/VeronaAccounts.vue';
import { snapshot, extend, short, units } from '@/libs/veronaReader';
import { summarize } from '@/libs/veronaActivity';
import { int } from '@/libs/format';

const route = useRoute();
const tabs = {
  adoption: 'Adoption',
  accounts: 'Meta-accounts',
  sponsors: 'Gas sponsorship',
  ibc: 'IBC operations',
  power: 'Voting power',
};
const view = computed(() =>
  Object.hasOwn(tabs, String(route.query.view)) ? String(route.query.view) : 'adoption'
);
const days = ref(1);
const windowData = shallowRef<Awaited<ReturnType<typeof snapshot>>>();
const loading = ref(false),
  failed = ref(false),
  refresh = ref(0);
let current: AbortController | undefined;
async function load(more = false) {
  current?.abort();
  const { signal } = (current = new AbortController());
  loading.value = true;
  failed.value = false;
  if (!more) windowData.value = undefined;
  try {
    const page = await extend(
      more && windowData.value ? windowData.value : await snapshot(days.value, signal),
      signal
    );
    if (!signal.aborted) windowData.value = page;
  } catch {
    if (!signal.aborted) failed.value = true;
  } finally {
    if (!signal.aborted) loading.value = false;
  }
}
watch(days, () => load());
watch(
  view,
  () => {
    if (view.value !== 'power' && !windowData.value && !loading.value) load();
  },
  { immediate: true }
);
onUnmounted(() => current?.abort());
const rows = computed(() => windowData.value?.rows || []);
const stats = computed(() => summarize(rows.value));
const paid = computed(() => stats.value.sponsors.reduce((n, [, s]) => n + s.paid, 0));
const spent = computed(() => stats.value.sponsors.reduce((n, [, s]) => n + s.spent, 0n));
const peak = computed(() => Math.max(1, ...stats.value.days.map(([, d]) => d.txs)));
const selected = ref('');
const recipients = computed(() => stats.value.sponsors.find(([addr]) => addr === selected.value)?.[1].grants);
const charges = computed(() =>
  rows.value
    .flatMap((t) => t.fees.map((f) => ({ ...f, hash: t.hash, day: t.day })))
    .filter((f) => !selected.value || f.sponsor === selected.value)
);
watch(windowData, () => (selected.value = ''));
</script>
<route>{meta:{i18n:'insights'}}</route>
<template>
  <div v-if="route.params.chain === 'verona'" class="insights">
    <PageHead page="Insights" sub="Xion mainnet · Read-only">
      <template #actions>
        <div v-if="view !== 'power'" class="seg" role="group" aria-label="Archive window">
          <button v-for="n in [1, 7, 30]" :key="n" :aria-pressed="days === n" @click="days = n">
            {{ n === 1 ? '24h' : n + 'd' }}
          </button>
        </div>
        <button
          class="btn"
          @click="
            refresh++;
            if (view !== 'power') load();
          "
        >
          Refresh
        </button>
      </template>
    </PageHead>
    <nav aria-label="Verona insights" class="insight-tabs">
      <RouterLink
        v-for="(label, key) in tabs"
        :key="key"
        :aria-current="view === key ? 'page' : undefined"
        :to="{ query: { view: key } }"
        >{{ label }}</RouterLink
      >
    </nav>
    <VotingPower v-if="view === 'power'" :key="refresh" />
    <template v-else>
      <RelayMetrics v-if="view === 'ibc'" chain="xion-mainnet-1" :key="refresh" />
      <div class="note" role="status">
        <span v-if="loading">Reading committed transactions…</span>
        <span v-if="failed" class="t-warn"
          >The archive did not return this page.
          <button class="underline" @click="load(!!windowData)">Retry</button></span
        >
        <template v-if="windowData">
          <span
            >{{ int(rows.length) }} transactions · through #{{ int(windowData.last) }} ·
            {{ windowData.end.slice(0, 16).replace('T', ' ') }} UTC</span
          >
          <span v-if="windowData.partial" class="t-warn"
            >Partial window ·
            {{ windowData.gaps ? 'gaps in coverage' : 'history begins at #' + int(windowData.first) }}</span
          >
          <span v-if="windowData.before" class="t-warn"
            >Totals cover loaded rows only.
            <button :disabled="loading" class="underline" @click="load(true)">
              Load earlier transactions
            </button></span
          >
        </template>
      </div>
      <VeronaAccounts
        v-if="view === 'accounts'"
        :registrations="stats.registrations"
        :ready="!!windowData"
        :key="refresh"
      />
      <VeronaIBC
        v-else-if="view === 'ibc'"
        :packets="stats.packets"
        :relayers="stats.relayers"
        :ready="!!windowData"
        :key="refresh"
      />
      <template v-else-if="windowData">
        <dl class="readout" v-if="view === 'adoption'">
          <div>
            <dt>Meta-accounts created</dt>
            <dd>{{ int(stats.registrations.length) }}</dd>
          </div>
          <div>
            <dt>Active addresses</dt>
            <dd>{{ int(stats.active) }}</dd>
          </div>
          <div>
            <dt>Active on multiple days</dt>
            <dd>{{ stats.days.length > 1 ? int(stats.returning) : '—' }}</dd>
          </div>
          <div>
            <dt>Sponsored transactions</dt>
            <dd>{{ int(paid) }}</dd>
          </div>
        </dl>
        <dl v-else class="readout">
          <div>
            <dt>Paying sponsors</dt>
            <dd>{{ stats.sponsors.filter(([, s]) => s.paid).length }}</dd>
          </div>
          <div>
            <dt>Sponsored transactions</dt>
            <dd>{{ int(paid) }}</dd>
          </div>
          <div>
            <dt>Fees paid · VERONA</dt>
            <dd>{{ units(spent) }}</dd>
          </div>
        </dl>
        <div class="cols">
          <section v-if="view === 'sponsors'" class="panel">
            <div class="panel-h">
              <h2>Fee sponsors</h2>
              <button v-if="selected" class="underline" @click="selected = ''">Show all</button>
            </div>
            <div class="tscroll">
              <table class="tbl">
                <thead>
                  <tr>
                    <th>Filter by sponsor</th>
                    <th>Grant recipients</th>
                    <th>Fee beneficiaries</th>
                    <th>Transactions</th>
                    <th>VERONA paid</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="[addr, s] in stats.sponsors" :key="addr">
                    <td>
                      <button
                        class="underline mono"
                        :aria-pressed="selected === addr"
                        :title="addr"
                        @click="selected = selected === addr ? '' : addr"
                      >
                        {{ short(addr) }}
                      </button>
                    </td>
                    <td>{{ s.grants.size }}</td>
                    <td>{{ s.users.size }}</td>
                    <td>{{ int(s.paid) }}</td>
                    <td>{{ units(s.spent) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p class="panel-b muted">
              {{
                stats.sponsors.length
                  ? 'Select a sponsor to inspect grant recipients and charges. Recipients count unique addresses granted an allowance in this window. Fees count actual fee-grant use, including fees on failed executions.'
                  : 'No fee grants or sponsored fees observed.'
              }}
            </p>
          </section>
          <section class="panel" v-if="view === 'sponsors' && selected">
            <div class="panel-h">
              <h2>Grant recipients · {{ short(selected) }}</h2>
              <RouterLink :to="'/verona/account/' + selected">Sponsor account</RouterLink>
            </div>
            <div class="panel-b recipients scroll-y">
              <RouterLink
                v-for="user in recipients"
                :key="user"
                :to="{ query: { view: 'accounts', address: user } }"
                :title="user"
                >{{ short(user) }}</RouterLink
              ><span v-if="!recipients?.size">No new grants observed for this sponsor.</span>
            </div>
          </section>
          <section class="panel">
            <div class="panel-h">
              <h2>Daily activity</h2>
              <span class="meta">UTC · all sponsors</span>
            </div>
            <div class="tscroll">
              <table class="tbl">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Transactions</th>
                    <th>Active</th>
                    <th>Created</th>
                    <th>Sponsored</th>
                    <th>Fees sponsored · VERONA</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="[date, d] in stats.days" :key="date">
                    <td>{{ date }}</td>
                    <td>
                      <span class="bar"><i :style="{ width: (100 * d.txs) / peak + '%' }"></i></span
                      >{{ int(d.txs) }}
                    </td>
                    <td>{{ int(d.active.size) }}</td>
                    <td>{{ d.newAccounts }}</td>
                    <td>{{ d.sponsored }}</td>
                    <td>{{ units(d.spent) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p class="panel-b muted">
              Active addresses signed or sent a message. Only days with transactions appear. The first and last
              days can be incomplete.
            </p>
          </section>
          <section v-if="view === 'adoption'" class="panel">
            <div class="panel-h">
              <h2>Most used contracts</h2>
              <span class="meta">Successful executions</span>
            </div>
            <div v-if="stats.contracts.length" class="tscroll">
              <table class="tbl">
                <thead>
                  <tr>
                    <th>Contract</th>
                    <th>Calls</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="[addr, count] in stats.contracts.slice(0, 20)" :key="addr">
                    <td>
                      <RouterLink class="mono" :to="'/verona/account/' + addr">{{ addr }}</RouterLink>
                    </td>
                    <td>{{ int(count) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p class="panel-b" v-else>No contract calls observed.</p>
          </section>
          <section v-else class="panel">
            <div class="panel-h">
              <h2>Recent charges</h2>
              <span class="meta">{{ selected ? short(selected) : 'All sponsors' }} · latest 100</span>
            </div>
            <div class="tscroll scroll-y">
              <table class="tbl">
                <thead>
                  <tr>
                    <th>UTC</th>
                    <th>Sponsor</th>
                    <th>Sponsored account</th>
                    <th>VERONA</th>
                    <th>Transaction</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="c in charges.slice(0, 100)" :key="c.hash">
                    <td>{{ c.day }}</td>
                    <td>
                      <RouterLink :to="'/verona/account/' + c.sponsor">{{ short(c.sponsor) }}</RouterLink>
                    </td>
                    <td>
                      <RouterLink :to="{ query: { view: 'accounts', address: c.user } }">{{
                        short(c.user)
                      }}</RouterLink>
                    </td>
                    <td>{{ units(c.amount) }}</td>
                    <td>
                      <RouterLink :to="'/verona/tx/' + c.hash">{{ short(c.hash) }}</RouterLink>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-if="!charges.length" class="panel-b">No charges observed.</p>
          </section>
        </div>
      </template>
    </template>
  </div>
</template>
<style>
.insights .insight-tabs,
.insights .note {
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem 1.3rem;
  align-items: center;
  margin-bottom: 1rem;
}
.insights .insight-tabs {
  border-bottom: 1px solid hsl(var(--line));
}
.insights .insight-tabs a {
  padding: 0.55rem 0;
  color: inherit;
}
.insights .insight-tabs [aria-current] {
  border-bottom: 2px solid hsl(var(--sea));
  color: hsl(var(--sea));
}
.insights .bar {
  display: inline-block;
  width: 7rem;
  background: hsl(var(--line));
  height: 0.55rem;
  margin-right: 0.7rem;
  border-radius: 3px;
  overflow: hidden;
}
.insights .bar i {
  display: block;
  background: hsl(var(--sea));
  height: 100%;
}
.insights .note,
.insights .muted {
  font-size: 0.82rem;
}
.insights .panel-b {
  overflow-wrap: anywhere;
}
.insights .tbl td {
  font-variant-numeric: tabular-nums;
}
.insights .note button,
.insights button[aria-pressed='true'].underline {
  color: hsl(var(--sea));
}
.insights .scroll-y {
  max-height: 29rem;
  overflow: auto;
}
.insights .panel-h {
  flex-wrap: wrap;
  gap: 0.5rem;
}
.insights .recipients {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(155px, 1fr));
  gap: 0.6rem;
}
.insights .readout {
  margin-bottom: 1rem;
}
@media (max-width: 700px) {
  .insights .readout > div:last-child:nth-child(odd) {
    grid-column: 1/-1;
  }
  .insights .insight-tabs {
    gap: 0.2rem 1rem;
  }
}
</style>
