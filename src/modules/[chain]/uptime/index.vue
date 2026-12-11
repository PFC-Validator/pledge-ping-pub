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

const heights = computed(() => Object.keys(seen.value).sort((a, b) => Number(a) - Number(b)));
const window = computed(() => Number(slashing.value.signed_blocks_window || 0));
const minimum = computed(() => Number(slashing.value.min_signed_per_window || 0));
const jail = computed(() => span(slashing.value.downtime_jail_duration));

function mark(block: Block) {
  const height = String(block?.block?.header?.height || '');
  // Marks are kept by validator, so a block is only marked once the lane's active set is known.
  if (!height || seen.value[height] || !active.value.length) return;
  const signatures = block.block?.last_commit?.signatures || [];
  active.value.forEach((validator) => {
    const key = consensusAddress(validator);
    const signature = signatures.find((s) => s.validator_address === key);
    // No answer in time is kept as an entry of its own, and is a miss the same as no entry.
    const flag = signature?.block_id_flag;
    ((marks.value[key] ||= {})[height] = !signature ? 'missed' : isCommit(flag) ? 'signed' : isNil(flag) ? 'nil' : 'missed');
  });
  seen.value[height] = true;
  // Only the latest blocks are kept.
  for (const old of heights.value.slice(0, -SHOWN)) {
    delete seen.value[old];
    Object.values(marks.value).forEach((trail) => delete trail[old]);
  }
}

/* ---------- what the lane does not load with the shell ---------- */

// The blocks the explorer has not seen, the oldest first, are read from the lane's node ten at a time.
let run = 0;
async function backfill() {
  const mine = ++run;
  const chain = props.chain;
  const head = Math.max(Number(base.latest?.block?.header?.height || 0), ...heights.value.map(Number));
  if (!head) return;
  const wanted: number[] = [];
  for (let height = Math.max(head - SHOWN + 1, 1); height < head; height++) {
    if (!seen.value[height]) wanted.push(height);
  }
  reading.value = true;
  for (let i = 0; i < wanted.length; i += BATCH) {
    const blocks = await Promise.all(
      wanted.slice(i, i + BATCH).map((height) =>
        blockchain.node?.block(height).catch(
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
  if (chain !== props.chain) return;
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
});
watch(
  () => props.chain,
  () => {
    run++;
    stop?.();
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

const rows = computed(() => {
  const term = keyword.value.trim().toLowerCase();
  return active.value
    .filter((validator) => !term || (validator.description?.moniker || '').toLowerCase().includes(term))
    .map((validator) => {
      const key = consensusAddress(validator);
      const trail = marks.value[key] || {};
      const info = signing.value[key];
      const missed = Number(info?.missed_blocks_counter || 0);
      const list = heights.value.map((height): Mark | 'none' => trail[height] || 'none');
      const read = list.filter((item) => item !== 'none');
      const until = jailedUntil(info);
      return {
        validator,
        key,
        list,
        read: read.length,
        signed: read.filter((item) => item === 'signed').length,
        missed,
        // Blocks signed in the slashing window, as a rate. Null until the window and the count are known.
        uptime: window.value && info ? (window.value - missed) / window.value : null,
        until,
        jailed: until > Date.now(),
        tombstoned: !!info?.tombstoned,
      };
    });
});

const missedTotal = computed(() => rows.value.reduce((sum, row) => sum + row.missed, 0));
const jailed = computed(() => rows.value.filter((row) => row.jailed).length);
// What of the blocks read the whole set signed.
const signedRate = computed(() => {
  const read = rows.value.reduce((sum, row) => sum + row.read, 0);
  return read ? rows.value.reduce((sum, row) => sum + row.signed, 0) / read : null;
});
// The window as a span of time, once the lane has shown how fast it produces blocks.
const windowSpan = computed(() => (window.value && base.recents.length >= 2 ? duration(window.value * base.blocktime) : ''));

const sub = computed(() => {
  if (!window.value || !minimum.value) return 'Each validator’s signing, block by block, and where it stands in the slashing window.';
  const unit = { mins: 'minute', hours: 'hour', days: 'day' }[jail.value.unit] || jail.value.unit;
  const period = jail.value.value === '—' ? '' : `${jail.value.value} ${unit}${jail.value.value === '1' ? '' : 's'}`;
  return `Each validator must sign ${percent(minimum.value)} of every ${int(window.value)}-block window.${
    period ? ` One that signs less is jailed for ${period}.` : ''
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

    <dl class="readout">
      <div>
        <dt>Window</dt>
        <dd class="lead">{{ int(window) }}<small> blocks</small></dd>
      </div>
      <div>
        <dt>Minimum signed</dt>
        <dd class="lead">{{ percent(minimum) }}</dd>
      </div>
      <div>
        <dt>Window lasts</dt>
        <dd>{{ windowSpan || '—' }}</dd>
      </div>
      <div>
        <dt>Jail period</dt>
        <dd>{{ jail.value }}<small v-if="jail.unit"> {{ jail.unit }}</small></dd>
      </div>
      <div>
        <dt>Validators</dt>
        <dd>{{ int(active.length) }}<small v-if="jailed"> · {{ jailed }} jailed</small></dd>
      </div>
      <div>
        <dt>Missed in window</dt>
        <dd>{{ int(missedTotal) }}<small> of {{ int(window * active.length) }}</small></dd>
      </div>
      <div>
        <dt>Signed, last {{ int(heights.length) }}</dt>
        <dd>{{ signedRate === null ? '—' : percent(signedRate) }}<small> of the set</small></dd>
      </div>
    </dl>

    <div class="cols">
      <section class="panel">
        <div class="panel-h">
          <h2>Signed blocks</h2>
          <input v-model="keyword" class="input input-sm" type="search" placeholder="Filter validators" aria-label="Filter validators" />
          <span class="meta">
            <template v-if="reading">Reading the last {{ SHOWN }} blocks…</template>
            <template v-else-if="heights.length">#{{ int(heights[0]) }} to #{{ int(heights[heights.length - 1]) }}</template>
          </span>
        </div>

        <Empty v-if="!active.length" icon="mdi:account-supervisor-circle" title="No validators returned">
          This {{ edition.noun }}'s nodes and its API have not returned the active set. Nothing can be marked until one of them does.
        </Empty>
        <Empty v-else-if="!rows.length" icon="mdi:magnify" title="No validator matches">
          No validator on this {{ edition.noun }} is named “{{ keyword }}”.
        </Empty>
        <div v-else class="tscroll">
          <table class="tbl">
            <thead>
              <tr>
                <th scope="col">Validator</th>
                <th scope="col">Last {{ heights.length }} blocks</th>
                <th scope="col" class="r">Missed</th>
                <th scope="col" class="r">Window</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in rows" :key="row.key">
                <td>
                  <ValidatorWho
                    :validator="row.validator"
                    :sub="row.jailed ? `Jailed until ${clock(row.until)}` : row.tombstoned ? 'Tombstoned' : ''"
                  />
                </td>
                <td>
                  <div class="ubars-wrap">
                    <div class="ubars" role="img" :aria-label="`${row.signed} of ${row.read} blocks read were signed`">
                      <i v-for="(item, i) in row.list" :key="heights[i]" :class="{ 'is-nil': item === 'nil', 'is-miss': item === 'missed', 'is-none': item === 'none' }"></i>
                    </div>
                  </div>
                </td>
                <td class="r num" :class="{ 't-warn': row.missed, dim: !row.missed }">{{ int(row.missed) }}</td>
                <td class="r num">{{ row.uptime === null ? '—' : percent(row.uptime) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="panel-f">
          <div class="legend">
            <span><i class="sw sw--live"></i>Signed</span>
            <span><i class="sw sw--nil"></i>Nil vote</span>
            <span><i class="sw sw--miss"></i>Missed</span>
            <span><i class="sw sw--none"></i>Not read</span>
          </div>
          <span>Missed counts the {{ int(window) }}-block window. A nil vote is an answer that did not commit the block.</span>
        </div>
      </section>
    </div>
  </div>
</template>
