<script lang="ts" setup>
import { computed, onUnmounted, ref, watch } from 'vue';
import { Icon } from '@/plugins/icons';
import { useBaseStore, useBlockchain } from '@/stores';
import { isCommit, isNil } from '@/libs/misc';
import { valconsToBase64 } from '@/libs/address';
import { consensusAddress } from '@/libs/validators';
import { useActiveSet } from '@/composables/useActiveSet';
import { clock, int, percent, span } from '@/libs/format';
import { duration } from '@/libs/lanes';
import PageHead from '@/components/PageHead.vue';
import ValidatorWho from '@/components/ValidatorWho.vue';
import Empty from '@/components/Empty.vue';
import type { Block, SigningInfo, SlashingParam } from '@/types';
import { edition } from '@/libs/edition';

const props = defineProps(['chain']);

const base = useBaseStore();
const blockchain = useBlockchain();
const { active } = useActiveSet();

// How many blocks a row shows, and how many are read back at once.
const SHOWN = 100;
const BATCH = 10;

// A validator's mark on a block: it signed the block, it answered with a nil vote, or it did not answer.
type Mark = 'signed' | 'nil' | 'missed';
// By the address a validator signs with, then by block height.
const marks = ref<Record<string, Record<string, Mark>>>({});
const seen = ref<Record<string, true>>({});
const signing = ref<Record<string, SigningInfo>>({});
const slashing = ref<SlashingParam>({} as SlashingParam);
const keyword = ref('');
const reading = ref(false);

const latestCommit = computed(() => Number(base.latest?.block?.last_commit?.height || 0));
const heights = computed(() => {
  const end = Math.max(latestCommit.value, ...Object.keys(seen.value).map(Number));
  const length = Math.min(end, SHOWN);
  return Array.from({ length }, (_, index) => String(end - length + index + 1));
});
const window = computed(() => Number(slashing.value.signed_blocks_window || 0));
const minimum = computed(() => Number(slashing.value.min_signed_per_window));
const jail = computed(() => span(slashing.value.downtime_jail_duration));

function mark(block: Block) {
  const commit = block?.block?.last_commit;
  const height = String(commit?.height || '');
  // Marks are kept by validator, so a block is only marked once the lane's active set is known.
  if (!height || !commit?.signatures?.length || seen.value[height] || !active.value.length) return;
  const signatures = new Map(commit.signatures.map((signature) => [signature.validator_address, signature]));
  active.value.forEach((validator) => {
    const key = consensusAddress(validator);
    const signature = signatures.get(key);
    // No answer in time is kept as an entry of its own, and is a miss the same as no entry.
    const flag = signature?.block_id_flag;
    ((marks.value[key] ||= {})[height] = !signature ? 'missed' : isCommit(flag) ? 'signed' : isNil(flag) ? 'nil' : 'missed');
  });
  seen.value[height] = true;
  // Only the latest blocks are kept.
  const first = Number(heights.value[0]);
  for (const old of Object.keys(seen.value)) {
    if (Number(old) < first) {
      delete seen.value[old];
      Object.values(marks.value).forEach((trail) => delete trail[old]);
    }
  }
}

/* ---------- what the lane does not load with the shell ---------- */

// The blocks the explorer has not seen, the oldest first, are read from the lane's node ten at a time.
let run = 0;
const attempted = new Set<string>();
async function backfill() {
  const mine = ++run;
  const chain = props.chain;
  const node = blockchain.node;
  if (!node) return;
  const wanted = heights.value.filter((height) => !seen.value[height] && !attempted.has(height));
  if (!wanted.length) return;
  wanted.forEach((height) => attempted.add(height));
  for (const height of attempted) {
    if (Number(height) < Number(heights.value[0])) attempted.delete(height);
  }
  reading.value = true;
  for (let i = 0; i < wanted.length; i += BATCH) {
    const blocks = await Promise.all(
      wanted.slice(i, i + BATCH).map((height) =>
        node.block(Number(height) + 1).catch(
          // A block the lane no longer holds is left unread; its mark stays empty.
          () => null,
        ),
      ),
    );
    // Another lane was opened, or the page was left, while the blocks were being read.
    if (mine !== run || chain !== props.chain) return;
    blocks.forEach((block) => block?.block?.header?.height && mark(block as Block));
  }
  reading.value = false;
}

async function loadWindow() {
  const chain = props.chain;
  const rpc = blockchain.rpc;
  if (!rpc) return;
  const [params, infos] = await Promise.allSettled([rpc.getSlashingParams(), rpc.getSlashingSigningInfos()]);
  if (chain !== props.chain || rpc !== blockchain.rpc) return;
  if (params.status === 'fulfilled') slashing.value = params.value.params;
  if (infos.status === 'fulfilled') {
    const out: Record<string, SigningInfo> = {};
    (infos.value.info || []).forEach((info) => {
      try {
        out[info.address.includes('=') ? info.address : valconsToBase64(info.address)] = info;
      } catch (error) {
        // An address that does not decode belongs to no validator shown here.
      }
    });
    signing.value = out;
  }
}

let stop: (() => void) | undefined;
let started = '';
let arrived = 0;

function start() {
  started = props.chain;
  base.recents.forEach(mark);
  mark(base.latest);
  backfill();
  loadWindow();
  // Every block the explorer sees is marked as it arrives.
  stop = base.$subscribe((_mutation, state) => {
    mark(state.latest);
    // Nothing could be read back before the lane's head was known; it is read back as soon as it is.
    if (!reading.value) backfill();
    // The slashing window moves slowly; its counters are read again every twenty blocks.
    if (++arrived % 20 === 0) loadWindow();
  });
}

watch(active, (set) => {
  if (!started && set.length) start();
}, { immediate: true });
watch(() => blockchain.node, () => {
  run++;
  attempted.clear();
  reading.value = false;
  if (started) void backfill();
});
watch(() => blockchain.rpc, () => {
  if (started) void loadWindow();
});
watch(
  () => props.chain,
  () => {
    run++;
    stop?.();
    attempted.clear();
    reading.value = false;
    arrived = 0;
    selectedBand.value = null;
    keyword.value = '';
    marks.value = {};
    seen.value = {};
    signing.value = {};
    slashing.value = {} as SlashingParam;
    started = '';
  },
);
onUnmounted(() => {
  run++;
  stop?.();
});

/* ---------- the rows ---------- */

// When a validator's jailing ends. An address that was never jailed carries the start of 1970.
function jailedUntil(info?: SigningInfo): number {
  const time = Date.parse(info?.jailed_until || '');
  return Number.isFinite(time) && time > 0 ? time : 0;
}

const allRows = computed(() =>
  active.value.map((validator) => {
    const key = consensusAddress(validator);
    const trail = marks.value[key] || {};
    const info = signing.value[key];
    const missed = info ? Number(info.missed_blocks_counter) : NaN;
    const list = heights.value.map((height): Mark | 'none' => trail[height] || 'none');
    const until = jailedUntil(info);
    return {
      validator,
      key,
      list,
      read: list.filter((item) => item !== 'none').length,
      signed: list.filter((item) => item === 'signed').length,
      missed: Number.isFinite(missed) ? missed : null,
      uptime: window.value && Number.isFinite(missed) ? (window.value - missed) / window.value : null,
      until,
      jailed: until > Date.now(),
      tombstoned: !!info?.tombstoned,
    };
  }),
);

const bands = [
  { min: 0, label: '0' },
  { min: 1, label: '1–9' },
  { min: 10, label: '10–99' },
  { min: 100, label: '100–999' },
  { min: 1000, label: '1,000+' },
];
const selectedBand = ref<number | null>(null);
const sort = ref<'recent' | 'window' | 'power'>('recent');
function bandOf(missed: number | null) {
  if (missed === null) return null;
  return bands.reduce((min, band) => missed >= band.min ? band.min : min, 0);
}
const distribution = computed(() => bands.map((band) => ({
  ...band,
  count: allRows.value.filter((row) => bandOf(row.missed) === band.min).length,
})));
const recentMisses = (row: typeof allRows.value[number]) => row.read - row.signed;
const rows = computed(() => {
  const term = keyword.value.trim().toLowerCase();
  const filtered = allRows.value.filter((row) =>
    (selectedBand.value === null || bandOf(row.missed) === selectedBand.value)
    && (!term || row.validator.description?.moniker?.toLowerCase().includes(term)));
  if (sort.value === 'power') return filtered;
  return filtered.sort((a, b) => {
    const recent = sort.value === 'recent' ? recentMisses(b) - recentMisses(a) : 0;
    return recent || (b.missed ?? -1) - (a.missed ?? -1);
  });
});
const counted = computed(() => allRows.value.filter((row) => row.missed !== null));
const withMisses = computed(() => counted.value.filter((row) => !!row.missed).length);
const missedTotal = computed(() => counted.value.reduce((sum, row) => sum + (row.missed ?? 0), 0));
const jailed = computed(() => allRows.value.filter((row) => row.jailed).length);
const signedRate = computed(() => {
  const read = allRows.value.reduce((sum, row) => sum + row.read, 0);
  return read ? allRows.value.reduce((sum, row) => sum + row.signed, 0) / read : null;
});
const readBlocks = computed(() => heights.value.filter((height) => seen.value[height]).length);
const exceptions = computed(() => heights.value.map((_, index) => {
  let missed = 0;
  let nil = 0;
  for (const row of allRows.value) {
    if (row.list[index] === 'missed') missed++;
    if (row.list[index] === 'nil') nil++;
  }
  return { missed, nil };
}));
const peak = computed(() => Math.max(0, ...exceptions.value.map(({ missed, nil }) => missed + nil)));
const markLabel = { signed: 'Signed', nil: 'Nil vote', missed: 'Missed', none: 'Not read' };
// The window as a span of time, once the lane has shown how fast it produces blocks.
const windowSpan = computed(() => (window.value && base.recents.length >= 2 ? duration(window.value * base.blocktime) : ''));

const sub = computed(() => {
  if (!window.value || !Number.isFinite(minimum.value)) return 'Each validator’s signing, block by block, and where it stands in the slashing window.';
  const unit = { mins: 'minute', hours: 'hour', days: 'day' }[jail.value.unit] || jail.value.unit;
  const period = jail.value.value === '—' ? '' : `${jail.value.value} ${unit}${jail.value.value === '1' ? '' : 's'}`;
  return `Each validator must sign ${percent(minimum.value)} of every ${int(window.value)}-block window.${
    period ? ` Falling below the minimum triggers a jail period of ${period}.` : ''
  }`;
});
</script>

<route>
  {
    meta: {
      i18n: 'uptime',
      order: 8
    }
  }
</route>

<template>
  <div>
    <PageHead page="Uptime" :sub="sub">
      <template #actions>
        <RouterLink class="btn" :to="`/${chain}/uptime/customize`"><Icon icon="mdi:star-outline" class="text-base" />My validators</RouterLink>
      </template>
    </PageHead>

    <section class="panel signing-overview">
      <div class="signing-rate">
        <h2>Recent signatures</h2>
        <strong class="num">{{ signedRate === null ? '—' : percent(signedRate) }}</strong>
        <span>{{ int(readBlocks) }} of {{ int(heights.length) }} blocks read · {{ int(active.length) }} active validators</span>
        <span v-if="jailed" class="t-warn">{{ jailed }} jailed</span>
      </div>
      <div class="miss-bands">
        <div class="band-heading">
          <h2>Misses per validator <span v-if="window">· {{ int(window) }}-block window</span></h2>
          <button v-if="selectedBand !== null" class="btn" type="button" @click="selectedBand = null">Clear filter</button>
          <span v-else-if="counted.length">{{ int(withMisses) }} of {{ int(counted.length) }} missed at least once</span>
        </div>
        <div class="band-grid" role="group" aria-label="Filter validators by missed blocks in the signing window">
          <button v-for="band in distribution" :key="band.min" type="button"
            :aria-pressed="selectedBand === band.min" :disabled="!band.count && selectedBand !== band.min"
            :aria-label="band.count + ' validators with ' + band.label + ' missed blocks'"
            @click="selectedBand = selectedBand === band.min ? null : band.min">
            <strong class="num">{{ counted.length ? band.count : '—' }}</strong>
            <span class="band-dots" aria-hidden="true">
              <i v-for="n in band.count" :key="n"></i>
            </span>
            <span class="num">{{ band.label }}</span>
          </button>
        </div>
        <div class="band-caption">
          <span>One square per validator</span>
          <span v-if="counted.length">{{ int(missedTotal) }} total misses</span>
          <span v-if="active.length > counted.length">{{ int(active.length - counted.length) }} unknown</span>
        </div>
      </div>
    </section>

    <div class="cols">
      <section class="panel">
        <div class="panel-h uptime-heading">
          <h2>Recent block signatures <span class="dim">· {{ int(rows.length) }} validators</span></h2>
          <select v-model="sort" class="select select-sm" aria-label="Sort validators">
            <option value="recent">Recent misses first</option>
            <option value="window">Window misses first</option>
            <option value="power">Voting power first</option>
          </select>
          <input v-model="keyword" class="input input-sm" type="search" placeholder="Filter validators" aria-label="Filter validators" />
        </div>
        <div v-if="active.length" class="panel-f uptime-legend">
          <div class="legend">
            <span><i class="sw sw--live"></i>Signed</span>
            <span><i class="sw sw--nil"></i>Nil vote</span>
            <span><i class="sw sw--miss"></i>Missed</span>
            <span><i class="sw sw--none"></i>Not read</span>
          </div>
          <span v-if="reading" role="status">Reading blocks…</span>
        </div>
        <Empty v-if="!active.length" icon="mdi:account-supervisor-circle" title="No validators returned">
          This {{ edition.noun }}'s nodes and its API have not returned the active set. Nothing can be marked until one of them does.
        </Empty>
        <Empty v-else-if="!rows.length" icon="mdi:magnify" title="No validator matches">
          Try another name or clear the missed-block filter.
        </Empty>
        <div v-else>
          <table class="tbl uptime-table" role="table" aria-label="Recent block signatures by validator">
            <colgroup>
              <col class="validator-column" />
              <col class="missed-column" />
              <col class="rate-column" />
              <col />
            </colgroup>
            <thead role="rowgroup">
              <tr role="row">
                <th scope="col" role="columnheader">Validator</th>
                <th scope="col" role="columnheader" class="r" title="Missed in the slashing window">Window misses</th>
                <th scope="col" role="columnheader" class="r">Window signed</th>
                <th scope="col" role="columnheader">
                  <div v-if="heights.length" class="uptime-axis">
                    <span>#{{ int(heights[0]) }}</span>
                    <span v-if="heights.length > 1">#{{ int(heights[heights.length - 1]) }}</span>
                  </div>
                  <span v-else>Recent blocks</span>
                </th>
              </tr>
            </thead>
            <tbody v-if="heights.length" role="rowgroup">
              <tr role="row" class="network-row">
                <th scope="row" role="rowheader">Misses and nil votes</th>
                <td role="cell" colspan="2" class="r num">{{ readBlocks ? `Peak ${int(peak)}` : '—' }}</td>
                <td role="cell">
                  <div
                    class="uptime-series network-series"
                    role="img"
                    :aria-label="readBlocks ? `Misses and nil votes per block. Peak ${int(peak)} across ${int(readBlocks)} blocks read.` : 'No blocks read'"
                  >
                    <span
                      v-for="({ missed, nil }, index) in exceptions"
                      :key="heights[index]"
                      :class="{ 'is-none': !seen[heights[index]] }"
                      :title="seen[heights[index]] ? `#${int(heights[index])} · ${missed} missed, ${nil} nil` : `#${int(heights[index])} · Not read`"
                    >
                      <i v-if="nil" class="is-nil" :style="{ height: `${nil / peak * 100}%` }"></i>
                      <i v-if="missed" class="is-miss" :style="{ height: `${missed / peak * 100}%` }"></i>
                    </span>
                  </div>
                </td>
              </tr>
            </tbody>
            <tbody role="rowgroup">
              <tr role="row" v-for="row in rows" :key="row.key">
                <th scope="row" role="rowheader">
                  <ValidatorWho
                    :validator="row.validator"
                    :sub="row.jailed ? `Jailed until ${clock(row.until)}` : row.tombstoned ? 'Tombstoned' : recentMisses(row) ? row.signed + ' of ' + row.read + ' signed recently' : ''"
                  />
                </th>
                <td role="cell" class="r num" :class="row.missed ? 't-warn' : 'dim'">{{ row.missed === null ? '—' : int(row.missed) }}</td>
                <td role="cell" class="r num">{{ row.uptime === null ? '—' : percent(row.uptime) }}</td>
                <td role="cell">
                  <div v-if="heights.length" class="uptime-series validator-series" role="img" :aria-label="`${row.signed} of ${row.read} blocks read were signed`">
                    <i
                      v-for="(item, index) in row.list"
                      :key="heights[index]"
                      :class="`is-${item}`"
                      :title="`#${int(heights[index])} · ${markLabel[item]}`"
                    ></i>
                  </div>
                  <span v-else class="dim">Waiting for block signatures</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="active.length" class="panel-f">
          <span>Peak counts misses and nil votes in one block. Recent signatures are compared against the current active set.</span>
        </div>
      </section>
    </div>

    <section class="cols">
      <div class="panel">
        <div class="panel-h"><h2>Slashing rules</h2></div>
        <dl class="panel-b kv">
          <dt>Signing window</dt><dd>{{ window ? `${int(window)} blocks` : '—' }}<span v-if="windowSpan" class="dim"> · about {{ windowSpan }}</span></dd>
          <dt>Minimum signed</dt><dd>{{ percent(minimum) }}</dd>
          <dt>Jail period</dt><dd>{{ jail.value }} {{ jail.unit }}</dd>
        </dl>
      </div>
    </section>
  </div>
</template>

<style scoped>
.signing-overview {
  display: grid;
  grid-template-columns: minmax(13rem, 1fr) minmax(0, 3fr);
  margin-top: 12px;
}
.signing-rate, .miss-bands { padding: 16px 20px; }
.signing-rate {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 6px;
  border-right: 1px solid var(--hairline);
}
.signing-rate strong {
  font-size: var(--fs-28);
  color: hsl(var(--text));
  line-height: 1.2;
}
.signing-overview { color: hsl(var(--text-2)); font-size: var(--fs-12); }
.signing-overview h2 { color: hsl(var(--text)); font-size: var(--fs-14); font-weight: 700; }
.band-heading, .band-caption {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 10px;
}
.band-heading { min-height: 32px; }
.band-heading h2 span { font-weight: 400; color: hsl(var(--text-2)); }
.band-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  margin: 6px 0 10px;
}
.band-grid button {
  display: grid;
  grid-template-rows: auto 1fr auto;
  text-align: left;
  padding: 4px 10px;
  border-left: 1px solid hsl(var(--line));
}
.band-grid button[aria-pressed='true'], .band-grid button:enabled:hover {
  background: hsl(var(--raise));
  outline: 1px solid hsl(var(--live));
}
.band-grid strong { color: hsl(var(--text)); font-size: var(--fs-20); }
.band-dots {
  display: flex;
  flex-wrap: wrap;
  align-content: end;
  gap: 3px;
  min-height: 34px;
  margin: 6px 0 8px;
}
.band-dots i { width: 8px; height: 8px; background: hsl(var(--info)); }
.band-grid button:first-child i { background: hsl(var(--live)); }
.band-grid button:nth-last-child(-n + 2) i { background: hsl(var(--warn)); }
.uptime-heading select { margin-left: auto; }
.uptime-heading {
  flex-wrap: wrap;
}
.uptime-heading input {
  width: min(100%, 15rem);
}
.uptime-legend {
  border-top: 0;
  border-bottom: 1px solid var(--hairline);
  justify-content: space-between;
}
.uptime-table {
  width: 100%;
  table-layout: fixed;
}
.uptime-table col.validator-column {
  width: 15rem;
}
@media (min-width: 721px) and (max-width: 950px) {
  .uptime-table col.validator-column { width: 11rem; }
}
.uptime-table col.missed-column {
  width: 8rem;
}
.uptime-table col.rate-column {
  width: 9rem;
}
.uptime-table :deep(.who-sub) { white-space: normal; }
.uptime-table th[scope='row'] {
  font: inherit;
  letter-spacing: normal;
  text-transform: none;
  white-space: normal;
}
.uptime-table tbody th {
  border-bottom: 1px solid var(--hairline);
}
.uptime-table :is(th, td):nth-child(2),
.uptime-table :is(th, td):nth-child(3) {
  white-space: nowrap;
}
.uptime-axis {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  letter-spacing: 0;
}
.uptime-series {
  display: flex;
  align-items: stretch;
  gap: 1px;
  min-width: 0;
}
.uptime-series > * {
  flex: 1 1 0;
  min-width: 0;
}
.validator-series {
  height: 14px;
}
.validator-series .is-signed {
  background: hsl(var(--live) / 0.38);
}
.is-nil {
  background: hsl(var(--warn));
}
.is-missed,
.network-series .is-miss {
  background: hsl(var(--danger));
}
.is-none {
  background: hsl(var(--line-strong) / 0.42);
}
.network-series {
  height: 28px;
  border-bottom: 1px solid hsl(var(--line-strong));
}
.network-series > span {
  display: flex;
  flex-direction: column;
  justify-content: end;
}
.network-series .is-none {
  align-self: end;
  height: 4px;
}
.uptime-legend .sw--miss {
  background: hsl(var(--danger));
}
@media (max-width: 830px) {
  .signing-overview { grid-template-columns: 1fr; }
  .signing-rate { border: 0; border-bottom: 1px solid var(--hairline); }
  .signing-rate, .miss-bands { padding: 12px; }
  .band-grid button { padding: 4px; font-size: var(--fs-11); }
  .band-dots { gap: 2px; }
  .band-dots i { width: 5px; height: 5px; }
  .uptime-heading select { margin-left: 0; }
}
@media (max-width: 720px) {
  .uptime-table :is(colgroup, col) {
    display: none;
  }
  .uptime-table,
  .uptime-table :is(thead, tbody) {
    display: block;
  }
  .uptime-table tr {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 4.4rem 5rem;
    align-items: center;
    column-gap: 6px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--hairline);
  }
  .uptime-table thead th:nth-child(n), .uptime-table :is(th, td) {
    white-space: normal;
    border: 0;
    padding: 0;
  }
  .uptime-table tr > :last-child {
    grid-column: 1 / -1;
    margin-top: 7px;
  }
  .uptime-table .network-row > :nth-child(2) {
    grid-column: 2 / -1;
  }
  .uptime-table thead th {
    letter-spacing: 0.04em;
  }
  .uptime-table tbody tr:hover td {
    background: none;
  }
}
</style>
