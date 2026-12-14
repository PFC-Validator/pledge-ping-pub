<script lang="ts" setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { Icon } from '@/plugins/icons';
import { useBaseStore, useBlockchain, useStakingStore } from '@/stores';
import { isCommit } from '@/libs/misc';
import { consensusAddress, consensusHex } from '@/libs/validators';
import { useActiveSet } from '@/composables/useActiveSet';
import { useConsensusPeers } from '@/composables/useConsensusPeers';
import { leadingBlock, NOT_SEEN, observedPower, voteMark, PHASES, readConsensusRpc, stepName, validVoteSets, type VoteSet } from '@/libs/consensus';
import { ago, clock, int, pct, shortHash } from '@/libs/format';
import PageHead from '@/components/PageHead.vue';
import ConsensusUpgrade from '@/components/ConsensusUpgrade.vue';
import ConsensusRoundMatrix from '@/components/ConsensusRoundMatrix.vue';
import ConsensusPeers from '@/components/ConsensusPeers.vue';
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
interface RoundState {
  'height/round/step': string;
  start_time: string;
  proposal_block_hash: string;
  proposer?: { address: string; index: number };
  height_vote_set: VoteSet[];
}
const endpoints = computed(() =>
  (blockchain.current?.endpoints?.rpc || []).map((item) => item.address).filter((item): item is string => !!item),
);
const endpoint = ref('');
const source = ref('');
const observer = computed(() => source.value || endpoints.value[0] || '');
const peers = useConsensusPeers(observer);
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

const voted = (list?: string[]) => (list || []).filter((vote) => vote && vote !== NOT_SEEN).length;
const hasVotes = (set?: VoteSet | null) => !!set && (voted(set.prevotes) > 0 || voted(set.precommits) > 0);

// The last round read with a vote in it. A node votes for about half a second in every block, so most readings
// find none; the last one that did is kept, and named by its block.
const kept = ref<{ state: RoundState; set: VoteSet; at: string } | null>(null);

async function poll() {
  const mine = ++run;
  const chain = props.chain;
  if (document.hidden) {
    timer = window.setTimeout(poll, 500);
    return;
  }
  asked.value = endpoint.value;
  const answer = await readConsensusRpc<{ round_state?: RoundState }>(asked.value, 'consensus_state').catch(() => null);
  // Ignore answers from a different chain or after the page was left.
  if (mine !== run || chain !== props.chain) return;
  const read = answer?.round_state;
  if (read && validVoteSets(read.height_vote_set ?? [])) {
    if (heightOf(read) !== height.value) shownRound.value = null;
    round.value = read;
    source.value = asked.value;
    updated.value = new Date().toISOString();
    failures = 0;
    state.value = 'live';
    const set = setOf(read);
    if (set && hasVotes(set) && shouldKeep(read, set)) {
      kept.value = { state: read, set, at: updated.value };
    }
  } else {
    failures++;
    // Keep the previous reading through one failed request.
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
// Keep the latest round observed with votes and its fullest reading.
function shouldKeep(state: RoundState, set: VoteSet): boolean {
  const before = kept.value;
  if (!before) return true;
  const height = Number(heightOf(state));
  const previousHeight = Number(heightOf(before.state));
  if (height !== previousHeight) return height > previousHeight;
  if (set.round !== before.set.round) return set.round > before.set.round;
  const weight = (item: VoteSet) => voted(item.prevotes) * 2 + voted(item.precommits);
  return weight(set) >= weight(before.set);
}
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
  source.value = '';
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
watch([() => props.chain, endpoints], start);
onMounted(start);
onUnmounted(() => {
  window.clearTimeout(timer);
  run++;
});

/* ---------- who the votes belong to ---------- */

const proposerOf = (item: RoundState | null) => active.value.find((v) => consensusHex(v) === item?.proposer?.address);

/* ---------- the live round ---------- */

const parts = computed(() => (round.value?.['height/round/step'] || '').split('/'));
const height = computed(() => parts.value[0] || '');
const currentRound = computed(() => Number(parts.value[1] || 0));
const step = computed(() => Number(parts.value[2]));
const phaseIndex = computed(() => PHASES.findIndex(({ steps }) => steps.includes(step.value)));
const rounds = computed(() => (round.value?.height_vote_set || []).filter((set) => set.round <= currentRound.value));
// The live round's vote set, or the one chosen among the height's rounds.
const shownRound = ref<number | null>(null);
const live = computed(() => rounds.value.find((set) => set.round === (shownRound.value ?? currentRound.value)) || null);

/* ---------- the round on show ---------- */

// The live round while it has a vote in it or another of its rounds was chosen; otherwise the last one kept.
const showingLive = computed(() => currentRound.value > 0 || shownRound.value !== null || hasVotes(live.value) || !kept.value);
const shownState = computed(() => (showingLive.value ? round.value : kept.value?.state) || null);
const shown = computed(() => (showingLive.value ? live.value : kept.value?.set) || null);
const shownHeight = computed(() => heightOf(shownState.value || ({} as RoundState)));
const sameRound = computed(() => shown.value?.round === Number(shownState.value?.['height/round/step'].split('/')[1]));

const shownProposer = computed(() => sameRound.value ? proposerOf(shownState.value) : undefined);
const matrixRounds = computed(() => {
  const current = Number(shownState.value?.['height/round/step'].split('/')[1]);
  return (shownState.value?.height_vote_set || []).filter((set) => set.round <= current);
});
const matrixValidators = computed(() => peers.validatorSets.value[Number(shownHeight.value)] || []);
const headBlock = computed(() => leadingBlock(shown.value?.precommits || [], matrixValidators.value));
const targetFilter = ref('');
watch([shownHeight, () => shown.value?.round], () => { targetFilter.value = ''; });
const targets = computed(() => {
  const votes = shown.value?.precommits || [];
  const validators = matrixValidators.value;
  const total = validators.reduce((sum, item) => sum + Number(item.voting_power), 0);
  const weighted = total > 0 && votes.length === validators.length;
  const groups = new Map<string, { id: string; label: string; count: number; power: number }>();
  const labels = { block: 'Block', nil: 'Nil', unseen: 'Not seen', received: 'Unknown target', unavailable: 'Unavailable' };
  votes.forEach((raw, index) => {
    const mark = voteMark(raw);
    const id = mark.block || mark.type;
    const group = groups.get(id) || { id, label: mark.block || labels[mark.type], count: 0, power: 0 };
    group.count++;
    if (weighted) group.power += Number(validators[index].voting_power);
    groups.set(id, group);
  });
  const priority = (id: string) => id === headBlock.value?.block ? 0 : id === 'unseen' ? 3 : id === 'nil' ? 2 : 1;
  return [...groups.values()].sort((a, b) => priority(a.id) - priority(b.id) || b.power - a.power)
    .map((group) => ({
      ...group,
      share: weighted ? group.power / total * 100 : null,
      color: group.id === headBlock.value?.block ? 'live'
        : group.id === 'nil' ? 'warn' : group.id === 'unseen' ? 'line-strong' : 'info',
    }));
});
watch(targets, (groups) => {
  if (!groups.some((group) => group.id === targetFilter.value)) targetFilter.value = '';
});
const prevote = computed(() => observedPower(shown.value?.prevotes_bit_array));
const precommit = computed(() => observedPower(shown.value?.precommits_bit_array));
const powerLabel = (value?: number | null) => value == null ? '—' : pct(value);

/* ---------- the latest block, for when no node can be read ---------- */

const header = computed(() => base.latest?.block?.header);
const blockProposer = computed(() => active.value.find((v) => consensusAddress(v) === header.value?.proposer_address));
const commit = computed(() => base.latest?.block?.last_commit);
const signatures = computed(() => commit.value?.signatures || []);
const signed = computed(() => signatures.value.filter((s) => isCommit(s.block_id_flag)).length);
const commitRows = computed(() =>
  active.value.map((validator) => ({
    validator,
    signed: signatures.value.some((s) => s.validator_address === consensusAddress(validator) && isCommit(s.block_id_flag)),
  })),
);
const host = computed(() => observer.value.replace(/^https?:\/\//, ''));

const sub = computed(() => {
  if (state.value === 'refused') return 'Live round state is unavailable. The explorer will keep checking the configured RPC nodes.';
  return '';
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
        <a v-if="peers.snapshot.value" class="btn" href="#consensus-peers">Peers</a>
        <a v-if="matrixRounds.length" class="btn" href="#consensus-validators">Validator votes</a>
        <button v-if="state === 'refused'" type="button" class="btn" @click="start"><Icon icon="mdi:refresh" class="text-base" />Try again</button>
      </template>
    </PageHead>

    <ConsensusUpgrade :height="height" :round="currentRound" :observed="state === 'live' && !!round" />

    <div v-if="state === 'refused'" class="banner consensus-banner" role="status">
      <span class="led led--danger"></span>
      <div class="banner-body">
        <strong>The {{ edition.noun }}’s RPC nodes do not answer this page.</strong>
        <p>
          <template v-if="asked">Last queried RPC: <span class="mono">{{ asked }}</span>.</template>
          <template v-if="header"> The latest known commit is shown below.</template>
        </p>
      </div>
    </div>

    <template v-if="state !== 'refused' && round">
      <div class="round-pair">
        <section class="panel">
          <div class="panel-h consensus-heading">
            <h2>Block #{{ int(height) }} · Round {{ int(currentRound) }}</h2>
            <span class="meta">{{ host }} · {{ ago(updated) }}</span>
          </div>
          <div class="panel-b">
            <ol class="phase-strip" aria-label="Consensus phases">
              <li v-for="(phase, index) in PHASES" :key="phase.name"
                :class="{ 'is-past': phaseIndex > index }" :aria-current="phaseIndex === index ? 'step' : undefined">
                {{ phaseIndex === index ? stepName(step) : phase.name }}
              </li>
            </ol>
            <p v-if="phaseIndex < 0" class="note">{{ stepName(step) }}</p>
            <div class="round-select">
              <strong>Precommits · #{{ int(shownHeight) }} · Round {{ int(shown?.round) }}</strong>
              <select v-if="rounds.length > 1 || shownRound !== null" v-model="shownRound" class="select select-sm" aria-label="Round to inspect">
                <option :value="null">Follow live</option>
                <option v-for="set in rounds" :key="set.round" :value="set.round">Round {{ int(set.round) }}</option>
              </select>
              <span v-if="!showingLive" class="dim">Earlier snapshot · {{ ago(kept?.at) }}</span>
            </div>
            <template v-if="shown">
              <div class="power-statement">
                <strong class="num" :class="{ 't-live': headBlock && headBlock.power > 200 / 3, 't-warn': headBlock && headBlock.power <= 200 / 3 && shown.round > 0 }">{{ powerLabel(headBlock?.power) }}</strong>
                <span>{{ headBlock ? 'observed for the leading block' : 'Block power unavailable' }}</span>
                <span v-if="showingLive && state === 'live'" class="dim">Needs more than ⅔</span>
                <span v-else class="dim">Partial reading from the observer</span>
              </div>
              <div v-if="targets.length && targets[0].share !== null" class="target-bar" aria-hidden="true">
                <span v-for="target in targets" :key="target.id"
                  :style="{ width: target.share + '%', background: 'hsl(var(--' + target.color + '))' }"></span>
              </div>
              <div class="target-key" role="group" aria-label="Filter validators by precommit">
                <button v-for="target in targets" :key="target.id" type="button"
                  :aria-pressed="targetFilter === target.id" aria-controls="consensus-validators"
                  @click="targetFilter = targetFilter === target.id ? '' : target.id">
                  <i :style="{ background: 'hsl(var(--' + target.color + '))' }"></i>
                  {{ target.label }} · <b>{{ target.count }}</b> <span v-if="target.share !== null">{{ pct(target.share) }}</span>
                </button>
              </div>
              <div class="observed">
                <span>Prevotes <b>{{ powerLabel(prevote) }}</b> · {{ voted(shown.prevotes) }}/{{ shown.prevotes?.length }}</span>
                <span>Precommits <b>{{ powerLabel(precommit) }}</b> · {{ voted(shown.precommits) }}/{{ shown.precommits?.length }}</span>
                <span class="dim">Includes nil votes</span>
              </div>
            </template>
            <p v-else class="note">Waiting for the observer’s vote set.</p>
          </div>
          <div v-if="sameRound && shownState" class="panel-f">
            <span>Proposer
              <RouterLink v-if="shownProposer" :to="`/${chain}/staking/${shownProposer.operator_address}`">{{ shownProposer.description?.moniker }}</RouterLink>
              <span v-else>unavailable</span>
            </span>
            <span v-if="shownState.proposal_block_hash" class="num" :title="shownState.proposal_block_hash">{{ shortHash(shownState.proposal_block_hash) }}</span>
            <span>Started {{ clock(shownState.start_time) }}</span>
          </div>
        </section>
        <ConsensusPeers id="consensus-peers" :source="host" :report="peers.snapshot.value" :names="peers.names.value"
          :updated="peers.updated.value" :unavailable="peers.unavailable.value" />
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
          <dt>Previous commit</dt>
          <dd>{{ commit?.height ? `#${int(commit.height)}` : '—' }}</dd>
        </div>
        <div>
          <dt>Block time</dt>
          <dd>{{ ago(header.time) }}</dd>
        </div>
      </dl>

      <div class="cols cols-2 fallback-grid">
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
          <div class="panel-h"><h2>Commit signatures</h2><span class="meta">#{{ int(commit?.height) }} · {{ signed }} of {{ signatures.length }} signed</span></div>
          <ul v-if="signatures.length && commitRows.length" class="list">
            <li v-for="row in commitRows" :key="row.validator.operator_address" class="li">
              <ValidatorWho :validator="row.validator" />
              <span class="li-side">
                <span v-if="row.signed" class="status t-live"><span class="led"></span>Signed</span>
                <span v-else class="status status--danger"><span class="led led--danger"></span>Missed</span>
              </span>
            </li>
          </ul>
          <Empty v-else icon="mdi:vote-outline" :title="signatures.length ? 'No validator set returned' : 'No commit signatures returned'">
            {{ signed }} of {{ signatures.length }} signatures are on the block. The {{ edition.noun }}’s API has not said which validator each belongs to.
          </Empty>
        </section>
      </div>
    </template>

    <div v-else class="cols">
      <section class="panel">
        <Empty
          icon="mdi:cube-outline"
          :title="state === 'refused' ? 'Latest block unavailable' : `Waiting for the ${edition.noun}’s latest block…`"
        />
      </section>
    </div>
    <div class="cols">
      <ConsensusPeers
        v-if="state === 'refused' || !round"
        id="consensus-peers"
        :source="host"
        :report="peers.snapshot.value"
        :names="peers.names.value"
        :updated="peers.updated.value"
        :unavailable="peers.unavailable.value"
      />
      <ConsensusRoundMatrix
        id="consensus-validators"
        v-if="matrixRounds.length"
        :height="shownHeight"
        :rounds="matrixRounds"
        :selected="shown?.round"
        :target="targetFilter"
        :leading="headBlock?.block"
        @clear-target="targetFilter = ''"
        :interactive="state === 'live' && showingLive"
        :stale="state !== 'live' || !showingLive"
        :validators="matrixValidators"
        :staking="staking.validators"
        :chain="chain"
        @select="shownRound = $event"
      />
    </div>
  </div>
</template>

<style scoped>
.consensus-heading {
  flex-wrap: wrap;
  gap: 5px 14px;
}
.consensus-heading .meta {
  white-space: normal;
  overflow-wrap: anywhere;
}
.phase-strip {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 4px;
}
.phase-strip li {
  padding: 7px 4px;
  overflow-wrap: anywhere;
  border-top: 3px solid hsl(var(--line-strong));
  color: hsl(var(--text-2));
  font-size: var(--fs-12);
}
.phase-strip .is-past {
  border-color: hsl(var(--live) / 0.45);
}
.phase-strip [aria-current] {
  border-color: hsl(var(--live));
  color: hsl(var(--live-text));
  font-weight: 700;
  background: hsl(var(--live) / 0.07);
}
.round-pair {
  display: grid;
  grid-template-columns: minmax(0, 1.8fr) minmax(21rem, 1fr);
  gap: 12px;
  margin-top: 12px;
}
.round-select, .power-statement, .target-key, .observed {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  align-items: center;
}
.round-select { justify-content: space-between; margin: 14px 0 5px; }
.power-statement { align-items: baseline; }
.power-statement strong { font-size: 1.75rem; }
.power-statement .dim { margin-left: auto; }
.target-bar {
  display: flex;
  height: 24px;
  position: relative;
  margin: 10px 0;
}
.target-bar::after {
  content: '';
  position: absolute;
  inset-block: -5px;
  left: calc(200% / 3);
  border-left: 2px solid hsl(var(--text));
}
.target-key { gap: 6px; }
.target-key button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 7px;
  border: 1px solid hsl(var(--line));
  border-radius: 3px;
  font: 500 var(--fs-12) var(--mono);
}
.target-key i { width: 9px; height: 9px; }
.target-key button:hover, .target-key [aria-pressed='true'] { border-color: hsl(var(--live)); background: hsl(var(--raise)); }
.target-key span, .observed { color: hsl(var(--text-2)); }
.observed { font-size: var(--fs-12); margin-top: 12px; }
.observed b { color: hsl(var(--text)); font-family: var(--mono); }
@media (max-width: 980px) {
  .round-pair { grid-template-columns: minmax(0, 1fr); }
}
#consensus-peers,
#consensus-validators {
  scroll-margin-top: calc(var(--topbar-h) + var(--rail-h) + var(--tabs-h) + 12px);
}
.consensus-banner {
  margin-top: 12px;
}
.fallback-grid {
  align-items: start;
}
@media (max-width: 640px) {
  .phase-strip {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    row-gap: 8px;
  }
}
</style>
