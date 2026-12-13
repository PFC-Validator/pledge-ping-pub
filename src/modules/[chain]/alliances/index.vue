<script setup lang="ts">
import { computed, ref, watch, defineAsyncComponent } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { edition } from '@/libs/edition';
import AppVoteImpact from '@/components/AppVoteImpact.vue';
import PageHead from '@/components/PageHead.vue';
import TokenFace from '@/components/TokenFace.vue';
import { useBlockchain, useTokens } from '@/stores';
import { clock, int, percent, short } from '@/libs/format';
import { pairOf, type Token } from '@/libs/tokens';
import {
  allianceReader,
  rewardsByApp,
  appVoteImpact,
  projectionRate,
  sample,
  type Projection,
  type Exit,
  type Group,
} from '@/libs/alliances';

const AllianceLiquidity = defineAsyncComponent(() => import('@/components/AllianceLiquidity.vue'));
const props = defineProps<{ chain: string }>();
const blockchain = useBlockchain();
const tokens = useTokens();
const reload = ref(0);
const loading = ref(true);
const error = ref('');
const groups = ref<Group[]>([]);
const selected = ref('');
const route = useRoute();
const router = useRouter();
const modes = ['Group flow', 'By app', 'All destinations', 'Liquidity'] as const;
const views = computed(() => edition.edition === 'phoenix' && props.chain === 'terra' ? modes : modes.slice(0, 3));
const standardView = ref<(typeof modes)[number]>('Group flow');
const liquidity = computed(() => views.value.includes('Liquidity') && route.query.view === 'liquidity');
const view = computed({
  get: () => liquidity.value ? 'Liquidity' : standardView.value,
  set(mode: (typeof modes)[number]) {
    if (mode !== 'Liquidity') standardView.value = mode;
    if (liquidity.value !== (mode === 'Liquidity')) {
      void router.push({ query: { ...route.query, view: mode === 'Liquidity' ? 'liquidity' : undefined } });
    }
  },
});
const selectedApp = ref('');
const annual = ref(true);
const compareApps = ref(false);
const comparing = computed(() => view.value === 'By app' && compareApps.value);
const horizons: Projection[] = ['Per block', '7 days', '12 months'];
const voteRange = ref<Projection>('7 days');
const preview = ref(false);
const pace = ref<Awaited<ReturnType<typeof sample>>>();
const timestamp = ref('');
interface Destination {
  tokens: Token[];
  app?: string;
  address?: string;
}
const destinations = ref<Record<string, Destination>>({});
function venue(exit: Exit) {
  if (exit.app) return exit.app;
  const dest = destinations.value[exit.id];
  return dest ? dest.app || 'Unknown app' : 'Looking up app…';
}
const impact = computed(() => appVoteImpact(groups.value, destinations.value));
const apps = computed(() => rewardsByApp(groups.value, destinations.value));
const activeApp = computed(() => apps.value.rows.find((row) => row.app === selectedApp.value) ?? apps.value.rows[0]);
const funded = computed(() => groups.value.filter((g) => g.share > 0));
const poolAddress = (exit: Exit) => destinations.value[exit.id]?.address || target(exit);
const current = computed(() => groups.value.find((g) => g.denom === selected.value) || groups.value[0]);
const next = computed(() => (preview.value ? current.value?.preview : undefined));
const shown = computed(() => next.value?.exits ?? current.value?.exits ?? []);
const share = computed(() => groups.value.reduce((sum, g) => sum + g.share, 0));
const account = (addr: string) => '/' + props.chain + '/account/' + addr;
const target = (exit: Exit) => pairOf(exit.id) || (exit.id.startsWith('terra1') ? exit.id : '');
const paxg = 'ibc/0EF5630576C66968EF0787868CF09FD866FAD131BC148D24A148358A85F0EB62';
const symbols = (id: string) => destinations.value[id]?.tokens.map((t) => (t.ref === paxg ? 'PAXG' : t.symbol)).join(' / ');
function label(exit: Exit) {
  if (exit.label) return exit.label;
  const pair = symbols(exit.id);
  if (!pair) return short(exit.id);
  const duplicate = Object.keys(destinations.value).some(
    (key) => key !== exit.id && symbols(key) === pair && destinations.value[key].app === destinations.value[exit.id].app,
  );
  return duplicate ? pair + ' · ' + exit.id.slice(-5) : pair;
}

async function resolveDestination(
  reader: ReturnType<typeof allianceReader>,
  id: string,
  signal: AbortSignal,
): Promise<Destination> {
  const nativePair = pairOf(id);
  const dest = await reader.destination(id, nativePair).catch(() => undefined);
  signal.throwIfAborted();
  if (dest?.assets?.length) {
    const sides = await Promise.all(dest.assets.map((a, i) => tokens.sideToken(a, i, dest.address).catch(() => undefined)));
    return { app: dest.app, address: dest.address, tokens: sides.every((t): t is Token => !!t) ? sides : [] };
  }
  const sides = nativePair
    ? await tokens.poolSides(id)
    : [await (id.startsWith('terra1') ? tokens.cw20(id) : tokens.describe(id))];
  return { app: dest?.app, address: dest?.address, tokens: sides };
}

watch(
  [() => props.chain, () => blockchain.endpoint.address, reload, liquidity],
  async (_, previous, cleanup) => {
    const controller = new AbortController();
    cleanup(() => controller.abort());
    const { signal } = controller;
    if (previous?.[0] !== props.chain) selected.value = '';
    preview.value = false;
    destinations.value = {};
    groups.value = [];
    pace.value = undefined;
    timestamp.value = '';
    error.value = '';
    loading.value = true;
    if (liquidity.value || !blockchain.endpoint.address) return;
    const reader = allianceReader(blockchain.endpoint.address, signal);
    const node = blockchain.node;
    try {
      const head = (await node.block().catch(() => undefined))?.block.header;
      if (signal.aborted) return;
      timestamp.value = head?.time || '';
      const time = Date.parse(timestamp.value);
      if (head)
        sample(node, Number(head.height), time, signal)
          .then((result) => {
            if (!signal.aborted) pace.value = result;
          })
          .catch(() => {});
      const rows = await reader.list(Number.isFinite(time) ? time : Date.now());
      if (signal.aborted) return;
      await reader.routes(rows);
      if (signal.aborted) return;
      groups.value = rows;
      // Resolve only visible pools. A cold visit to one group need not query every LP on the chain.
      const requested = new Set<string>();
      const queue: string[] = [];
      let running = 0;
      async function worker() {
        running++;
        while (queue.length && !signal.aborted) {
          const id = queue.shift()!;
          const dest = await resolveDestination(reader, id, signal).catch(() => ({ tokens: [] }));
          if (!signal.aborted) destinations.value[id] = dest;
        }
        running--;
      }
      const stop = watch(
        [view, shown, comparing],
        () => {
          const visible =
            view.value === 'Group flow'
              ? shown.value
              : rows.flatMap((g) => (comparing.value && g.share && g.preview ? [...g.exits, ...g.preview.exits] : g.exits));
          for (const exit of visible) {
            if (exit.app || requested.has(exit.id)) continue;
            requested.add(exit.id);
            queue.push(exit.id);
          }
          while (running < 4 && queue.length && !signal.aborted) void worker();
        },
        { immediate: true },
      );
      signal.addEventListener('abort', stop, { once: true });
    } catch {
      if (!signal.aborted) error.value = 'Alliance data is unavailable from this endpoint.';
    } finally {
      if (!signal.aborted) loading.value = false;
    }
  },
  { immediate: true },
);

function amount(fraction: number, yearly = annual.value) {
  if (!fraction) return '0';
  const rate = yearly ? pace.value?.year : pace.value?.block;
  if (!Number.isFinite(rate)) return '—';
  const value = fraction * Number(rate);
  return yearly ? int(Math.round(value)) : value.toFixed(4);
}
const colors = ['#53d9b0', '#68b6f2', '#f8b36c', '#b5a1f8', '#eb8da5', '#bbcf78', '#76cfdc'];
const color = (i: number) => colors[i % colors.length];
const groupColor = (group: Group) => color(groups.value.indexOf(group));
const ranked = computed(() =>
  groups.value
    .flatMap((group) =>
      group.exits.map((exit) => ({
        group,
        exit,
        fraction: group.share * exit.share,
      })),
    )
    .sort((a, b) => b.fraction - a.fraction),
);

// Source thickness is proportional to the staking split. Each strip terminates at its labelled row.
const curves = computed(() => {
  const rows = shown.value;
  const height = Math.max(rows.length, 3) * 60;
  const scale = Math.min(120, 52 / (rows[0]?.share || 1));
  let start = (height - scale) / 2;
  return rows.map((row, i) => {
    const y = start;
    const width = row.share * scale;
    start += width;
    const middle = ((i + 0.5) * height) / rows.length;
    const end = width;
    return (
      'M0 ' +
      y +
      ' C74 ' +
      y +
      ' 84 ' +
      (middle - end / 2) +
      ' 160 ' +
      (middle - end / 2) +
      ' v' +
      end +
      ' C84 ' +
      (middle + end / 2) +
      ' 74 ' +
      start +
      ' 0 ' +
      start +
      'Z'
    );
  });
});
const hover = ref(-1);
function choose(group: Group) {
  const showVotes = comparing.value && !!group.preview;
  const returnToDetail = view.value !== 'Group flow' || window.matchMedia('(max-width:990px)').matches;
  selected.value = group.denom;
  preview.value = showVotes;
  if (returnToDetail) requestAnimationFrame(() => window.scrollTo({ top: 0 }));
  view.value = 'Group flow';
  hover.value = -1;
}
</script>

<route>
{ meta: { i18n: 'alliances' } }
</route>

<template>
  <div class="alliances">
    <PageHead page="Alliances" :sub="liquidity ? 'Liquidity and rewards across Terra Liquidity Alliance pools.' : 'Projected LUNA rewards at today’s rate and current allocations.'">
      <template #actions>
        <div class="seg modes" role="group" aria-label="View">
          <button
            v-for="mode in views"
            :key="mode"
            :aria-pressed="view === mode"
            @click="
              view = mode;
              preview = false;
            "
          >
            {{ mode }}
          </button>
        </div>
        <button class="btn btn-sm" :disabled="loading && !liquidity" @click="reload++">Refresh</button>
      </template>
    </PageHead>
    <AllianceLiquidity v-if="liquidity" :reload="reload" />
    <p v-else-if="!current" class="panel panel-b" role="status">
      {{ loading ? 'Reading Alliance weights and contracts…' : error || 'No alliances on this chain.' }}
    </p>
    <template v-else>
      <div class="summary">
        <div>
          <strong>{{ percent(share) }}</strong> of staking rewards fund alliances
        </div>
        <div>
          <b>{{ amount(share, false) }}</b> LUNA / block
        </div>
        <div>
          <b>{{ amount(share, true) }}</b> LUNA / 12 months
        </div>
        <div v-if="comparing" class="seg" role="group" aria-label="Projection period">
          <button v-for="range in horizons" :key="range" :aria-pressed="voteRange === range" @click="voteRange = range">
            {{ range }}
          </button>
        </div>
        <div v-else class="seg" role="group" aria-label="Projection period">
          <button :aria-pressed="!annual" @click="annual = false">Per block</button>
          <button :aria-pressed="annual" @click="annual = true">12 months</button>
        </div>
      </div>
      <div v-if="view === 'Group flow'" class="flow-layout">
        <section class="panel directory">
          <div class="panel-h">
            <h2>Alliance groups</h2>
            <span class="meta">{{ funded.length }} of {{ groups.length }} funded</span>
          </div>
          <div class="group captions"><span>Group · weight</span><span>Of staking</span><span>LUNA est.</span></div>
          <button v-for="g in groups" :key="g.denom" class="group" :aria-pressed="g === current" @click="choose(g)">
            <span class="gname"
              >{{ g.name }}<small>{{ g.weight }}</small></span
            >
            <span>{{ percent(g.share) }}</span><b>{{ amount(g.share) }}</b>
            <i :style="{ width: (share ? (100 * g.share) / share : 0) + '%' }"></i>
          </button>
        </section>
        <section class="panel detail">
          <div class="panel-h">
            <h2>{{ current.name }}</h2>
            <span v-if="current.period" class="meta">Current ve period {{ current.period }}</span>
            <select aria-label="Alliance group" v-model="selected" class="chooser" @change="preview = false">
              <option disabled value="">Change group</option>
              <option v-for="g in groups" :value="g.denom" :key="g.denom">{{ g.name }}</option>
            </select>
          </div>
          <div class="inflow">
            <div>
              <span>Of alliance rewards</span><strong>{{ share ? percent(current.share / share) : '—' }}</strong>
            </div>
            <div>
              <span>LUNA / block</span><strong>{{ amount(current.share, false) }}</strong>
            </div>
            <div>
              <span>LUNA / 12 months</span><strong>{{ amount(current.share, true) }}</strong>
            </div>
          </div>
          <template v-if="shown.length">
            <div v-if="current.preview" class="periods">
              <div class="seg">
                <button :aria-pressed="!preview" @click="preview = false">Applied now</button>
                <button :aria-pressed="preview" @click="preview = true">Next period · {{ current.preview.period }}</button>
              </div>
              <span v-if="next">Provisional votes · allocations may change</span>
            </div>
            <div class="map">
              <div class="source captions">{{ current.staking ? 'zLUNA' : 'ampLUNA' }}</div>
              <div class="destination captions">
                <span>Destination · app</span><span>{{ next ? 'Now' : current.staking ? 've power' : '' }}</span
                ><span>{{ next ? 'Next' : 'Split' }}</span
                ><span>LUNA est.</span>
              </div>
              <div class="ribbons">
                <svg :viewBox="'0 0 160 ' + Math.max(3, shown.length) * 60" preserveAspectRatio="none" aria-hidden="true">
                  <path
                    v-for="(path, i) in curves"
                    :key="i"
                    :d="path"
                    :fill="color(i)"
                    :opacity="hover < 0 || hover === i ? 0.84 : 0.28"
                    @mouseenter="hover = i"
                    @mouseleave="hover = -1"
                  />
                </svg>
              </div>
              <div class="exits">
                <div
                  v-for="(e, i) in shown"
                  :key="e.id"
                  class="destination route-row"
                  :style="{ '--part': e.share * 100 + '%', '--tone': color(i) }"
                  :class="{ highlight: hover === i }"
                  @mouseenter="hover = i"
                  @mouseleave="hover = -1"
                  @focusin="hover = i"
                  @focusout="hover = -1"
                >
                  <span class="name">
                    <i :style="{ background: color(i) }"></i>
                    <span class="coin-faces"
                      ><TokenFace v-for="token in destinations[e.id]?.tokens" :key="token.ref" :token="token" small
                    /></span>
                    <span class="identity">
                      <RouterLink v-if="target(e)" :title="e.id" :to="account(target(e))">{{ label(e) }}</RouterLink>
                      <span v-else :title="e.id">{{ label(e) }}</span>
                      <RouterLink
                        v-if="destinations[e.id]?.address && destinations[e.id].address !== target(e)"
                        class="venue"
                        :title="'Pool contract · ' + destinations[e.id].address"
                        :to="account(destinations[e.id].address!)"
                        >{{ venue(e) }}</RouterLink
                      >
                      <span v-else class="venue">{{ venue(e) }}</span>
                    </span>
                  </span>
                  <span class="muted">{{ next ? percent(e.previous) : current.staking ? percent(e.votes) : '' }}</span>
                  <b>{{ percent(e.share) }}</b><b>{{ amount(current.share * e.share) }}</b>
                </div>
              </div>
            </div>
            <p v-if="next" class="explain">
              The preview applies next period’s gauge votes to today’s inflow. The staking contract still uses the split in the
              Now column.
            </p>
            <p v-else-if="current.staking" class="explain">
              ve power shows each pool’s share of gauge votes. The staking contract applies the reward split after eligibility
              thresholds. LPs receive zLUNA.
            </p>
            <p v-else class="explain">
              The NFT contract stakes LUNA and divides the resulting ampLUNA between NFT backing and the DAO treasury.
            </p>
          </template>
          <div v-else class="inactive">
            <h3>{{ current.share ? 'Allocation unavailable' : 'No new LUNA rewards' }}</h3>
            <p>
              {{
                current.note ||
                (current.weight
                  ? 'This asset is not earning rewards at this height.'
                  : 'The chain has set this group’s reward weight to zero.')
              }}
            </p>
            <p>{{ current.denom }}</p>
          </div>
          <div class="panel-f links">
            <RouterLink v-if="current.issuer" :to="account(current.issuer)"
              >{{ current.staking ? 'Connector' : 'Issuer' }} · {{ short(current.issuer) }}</RouterLink
            >
            <RouterLink v-if="current.gauge" :to="account(current.gauge)">ve gauge</RouterLink>
            <RouterLink v-if="current.staking" :to="account(current.staking)">Staking contract</RouterLink>
          </div>
        </section>
      </div>
      <section v-else-if="view === 'By app'" class="panel apps">
        <div class="panel-h">
          <h2>Alliance rewards by app</h2>
          <div class="seg" role="group" aria-label="App allocations">
            <button :aria-pressed="!compareApps" @click="compareApps = false">Applied now</button>
            <button :aria-pressed="compareApps" @click="compareApps = true">Next period</button>
          </div>
        </div>
        <AppVoteImpact
          v-if="comparing"
          :impact="impact"
          :selected="selectedApp"
          :rate="projectionRate(pace, voteRange)"
          :range="voteRange"
          @select="selectedApp = $event"
          @group="choose"
        />
        <template v-else>
          <p class="app-note">
            Select an app to see which groups fund its pools and positions. These incentives are separate from app revenue.
          </p>
          <p v-if="apps.pending" class="panel-b" role="status">
            Identifying apps for {{ apps.pending }} remaining {{ apps.pending === 1 ? 'route' : 'routes' }}…
          </p>
          <p v-else-if="!share" class="panel-b">No groups are earning rewards.</p>
          <template v-else>
            <p v-if="apps.missing" class="unassigned" role="status">
              Partial totals. {{ percent(apps.missing / share) }} of alliance rewards ({{ amount(apps.missing) }} LUNA) could not
              be attributed to an app.
            </p>
            <template v-if="activeApp">
              <div class="app-grid captions">
                <span>App</span>
                <span class="legend">
                  <span v-for="g in funded" :key="g.denom"><i :style="{ background: groupColor(g) }"></i>{{ g.name }}</span>
                </span>
                <span>Of alliances</span>
                <span>LUNA / {{ annual ? '12 months' : 'block' }}</span>
              </div>
              <button
                v-for="row in apps.rows"
                :key="row.app"
                class="app-grid app-row"
                :aria-pressed="activeApp.app === row.app"
                @click="selectedApp = row.app"
              >
                <strong>{{ row.app }}</strong>
                <span class="allocation-track" aria-hidden="true">
                  <i
                    v-for="s in row.sources"
                    :key="s.group.denom"
                    :style="{ background: groupColor(s.group), width: (100 * s.fraction) / share + '%' }"
                    :title="s.group.name + ' · ' + amount(s.fraction) + ' LUNA'"
                  ></i>
                </span>
                <span>{{ percent(row.fraction / share) }}</span>
                <strong>{{ amount(row.fraction) }}</strong>
              </button>
              <div class="panel-h app-heading">
                <h2>{{ activeApp.app }} by group</h2>
                <span class="meta">
                  <span>{{ amount(activeApp.fraction, false) }} LUNA / block</span>
                  <span>{{ amount(activeApp.fraction, true) }} LUNA / 12 months</span>
                </span>
              </div>
              <div class="source-grid captions">
                <span>Group</span><span>Destinations</span><span>Of group</span
                ><span>LUNA / {{ annual ? '12 months' : 'block' }}</span>
              </div>
              <div v-for="s in activeApp.sources" :key="s.group.denom" class="source-grid contribution">
                <button @click="choose(s.group)" :title="'Show ' + s.group.name + ' flow'">
                  <i :style="{ background: groupColor(s.group) }"></i>{{ s.group.name }}
                </button>
                <span class="app-pools">
                  <span v-for="e in s.exits" :key="e.id">
                    <RouterLink
                      v-if="poolAddress(e)"
                      :to="account(poolAddress(e))"
                      :title="label(e) + ' · ' + amount(s.group.share * e.share) + ' LUNA'"
                      >{{ label(e) }}</RouterLink
                    >
                    <template v-else>{{ label(e) }}</template>
                  </span>
                </span>
                <span>{{ percent(s.fraction / s.group.share) }}</span>
                <b>{{ amount(s.fraction) }}</b>
              </div>
            </template>
          </template>
        </template>
      </section>
      <section v-else class="panel ranking">
        <div class="panel-h">
          <h2>Destinations by estimated LUNA</h2>
          <span class="meta">{{ ranked.length }} routes</span>
        </div>
        <p v-if="groups.some((g) => g.share && !g.exits.length)" role="status">
          Partial results. Some funded groups have no verified split.
        </p>
        <div class="rank captions">
          <span>Destination · app</span><span>Group</span><span>Share of all alliance rewards</span><span>Group split</span
          ><span>LUNA est.</span>
        </div>
        <button
          v-for="{ group, exit, fraction } in ranked"
          :key="group.denom + exit.id"
          class="rank"
          @click="choose(group)"
          :title="exit.id"
        >
          <span class="name"
            ><span class="coin-faces"
              ><TokenFace v-for="token in destinations[exit.id]?.tokens" :key="token.ref" :token="token" small /></span
            ><span class="identity"
              >{{ label(exit) }}<span class="venue">{{ venue(exit) }}</span></span
            ></span
          >
          <span>{{ group.name }}</span>
          <span class="share-line"
            ><i :style="{ background: groupColor(group), width: (100 * fraction) / (ranked[0].fraction || 1) + '%' }"></i
            >{{ share ? percent(fraction / share) : '—' }}</span
          >
          <span>{{ percent(exit.share) }}</span><b>{{ amount(fraction) }}</b>
        </button>
      </section>
      <details class="basis">
        <summary>
          How the estimates work <span v-if="pace">Block {{ int(pace.height) }} · {{ clock(timestamp) }}</span>
        </summary>
        <p v-if="pace">
          We averaged {{ amount(1, false) }} LUNA in staking rewards after validator commissions over {{ pace.count }} of the
          latest 8 blocks. The last {{ pace.distance }} block intervals averaged
          {{ Number.isFinite(pace.seconds) ? pace.seconds.toFixed(2) : '—' }} seconds.
        </p>
        <p>
          Each active group’s share of staking rewards equals its weight divided by 1 plus the sum of all
          <a :href="blockchain.endpoint.address + '/terra/alliances'" target="_blank" rel="noopener">active weights</a>. This
          assumes uniform validator rewards. Actual returns vary with delegations, fees and commissions.
        </p>
        <p>
          Estimates hold today’s rate, block pace, weights and reward splits constant for 365 days. Destination amounts express
          the incoming LUNA equivalent before conversion. They do not measure payouts or token prices.
        </p>
      </details>
      <p v-if="(pace && (!Number.isFinite(pace.block) || !Number.isFinite(pace.year))) || !timestamp" role="status">
        Some estimates are unavailable because the node returned too few rewards or block times.
      </p>
    </template>
  </div>
</template>

<style scoped>
.modes {flex-wrap:wrap}
@container (max-width: 530px) {
  .modes {display:grid;grid-template-columns:1fr 1fr}
  .modes button {min-height:34px}
}
.alliances { font-variant-numeric: tabular-nums; container-type:inline-size; }
.summary,.inflow,.links,.basis summary {display:flex;align-items:center;gap:20px;flex-wrap:wrap}
.summary {border-block:1px solid hsl(var(--line));padding:12px 0;margin:12px 0 16px;font-size:var(--fs-13);color:hsl(var(--text-2))}
.summary strong,.summary b {font-size:var(--fs-16);margin-right:3px;color:hsl(var(--text))}
.summary strong {color:hsl(var(--live-text))}
.summary .seg {margin-left:auto}
.flow-layout {display:grid;grid-template-columns:minmax(325px,32fr) minmax(0,68fr);gap:14px}
.group,.destination,.rank {display:grid;gap:10px;align-items:center;font-size:var(--fs-13);text-align:right}
.group {grid-template-columns:1fr 76px 83px;padding:0 14px;position:relative}
.group>:first-child,.destination>:first-child,.rank>:first-child,.rank>:nth-child(2) {text-align:left;overflow-wrap:anywhere}
.captions,.inflow span,.muted,.basis,.explain,.inactive p {font-size:var(--fs-12);color:hsl(var(--text-3))}
.captions {min-height:36px;font-weight:500}
button.group,button.rank,.route-row {border-top:1px solid var(--hairline)}
button.group {flex:1;min-height:50px}
.gname,.name {font-weight:600}
.gname small {display:block;font:var(--fs-11) var(--mono);margin-top:3px;color:hsl(var(--text-3))}
.group i {background:hsl(var(--live));height:2px;position:absolute;bottom:0;left:0}
button.group:hover,button.rank:hover,.highlight {background:var(--row-hover)}
.group[aria-pressed=true] {background:var(--sel);color:hsl(var(--live-text));box-shadow:inset 3px 0 hsl(var(--live))}
.detail h2 {font-size:var(--fs-16)}
.inflow {justify-content:space-between;gap:10px;padding:20px 22px 16px;background:hsl(var(--well));border-bottom:1px solid var(--hairline)}
.inflow strong {display:block;font-size:clamp(var(--fs-20),2.2cqw,var(--fs-28));font-weight:550;letter-spacing:-.035em;line-height:1.35}
.inflow div:first-child strong {color:hsl(var(--live-text))}
.periods {display:flex;align-items:center;gap:6px 18px;flex-wrap:wrap;font-size:var(--fs-12);color:hsl(var(--warn-text));padding:12px 14px 0}
.map {display:grid;grid-template-columns:minmax(0,1fr) minmax(435px,72%);margin:8px 18px 0;align-content:center;flex:1}
.source {display:flex;align-items:center}
.ribbons {position:relative;grid-row:2;grid-column:1}
.map svg {position:absolute;inset:0;width:100%;height:100%}
.map path {transition:opacity 120ms}
.exits {grid-row:2;grid-column:2;display:grid;grid-auto-rows:1fr;min-height:180px}
.destination {grid-template-columns:minmax(0,1fr) 67px 58px 87px;padding-left:10px}
.route-row {min-height:60px}
.name {display:flex;align-items:center;gap:8px;min-width:0}
.name a {color:hsl(var(--text))}
.identity {min-width:0}
.name .venue {display:block;font-size:var(--fs-12);font-weight:400;color:hsl(var(--text-3));line-height:1.35}
.name a:hover {text-decoration:underline}
.name i {width:3px;height:22px;flex-shrink:0}
.coin-faces {display:flex;flex-shrink:0}
.coin-faces:empty {display:none}
.coin-faces>*+* {margin-left:-6px}
.explain {margin:22px 18px 16px;line-height:1.6}
.links {margin-top:auto;justify-content:start;gap:6px 20px}
.inactive {padding:32px 18px;overflow-wrap:anywhere}
.inactive p {margin-top:10px}
.rank {grid-template-columns:minmax(0,1fr) 140px minmax(0,2fr) 110px 110px;padding:0 16px}
.rank>:nth-child(3) {text-align:left}
button.rank {min-height:49px}
.rank .share-line {position:relative;text-align:right;padding-right:2px;font-family:var(--mono);font-size:var(--fs-12)}
.share-line i {position:absolute;left:0;top:5px;height:8px;max-width:100%;transform:scaleX(.78);transform-origin:left}
.basis {margin:16px 0;line-height:1.6}
.basis summary {cursor:pointer;gap:8px;color:hsl(var(--link));width:fit-content}
.basis summary::before {content:'+';font:var(--fs-16) var(--mono)}
.basis[open] summary::before {content:'−'}
.basis summary span {color:hsl(var(--text-3))}
.basis p {max-width:95ch;margin:8px 0}
.chooser {display:none}
@container (max-width:940px) {
 .flow-layout {display:flex;flex-direction:column-reverse}
 .chooser {display:block;background:hsl(var(--ctl));border:1px solid hsl(var(--ctl-border));max-width:45%;font-size:var(--fs-13);border-radius:4px;padding:5px}
 .detail .meta {display:none}
 .summary {gap:10px 18px}
 .summary .seg {margin-left:0}
 .rank {grid-template-columns:1fr 106px 1fr 70px 80px}
 .rank.captions>span:nth-child(3) {font-size:0}
 .rank.captions>span:nth-child(3)::after {content:'Of alliances';font-size:var(--fs-12)}
 .rank .share-line i {transform:scaleX(.55)}
}
@container (max-width:660px) {
 .summary {justify-content:space-between}
 .summary>div:first-child {width:100%}
 .summary b {font-size:var(--fs-14)}
 .inflow {padding:12px;gap:5px}
 .inflow div {max-width:32%}
 .inflow strong {font-size:clamp(var(--fs-14),4.4cqw,var(--fs-20))}
 .inflow span {font-size:var(--fs-11);display:block;min-height:32px}
 .map {display:block;margin:8px 12px}
 .source,.ribbons,.coin-faces {display:none}
 .destination {grid-template-columns:1fr 53px 49px 72px;font-size:var(--fs-12);gap:5px;padding:0}
 .route-row {min-height:50px;position:relative}
 .route-row::after {content:"";position:absolute;bottom:0;height:2px;width:var(--part);background:var(--tone)}
 .name {gap:5px}
 .explain {margin:10px 12px}
 .rank {grid-template-columns:1fr 95px 80px;padding:8px 12px;gap:3px;font-size:var(--fs-12)}
 .rank>:nth-child(4),.rank.captions>:nth-child(3) {display:none}
 .rank .share-line {grid-row:2;grid-column:1/-1}
 .rank .share-line i {transform:scaleX(.76)}
 .rank>:nth-child(2) {text-align:right}
 .group {grid-template-columns:1fr 72px 78px;gap:6px}
}
.apps > .panel-h {flex-wrap:wrap}
.app-note,.unassigned {padding:12px 16px;font-size:var(--fs-13);color:hsl(var(--text-2))}
.unassigned {color:hsl(var(--warn-text));background:var(--warn-bg)}
.app-grid,.source-grid {display:grid;grid-template-columns:155px minmax(0,1fr) 93px 138px;gap:16px;align-items:center;text-align:right;padding:10px 16px}
.app-grid>:nth-child(-n+2),.source-grid>:nth-child(-n+2) {text-align:left}
.legend {display:flex;flex-wrap:wrap;gap:5px 16px}
.legend span,.contribution button {display:inline-flex;align-items:center;gap:7px}
.legend i,.contribution i {width:9px;height:9px;flex-shrink:0}
.app-row,.contribution,.app-heading {border-top:1px solid var(--hairline)}
.app-row {min-height:55px;font-size:var(--fs-14)}
.app-row:hover {background:var(--row-hover)}
.app-row[aria-pressed=true] {box-shadow:inset 3px 0 hsl(var(--live));background:var(--sel)}
.app-row[aria-pressed=true] strong {color:hsl(var(--live-text))}
.app-row strong:last-child {font-size:var(--fs-16)}
.allocation-track {display:flex;height:14px;background:hsl(var(--idle) / .13)}
.allocation-track i+i {box-shadow:inset 1px 0 hsl(var(--panel))}
.app-heading {padding:14px 16px;background:hsl(var(--well));flex-wrap:wrap}
.app-heading .meta {display:flex;flex-wrap:wrap;gap:4px 18px}
.contribution {min-height:50px;font-size:var(--fs-13)}
.contribution button {color:hsl(var(--link));font-weight:600;overflow-wrap:anywhere}
.app-pools {display:flex;flex-wrap:wrap;gap:4px 15px;overflow-wrap:anywhere}
.app-pools a {color:hsl(var(--text-2))}
.app-pools a:hover,.contribution button:hover {text-decoration:underline}
@container (max-width:760px) {
 .app-grid,.source-grid {grid-template-columns:minmax(0,1fr) 74px 108px;gap:6px;padding:10px 12px}
 .app-grid>:nth-child(2),.source-grid>:nth-child(2) {grid-column:1/-1;grid-row:2}
 .app-grid.captions .legend {grid-row:1;margin-bottom:10px;gap:5px 10px}
 .source-grid.captions>:nth-child(2) {display:none}
 .app-heading .meta {font-size:var(--fs-11);gap:4px 12px}
 .app-row strong:last-child {font-size:var(--fs-14)}
 .allocation-track {height:9px}
 .app-row,.contribution {font-size:var(--fs-13)}
 .app-pools {font-size:var(--fs-12)}
}
@container (max-width:400px) {
 .alliances :deep(.actions) {gap:4px}
 .alliances :deep(.actions .seg button) {padding:0 6px}
 .app-grid,.source-grid {grid-template-columns:minmax(0,1fr) 64px 94px}
 .app-grid.captions,.source-grid.captions {font-size:var(--fs-11)}
}
</style>
