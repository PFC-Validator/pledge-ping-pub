<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { edition } from '@/libs/edition';
import { useRoute } from 'vue-router';
import DaoBallots from '@/components/DaoBallots.vue';
import { useBaseStore, useBlockchain, useWalletStore, useVote } from '@/stores';
import { factory, readDirectory, votingCode, type Multisig } from '@/libs/daoDirectory';
import { clock, int, short } from '@/libs/format';
import PageHead from '@/components/PageHead.vue';

const props = defineProps<{ chain: string }>();
const route = useRoute();
const blockchain = useBlockchain();
const base = useBaseStore();
const wallet = useWalletStore();
const vote = useVote();
const signing = computed(() => !!vote.ballot && vote.busy && vote.open);
const address = computed(() => wallet.connectedWallet?.wallet === 'keplr' ? wallet.currentAddress : '');
const mine = ref(false);
const member = (row: Multisig) => !!address.value && row.members?.some(m => m.addr === address.value && m.weight > 0);
watch(address, () => { mine.value = false; });
const reload = ref(0);
const busy = ref(true);
const missing = ref(0);
const rows = ref<Multisig[]>([]);
const times = ref<Record<number, number>>({});
const expanded = ref('');
const search = ref('');
const filter = ref<'Multisigs' | 'Active · 30d' | 'All CW4 groups'>('Multisigs');
const filters = ['Multisigs', 'Active · 30d', 'All CW4 groups'] as const;
const head = computed(() => Date.parse(base.latest?.block?.header?.time || ''));

watch([() => props.chain, () => blockchain.endpoint.address, reload], async (_, previous, cleanup) => {
  const controller = new AbortController();
  cleanup(() => controller.abort());
  if (previous?.[0] !== props.chain) {
    search.value = typeof route.query.dao === 'string' ? route.query.dao : '';
    if (search.value) filter.value = 'All CW4 groups';
  }
  expanded.value = search.value;
  rows.value = [];
  times.value = {};
  missing.value = 0;
  busy.value = true;
  const endpoint = blockchain.endpoint.address;
  if (!endpoint) return;
  const node = blockchain.node;
  const requested = new Set<number>();
  try {
    const skipped = await readDirectory(endpoint, controller.signal, async (row) => {
      rows.value.push(row);
      const height = row.latest?.start_height;
      if (!height || !Number.isSafeInteger(height) || height < 1 || requested.has(height)) return;
      requested.add(height);
      const time = await node.time(height).catch(() => NaN);
      if (!controller.signal.aborted) times.value[height] = time;
    });
    if (!controller.signal.aborted) missing.value = skipped;
  } catch {
    if (!controller.signal.aborted) missing.value++;
  } finally {
    if (!controller.signal.aborted) busy.value = false;
  }
}, { immediate: true });

const voters = (row: Multisig) => row.members?.filter((m) => m.weight > 0);
const total = (row: Multisig) => row.members?.reduce((sum, member) => sum + member.weight, 0) || 0;
const multi = (row: Multisig) => (voters(row)?.length || 0) >= 2;
const date = (row: Multisig) => row.latest ? times.value[row.latest.start_height] : NaN;
function active(row: Multisig) {
  const age = head.value - date(row);
  return multi(row) && row.state === 'Operational' && age >= 0 && age <= 30 * 86400000;
}
// A later block already older than the window proves a pruned proposal is old too.
const beforeWindow = computed(() => Math.max(0, ...Object.entries(times.value)
  .filter(([, time]) => head.value - time > 30 * 86400000).map(([height]) => Number(height))));
const incomplete = computed(() => rows.value.filter((r) =>
  r.partial || !r.members || (r.latest && !date(r) && r.latest.start_height > beforeWindow.value) || r.state === 'Unknown').length);
const unavailable = computed(() => !busy.value && missing.value > 0 && !rows.value.length);
const counts = computed(() => ({
  Multisigs: rows.value.filter(multi).length,
  'Active · 30d': rows.value.filter(active).length,
  'All CW4 groups': rows.value.length,
}));
const visible = computed(() => {
  const term = search.value.toLowerCase().trim();
  return rows.value.filter((r) => {
    if (mine.value && !member(r)) return false;
    if (filter.value === 'Multisigs' && !multi(r)) return false;
    if (filter.value === 'Active · 30d' && !active(r)) return false;
    return [r.name, r.address, r.voting, r.group, ...(r.members || []).map((m) => m.addr)]
      .some((s) => s?.toLowerCase().includes(term));
  }).sort((a, b) => (b.latest?.start_height || 0) - (a.latest?.start_height || 0) || a.name.localeCompare(b.name));
});
</script>

<route>
{ meta: { i18n: 'dao-dao' } }
</route>

<template>
  <div>
    <PageHead page="DAO DAO multisigs" sub="Latest proposals and voting power. The multisig view shows groups with at least two voters.">
      <template #actions>
        <button type="button" class="btn" :disabled="busy || signing" @click="reload++">{{ busy ? 'Reading…' : 'Refresh' }}</button>
      </template>
    </PageHead>
    <div class="cols">
      <section class="panel">
        <div class="panel-h filters">
          <div class="seg" role="group" aria-label="Filter groups">
            <button v-for="option in filters" :key="option" :disabled="signing" type="button" :aria-pressed="filter === option" @click="filter = option">
              {{ option }} <span class="count">{{ busy ? '…' : unavailable || (option === 'Active · 30d' && !head) ? '—' : counts[option] }}</span>
            </button>
          </div>
          <label v-if="address"><input v-model="mine" :disabled="signing" type="checkbox" /> My groups</label>
          <input v-model="search" :disabled="signing" class="input" type="search" aria-label="Find a DAO or member" placeholder="DAO name, core or member address" />
        </div>
        <div class="panel-b dim definition">
          Active groups are unpaused multisigs with an enabled proposal module and a proposal started in the past 30 days.
          Choose All CW4 groups to include single voters.
        </div>
        <div v-if="unavailable" class="panel-b" role="status">
          {{ blockchain.awaitingLaunch ? 'Launch pending. The directory will be available when this lane starts serving contract data.' : 'Directory unavailable. The chain did not return the DAO contracts.' }}
        </div>
        <div v-else-if="!busy && (missing || incomplete || !head)" class="panel-b" role="status">
          <template v-if="edition.rehearsal">Dates may be missing for proposals that predate this testnet. Only verified dates count toward recent activity.</template>
          <template v-else>Some chain data is unavailable. Counts may be incomplete.</template>
          <button class="btn btn-sm" :disabled="signing" @click="reload++">Retry</button>
        </div>
        <div v-if="!visible.length && !unavailable" class="panel-b" role="status">
          {{ busy ? 'Checking DAO cores and voting groups…' : missing ? 'No matching groups verified yet.' : 'No groups match this view.' }}
        </div>
        <div v-else-if="visible.length" class="tscroll">
          <table class="tbl directory">
            <thead>
              <tr><th>DAO / Core</th><th>Voting power</th><th>Latest proposal</th><th>Started · UTC</th><th class="r">Details</th></tr>
            </thead>
            <tbody>
              <template v-for="row in visible" :key="row.address">
                <tr class="summary">
                  <td>
                    <RouterLink class="name" :to="`/${chain}/account/${row.address}`">{{ row.name || 'Unnamed DAO' }}</RouterLink>
                    <RouterLink class="id minor" :title="row.address" :to="`/${chain}/account/${row.address}#contract-usage`">{{ short(row.address) }}</RouterLink>
                    <span v-if="row.state !== 'Operational'" class="chip chip--warn">{{ row.state }}</span>
                  </td>
                  <td>
                    <template v-if="row.members">
                      {{ voters(row)?.length }} {{ voters(row)?.length === 1 ? 'voter' : 'voters' }}
                      <div class="weights" aria-hidden="true">
                        <span v-for="m in voters(row)" :key="m.addr" :style="{ flexGrow: m.weight }" :title="m.addr + ' · ' + m.weight" />
                      </div>
                    </template>
                    <span v-else>Unavailable</span>
                  </td>
                  <td>
                    <template v-if="row.latest">
                      <span class="subject">{{ row.latest.title }}</span>
                      <RouterLink class="id" :to="`/${chain}/account/${row.latest.module}#contract-usage`">{{ row.latest.id }}</RouterLink>
                      <span class="chip" :class="{ 'chip--live': row.latest.status === 'open' }">{{ row.latest.status }}</span>
                    </template>
                    <span v-else-if="!row.partial" class="dim">No proposals</span>
                    <span v-if="row.partial" class="dim">Partial data</span>
                  </td>
                  <td>
                    <template v-if="row.latest">
                      <span v-if="date(row)" :title="clock(date(row))">{{ clock(date(row)).slice(0, 10) }}</span>
                      <span v-else-if="row.latest.start_height <= beforeWindow" class="dim">Over 30 days</span>
                      <span v-else class="dim">{{ busy ? 'Reading…' : 'Date unavailable' }}</span>
                      <RouterLink class="id minor" :to="`/${chain}/block/${row.latest.start_height}`">{{ int(row.latest.start_height) }}</RouterLink>
                    </template>
                    <span v-else>—</span>
                  </td>
                  <td class="r">
                    <button type="button" class="btn btn-sm" :disabled="signing" :aria-expanded="expanded === row.address" @click="expanded = expanded === row.address ? '' : row.address">
                      {{ expanded === row.address ? 'Hide' : member(row) ? 'Proposals' : 'Inspect' }}
                    </button>
                  </td>
                </tr>
                <tr v-if="expanded === row.address">
                  <td colspan="5" class="details">
                    <div class="links">
                      <strong>{{ row.name }}</strong>
                      <RouterLink class="core" :to="`/${chain}/account/${row.address}`">{{ row.address }}</RouterLink>
                      <RouterLink :to="`/${chain}/account/${row.address}#contract-usage`">Contract usage</RouterLink>
                      <RouterLink :to="`/${chain}/account/${row.voting}`">Voting module</RouterLink>
                      <RouterLink v-if="row.group" :to="`/${chain}/account/${row.group}`">CW4 group</RouterLink>
                    </div>
                    <DaoBallots v-if="member(row) && row.state === 'Operational'"
                      :key="chain + row.address + address" :chain="chain" :row="row" :voter="address" />
                    <p v-else-if="!address" class="dim">Connect your wallet to view your groups and voting power.</p>
                    <p v-else-if="row.members && !member(row)" class="dim">The connected wallet has no voting weight in this group.</p>
                    <div v-if="row.members?.length">
                      <div v-for="member in row.members" :key="member.addr" class="member">
                        <span v-if="member.addr === address" class="chip chip--live">You</span>
                        <RouterLink class="id" :to="`/${chain}/account/${member.addr}`">{{ member.addr }}</RouterLink>
                        <span class="mono">{{ int(member.weight) }} weight</span>
                        <strong>{{ total(row) ? (100 * member.weight / total(row)).toFixed(1) + '%' : '—' }}</strong>
                      </div>
                    </div>
                    <p v-else>{{ row.members ? 'No members' : 'Membership unavailable' }}</p>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
        <div class="panel-f">
          <span>Discovery uses the <RouterLink :to="`/${chain}/account/${factory}`">Terra factory</RouterLink> and
            <RouterLink :to="`/${chain}/cosmwasm/${votingCode}`">voting code #{{ votingCode }}</RouterLink>.
            Other deployments may be missing. Proposals come from enabled modules.</span>
          <span v-if="!busy && !unavailable">{{ visible.length }} shown</span>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.filters { flex-wrap: wrap; gap: 10px; }
.filters input[type="search"] { width: 280px; max-width: 100%; }
.core { font-family: var(--mono); overflow-wrap: anywhere; min-width: 0; }
.definition { font-size: var(--fs-12); }
.directory { table-layout: fixed; }
th:nth-child(1) { width: 27%; }
th:nth-child(2) { width: 16%; }
th:nth-child(4) { width: 15%; }
th:last-child { width: 100px; }
.name, .subject, .minor { display: block; overflow-wrap: anywhere; }
.name { font-weight: 600; }
.minor { font-size: var(--fs-12); margin-top: 3px; }
.chip { margin: 4px 0 0 6px; }
.weights { display: flex; max-width: 114px; height: 7px; margin-top: 6px; background: hsl(var(--line)); }
.weights span { background: hsl(var(--live)); border-right: 2px solid hsl(var(--panel)); }
.weights span:nth-child(even) { opacity: .65; }
.details { background: var(--row-hover); }
.links, .member { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; padding: 6px 0; }
.member { border-top: 1px solid var(--hairline); }
.member a { flex: 1; overflow-wrap: anywhere; white-space: normal; }
.member strong { min-width: 62px; text-align: right; }
@media (max-width: 820px) {
  .filters input[type="search"] { width: 100%; }
  .filters .seg { flex-wrap: wrap; }
  .directory, tbody, tr, td { display: block; }
  thead { position: absolute; clip-path: inset(50%); }
  .directory .summary { display: grid; grid-template-columns: minmax(0, 1fr) auto; padding: 10px 14px; border-top: 1px solid var(--hairline); }
  .directory .summary td { border: none; padding: 5px 0; }
  .summary td:nth-child(2) { grid-row: 1; grid-column: 2; min-width: 90px; }
  .summary td:nth-child(3) { grid-column: 1 / -1; }
  .member a { flex-basis: 100%; }
}
</style>
