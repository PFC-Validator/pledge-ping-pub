<script lang="ts" setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { Icon } from '@/plugins/icons';
import { useBaseStore, useBlockchain, useStakingStore } from '@/stores';
import { isCommit } from '@/libs/misc';
import { byConsensus, consensusAddress, consensusHex } from '@/libs/validators';
import { useActiveSet } from '@/composables/useActiveSet';
import { ago, clock, int, pct, shortHash } from '@/libs/format';
import PageHead from '@/components/PageHead.vue';
import ValidatorWho from '@/components/ValidatorWho.vue';
import Empty from '@/components/Empty.vue';
import { edition } from '@/libs/edition';

const props = defineProps(['chain']);

const base = useBaseStore();
const blockchain = useBlockchain();
const staking = useStakingStore();
const { active } = useActiveSet();

/* ---------- the round state, from the lane's RPC node ---------- */

// What an RPC node reports of the height it is working on.
interface VoteSet {
  round: number;
  prevotes: string[];
  prevotes_bit_array: string;
  precommits: string[];
  precommits_bit_array: string;
}
interface RoundState {
  'height/round/step': string;
  start_time: string;
  proposal_block_hash: string;
  proposer?: { address: string; index: number };
  height_vote_set: VoteSet[];
}
interface RpcReply<T> {
  result?: { round_state?: T };
  error?: { message?: string };
}
// The step numbers a node reports, by name. The names are Tendermint's.
const STEPS: Record<string, string> = {
  '1': 'New height',
  '2': 'New round',
  '3': 'Propose',
  '4': 'Prevote',
  '5': 'Precommit',
  '6': 'Commit',
};
const NIL = 'nil-Vote';

const endpoints = computed(() =>
  (blockchain.current?.endpoints?.rpc || []).map((item) => item.address).filter((item): item is string => !!item),
);
const endpoint = ref('');
// The node the last request went to.
const asked = ref('');
// A node is being asked, is answering, or none of the lane's nodes lets this page read it.
const state = ref<'reading' | 'live' | 'refused'>('reading');
const round = ref<RoundState | null>(null);
const updated = ref('');

let timer: number | undefined;
let run = 0;
let failures = 0;
// When fast reading began, for the round being read.
let quickSince = 0;

const voted = (list?: string[]) => (list || []).filter((vote) => vote && vote !== NIL).length;
const hasVotes = (set?: VoteSet | null) => !!set && (voted(set.prevotes) > 0 || voted(set.precommits) > 0);

// The last round read with a vote in it. A node votes for about half a second in every block, so most readings
// find none; the last one that did is kept, and named by its block.
const kept = ref<{ state: RoundState; set: VoteSet; at: string } | null>(null);

async function poll() {
  const mine = ++run;
  const chain = props.chain;
  let reply: RpcReply<RoundState> | null = null;
  // Nothing is asked for while the tab is hidden.
  if (!document.hidden) {
    try {
      asked.value = endpoint.value;
      const response = await fetch(`${asked.value}/consensus_state`);
      reply = response.ok ? ((await response.json()) as RpcReply<RoundState>) : null;
    } catch (error) {
      // A node that refuses the page, or does not answer, is reported by the state below.
    }
  }
  // Another lane was opened, or the page was left, while the node was being asked.
  if (mine !== run || chain !== props.chain) return;

  const read = reply?.result?.round_state;
  if (read) {
    round.value = read;
    updated.value = new Date().toISOString();
    failures = 0;
    state.value = 'live';
    const set = setOf(read);
    const weight = (item: VoteSet) => voted(item.prevotes) * 2 + voted(item.precommits);
    // The round is kept when it is of a later block than the one kept, or fuller than the one kept of its own.
    const heightNow = Number(heightOf(read));
    if (set && hasVotes(set) && (!kept.value || heightNow > Number(heightOf(kept.value.state)) || weight(set) >= weight(kept.value.set))) {
      kept.value = { state: read, set, at: updated.value };
    }
  } else {
    round.value = null;
    failures++;
    // One missed reading may be a block changing under the request. More than that is a node this page cannot read.
    if (failures > 1) state.value = 'refused';
    // The lane's next node is asked next time, in a circle, so one that starts answering is picked up.
    if (endpoints.value.length) endpoint.value = endpoints.value[(endpoints.value.indexOf(endpoint.value) + 1) % endpoints.value.length];
  }
  // A node proposes and votes for less than half a second in every block, so the round is read twice a second,
  // and twice that while it is proposing or voting. Fast reading is capped, so a round that stalls is not hammered.
  const voting = Number(parts.value[2]) >= 3;
  quickSince = voting ? quickSince || Date.now() : 0;
  const quick = voting && Date.now() - quickSince < 8000;
  timer = window.setTimeout(poll, quick ? 250 : 500);
}

const heightOf = (item: RoundState) => (item['height/round/step'] || '').split('/')[0] || '';
// The vote set of the round a state is in.
const setOf = (item: RoundState) => {
  const current = Number((item['height/round/step'] || '').split('/')[1] || 0);
  return item.height_vote_set?.find((set) => set.round === current) || null;
};

function start() {
  window.clearTimeout(timer);
  run++;
  failures = 0;
  state.value = 'reading';
  round.value = null;
  kept.value = null;
  shownRound.value = null;
  quickSince = 0;
  endpoint.value = endpoints.value[0] || '';
  if (!endpoint.value) {
    state.value = 'refused';
    return;
  }
  poll();
}
watch(() => props.chain, start);
onMounted(start);
onUnmounted(() => {
  window.clearTimeout(timer);
  run++;
});

/* ---------- who the votes belong to ---------- */

// The addresses of the validator set in the order votes are counted in: by voting power, largest first, as the
// lane's node lists them.
const order = ref<string[]>([]);
watch(
  () => props.chain,
  async (chain) => {
    order.value = [];
    try {
      const page = await base.fetchLatestValidators();
      if (chain === props.chain) order.value = (page?.validators || []).map((item) => item.address);
    } catch (error) {
      // Votes stay numbered by position until the node answers.
    }
  },
  { immediate: true },
);
const inOrder = computed(() => order.value.map((address) => byConsensus(staking.validators, address)));
const proposerOf = (item: RoundState | null) => active.value.find((v) => consensusHex(v) === item?.proposer?.address);

/* ---------- the live round ---------- */

const parts = computed(() => (round.value?.['height/round/step'] || '').split('/'));
const height = computed(() => parts.value[0] || '');
const currentRound = computed(() => Number(parts.value[1] || 0));
const step = computed(() => STEPS[parts.value[2]] || (parts.value[2] ? `Step ${parts.value[2]}` : '—'));
const rounds = computed(() => round.value?.height_vote_set || []);
// The live round's vote set, or the one chosen among the height's rounds.
const shownRound = ref<number | null>(null);
const live = computed(() => rounds.value.find((set) => set.round === (shownRound.value ?? currentRound.value)) || null);
const onRound = (set: VoteSet) => (shownRound.value ?? currentRound.value) === set.round;
const prevotePower = computed(() => powerOf(live.value?.prevotes_bit_array));
const precommitPower = computed(() => powerOf(live.value?.precommits_bit_array));

/* ---------- the round on show ---------- */

// The live round while it has a vote in it or another of its rounds was chosen; otherwise the last one kept.
const showingLive = computed(() => shownRound.value !== null || hasVotes(live.value) || !kept.value);
const shownState = computed(() => (showingLive.value ? round.value : kept.value?.state) || null);
const shown = computed(() => (showingLive.value ? live.value : kept.value?.set) || null);
const shownHeight = computed(() => heightOf(shownState.value || ({} as RoundState)));
const shownStep = computed(() => {
  const number = (shownState.value?.['height/round/step'] || '').split('/')[2];
  return STEPS[number] || (number ? `Step ${number}` : '—');
});

const rowsOf = (set: VoteSet | null) => {
  if (!set) return [];
  const precommits = set.precommits || [];
  return (set.prevotes || []).map((vote, index) => ({
    index,
    validator: inOrder.value[index],
    prevote: !!vote && vote !== NIL,
    precommit: !!precommits[index] && precommits[index] !== NIL,
  }));
};
const rows = computed(() => rowsOf(shown.value));
const shownProposer = computed(() => proposerOf(shownState.value));

// The voting power behind an array of votes, from the count its line ends with: "BA{7:xxxxxxx} 103630936/103630936 = 1.00".
function powerOf(bitArray?: string): { voted: number; total: number } | null {
  const match = /(\d+)\/(\d+)/.exec(bitArray || '');
  return match ? { voted: Number(match[1]), total: Number(match[2]) } : null;
}
// That power as a percentage.
const powerPct = (power: { voted: number; total: number } | null) => (power && power.total ? pct((power.voted / power.total) * 100, 0) : '');
const shownPrevotePower = computed(() => powerOf(shown.value?.prevotes_bit_array));
const shownPrecommitPower = computed(() => powerOf(shown.value?.precommits_bit_array));

/* ---------- the latest block, for when no node can be read ---------- */

const header = computed(() => base.latest?.block?.header);
const blockProposer = computed(() => active.value.find((v) => consensusAddress(v) === header.value?.proposer_address));
const signatures = computed(() => base.latest?.block?.last_commit?.signatures || []);
const signed = computed(() => signatures.value.filter((s) => isCommit(s.block_id_flag)).length);
const commitRows = computed(() =>
  active.value.map((validator) => ({
    validator,
    signed: signatures.value.some((s) => s.validator_address === consensusAddress(validator) && isCommit(s.block_id_flag)),
  })),
);
const host = computed(() => asked.value.replace(/^https?:\/\//, ''));

const sub = computed(() => {
  if (state.value === 'refused') return `The ${edition.noun}’s RPC nodes are not letting this page read their round state. The latest block’s signatures are shown instead.`;
  return `The round the ${edition.noun} is in, as its RPC node reports it. Voting lasts about half a second of each block, so the last round read with votes stays on show.`;
});
</script>

<route>
  {
    meta: {
      i18n: 'consensus'
    }
  }
</route>

<template>
  <div>
    <PageHead page="Consensus" :sub="sub">
      <template #actions>
        <span class="status" :class="state === 'live' ? 't-live' : state === 'refused' ? 'status--danger' : 'status--idle'">
          <span class="led" :class="{ 'led--danger': state === 'refused', 'led--idle': state === 'reading' }"></span>
          {{ state === 'live' ? 'Live' : state === 'reading' ? 'Reading' : 'No answer' }}
        </span>
        <button v-if="state === 'refused'" type="button" class="btn" @click="start"><Icon icon="mdi:refresh" class="text-base" />Try again</button>
      </template>
    </PageHead>

    <div v-if="state === 'refused'" class="banner" role="status">
      <span class="led led--danger"></span>
      <div class="banner-body">
        <strong>The {{ edition.noun }}’s RPC nodes do not answer this page.</strong>
        <p>
          The last one asked was <span class="mono">{{ host }}</span>. An RPC node lets a browser read it only when its
          <code>cors_allowed_origins</code> holds this site. Until the {{ edition.noun }}’s nodes do, this page can show the latest block’s
          signatures, which come from the {{ edition.noun }}’s API, and not the round being worked.
        </p>
      </div>
    </div>

    <template v-if="state !== 'refused' && round">
      <dl class="readout">
        <div>
          <dt>Height / round</dt>
          <dd class="lead wrap">#{{ int(height) }}<small> / {{ int(currentRound) }}</small></dd>
        </div>
        <div>
          <dt>Step</dt>
          <dd>{{ step }}</dd>
        </div>
        <div>
          <dt>Proposer</dt>
          <dd>
            <RouterLink v-if="proposerOf(round)" :to="`/${chain}/staking/${proposerOf(round)?.operator_address}`">{{ proposerOf(round)?.description?.moniker }}</RouterLink>
            <span v-else class="dim">Not chosen yet</span>
          </dd>
        </div>
        <div>
          <dt>Prevotes</dt>
          <dd>
            {{ int(voted(live?.prevotes)) }}<small> of {{ int(live?.prevotes?.length) }}</small>
            <small v-if="prevotePower"> · {{ powerPct(prevotePower) }} of power</small>
          </dd>
        </div>
        <div>
          <dt>Precommits</dt>
          <dd>
            {{ int(voted(live?.precommits)) }}<small> of {{ int(live?.precommits?.length) }}</small>
            <small v-if="precommitPower"> · {{ powerPct(precommitPower) }} of power</small>
          </dd>
        </div>
        <div>
          <dt>Read</dt>
          <dd>{{ ago(updated) }}<small> · {{ int(rounds.length) }} round{{ rounds.length === 1 ? '' : 's' }}</small></dd>
        </div>
      </dl>

      <div class="cols cols-2">
        <section class="panel">
          <div class="panel-h">
            <h2>Round {{ int(shown?.round) }}</h2>
            <span class="meta mono">
              Block #{{ int(shownHeight) }} · {{ host }}
              <template v-if="!showingLive"> · as read {{ ago(kept?.at) }}</template>
            </span>
          </div>
          <dl class="kv panel-b">
            <dt>Step</dt>
            <dd>{{ shownStep }}</dd>
            <dt>Started</dt>
            <dd v-if="shownState">{{ clock(shownState.start_time) }}<span class="dim"> · {{ ago(shownState.start_time) }}</span></dd>
            <dd v-else class="dim">—</dd>
            <dt>Prevotes</dt>
            <dd>
              <span class="bits" role="img" :aria-label="`${voted(shown?.prevotes)} of ${shown?.prevotes?.length} validators prevoted`">
                <i v-for="(vote, i) in shown?.prevotes" :key="i" :class="{ 'is-set': vote && vote !== NIL }"></i>
              </span>
              <span class="num">{{ int(voted(shown?.prevotes)) }} of {{ int(shown?.prevotes?.length) }}</span>
              <span v-if="shownPrevotePower" class="dim"> · {{ powerPct(shownPrevotePower) }} of power</span>
            </dd>
            <dt>Precommits</dt>
            <dd>
              <span class="bits" role="img" :aria-label="`${voted(shown?.precommits)} of ${shown?.precommits?.length} validators precommitted`">
                <i v-for="(vote, i) in shown?.precommits" :key="i" :class="{ 'is-set': vote && vote !== NIL }"></i>
              </span>
              <span class="num">{{ int(voted(shown?.precommits)) }} of {{ int(shown?.precommits?.length) }}</span>
              <span v-if="shownPrecommitPower" class="dim"> · {{ powerPct(shownPrecommitPower) }} of power</span>
            </dd>
            <dt>Proposal</dt>
            <dd>
              <span v-if="shownState?.proposal_block_hash" class="hash"><span>{{ shownState.proposal_block_hash }}</span></span>
              <span v-else class="dim">No block proposed in this round</span>
            </dd>
          </dl>
        </section>

        <section class="panel">
          <div class="panel-h">
            <h2>Votes by validator</h2>
            <div v-if="showingLive && rounds.length > 1" class="seg" role="group" aria-label="Round">
              <button v-for="set in rounds" :key="set.round" type="button" :aria-pressed="onRound(set)" @click="shownRound = set.round">
                Round {{ int(set.round) }}<span class="count">{{ voted(set.prevotes) }}</span>
              </button>
            </div>
            <span v-else class="meta">{{ showingLive ? 'Live' : 'Last round with votes' }}</span>
          </div>
          <ul v-if="rows.length" class="list">
            <li v-for="row in rows" :key="row.index" class="li">
              <ValidatorWho
                v-if="row.validator"
                :validator="row.validator"
                :sub="row.validator.operator_address === shownProposer?.operator_address ? 'Proposer' : ''"
              />
              <span v-else class="who">
                <span class="mg">{{ row.index + 1 }}</span>
                <span class="who-text"><span class="who-name dim">Validator #{{ row.index + 1 }}</span></span>
              </span>
              <span class="li-side">
                <span class="status" :class="row.prevote ? 't-live' : 'status--idle'"><span class="led" :class="{ 'led--idle': !row.prevote }"></span>Prevote</span>
                <span class="status" :class="row.precommit ? 't-live' : 'status--idle'"><span class="led" :class="{ 'led--idle': !row.precommit }"></span>Precommit</span>
              </span>
            </li>
          </ul>
          <Empty v-else icon="mdi:vote-outline" title="No votes read yet">
            The node has not reported a vote for this block. Voting lasts about half a second of each block, and the page
            keeps the last round it read with one.
          </Empty>
          <div class="panel-f">
            <span>Each validator answers a round with a prevote and then a precommit. More than two thirds of the voting power precommitting one block commits it.</span>
          </div>
        </section>
      </div>
    </template>

    <template v-else-if="state === 'refused' && header">
      <dl class="readout">
        <div>
          <dt>Latest block</dt>
          <dd class="lead">#{{ int(header.height) }}</dd>
        </div>
        <div>
          <dt>Proposer</dt>
          <dd>
            <RouterLink v-if="blockProposer" :to="`/${chain}/staking/${blockProposer.operator_address}`">{{ blockProposer.description?.moniker }}</RouterLink>
            <span v-else class="dim">—</span>
          </dd>
        </div>
        <div>
          <dt>Signatures</dt>
          <dd>{{ int(signed) }}<small> of {{ int(signatures.length) }}</small></dd>
        </div>
        <div>
          <dt>Block time</dt>
          <dd>{{ ago(header.time) }}</dd>
        </div>
      </dl>

      <div class="cols cols-2">
        <section class="panel">
          <div class="panel-h"><h2>Latest block</h2><span class="meta">From the {{ edition.noun }}’s API</span></div>
          <dl class="kv panel-b">
            <dt>Height</dt>
            <dd><RouterLink class="id" :to="`/${chain}/block/${header.height}`">#{{ int(header.height) }}</RouterLink></dd>
            <dt>Time</dt>
            <dd>{{ clock(header.time) }}<span class="dim"> · {{ ago(header.time) }}</span></dd>
            <dt>Proposer</dt>
            <dd>{{ blockProposer?.description?.moniker || shortHash(header.proposer_address) }}</dd>
            <dt>Block</dt>
            <dd><span class="hash"><span>{{ base.latest?.block_id?.hash }}</span></span></dd>
          </dl>
        </section>

        <section class="panel">
          <div class="panel-h"><h2>Signatures by validator</h2><span class="meta">{{ signed }} of {{ signatures.length }} signed</span></div>
          <ul v-if="commitRows.length" class="list">
            <li v-for="row in commitRows" :key="row.validator.operator_address" class="li">
              <ValidatorWho :validator="row.validator" />
              <span class="li-side">
                <span v-if="row.signed" class="status t-live"><span class="led"></span>Signed</span>
                <span v-else class="status status--danger"><span class="led led--danger"></span>Missed</span>
              </span>
            </li>
          </ul>
          <Empty v-else icon="mdi:vote-outline" title="No validator set returned">
            {{ signed }} of {{ signatures.length }} signatures are on the block. The {{ edition.noun }}’s API has not said which validator each belongs to.
          </Empty>
        </section>
      </div>
    </template>

    <div v-else class="cols">
      <section class="panel"><Empty icon="mdi:cube-outline" :title="`Waiting for the ${edition.noun}’s latest block…`" /></section>
    </div>
  </div>
</template>
