<script setup lang="ts">
import ArchiveVotes from '@/components/ArchiveVotes.vue';
import { archiveFor } from '@/libs/archive';
import { computed, nextTick, onUnmounted, ref, shallowRef, watch } from 'vue';
import { MdPreview } from 'md-editor-v3';
import 'md-editor-v3/lib/preview.css';
import { Icon } from '@/plugins/icons';
import { useBaseStore, useFormatter, useGovStore, useStakingStore, useWalletStore, useVote } from '@/stores';
import { countsOf, messagesOf, sharesOf, turnoutOf, typeOf, type Message } from '@/libs/gov';
import { duration } from '@/libs/lanes';
import { byVoter, lobbyNamed, lobbyOf, voterOf, weightsOf, type Option, type ValidatorVoteFilter } from '@/libs/floor';
import { OPTION_NAMES, OPTIONS } from '@/libs/vote';
import { ago, clock, int, pct, short } from '@/libs/format';
import { PageRequest, type GovProposal, type GovVote, type PaginatedProposalDeposit, type Pagination } from '@/types';
import PageHead from '@/components/PageHead.vue';
import Empty from '@/components/Empty.vue';
import PaginationBar from '@/components/PaginationBar.vue';
import VoteFloor from '@/components/VoteFloor.vue';
import ThresholdBar from '@/components/ThresholdBar.vue';
import { useActiveSet } from '@/composables/useActiveSet';
import ConnectButton from '@/components/ConnectButton.vue';
import VoteDialog from '@/components/VoteDialog.vue';
import { edition } from '@/libs/edition';

const props = defineProps(['proposal_id', 'chain']);

const gov = useGovStore();
const staking = useStakingStore();
const format = useFormatter();
const base = useBaseStore();
const wallet = useWalletStore();
// The vote the reader casts, reviewed and signed from this page.
const vote = useVote();

const proposal = ref<GovProposal | null>(null);
// The lane's API did not return it.
const missing = ref(false);
const deposits = ref<PaginatedProposalDeposit | null>(null);
const votes = ref<GovVote[]>([]);
const voteTotal = ref<string | undefined>();
// The connected address's vote: undefined until it is known, null when it has not voted.
const myVote = ref<GovVote | null | undefined>(undefined);

/* ---------- every validator's vote ---------- */

// The whole list of votes, as far as it was read. A validator's vote can be anywhere in it, so the floor is placed
// from the list and not from one page of it. A young proposal has one page; an old one is read a few pages at a
// time, and no further once every validator's vote is found.
const list = shallowRef<GovVote[]>([]);
// The votes have been read through once. Until then a validator on the bench may have voted.
const listRead = ref(false);
// No page of the list was returned, so nothing can be said of who voted.
const listFailed = ref(false);
// How many votes were read where the list is longer than that: a validator on the bench may then have voted past
// where the reading stopped.
const listCut = ref<number | undefined>();
const PAGE = 200;
const AT_ONCE = 4;
const MOST_PAGES = 50;

const { active } = useActiveSet();

async function readList(id: string, mine: number) {
  const page = (offset: number) => {
    const asked = new PageRequest();
    asked.setPageSize(PAGE);
    asked.offset = offset;
    return gov.fetchProposalVotes(id, asked);
  };
  // What one page says: its votes, how many there are in all where the lane says, and whether another follows
  // where it does not.
  const take = (answer?: { votes?: GovVote[]; pagination?: { total?: string; next_key?: string } }) => ({
    votes: answer?.votes || [],
    total: Number(answer?.pagination?.total),
    more: !!answer?.pagination?.next_key,
  });
  try {
    const first = take(await page(0));
    // Another proposal, or another lane, was opened while the first page was being read.
    if (mine !== run) return;
    const pages = Math.min(first.total ? Math.ceil(first.total / PAGE) : first.more ? MOST_PAGES : 1, MOST_PAGES);
    const all = [...first.votes];
    // The accounts the validators vote from. Where every one of them is found, the rest of the list is left unread.
    const wanted = new Set(active.value.map(voterOf).filter(Boolean));
    const found = new Set<string>();
    const count = () => all.forEach((vote) => wanted.has(vote.voter) && found.add(vote.voter));
    count();
    const rest = Array.from({ length: pages - 1 }, (_, at) => (at + 1) * PAGE);
    // Whether every page meant to be read was.
    let whole = true;
    let more = first.more;
    for (let at = 0; at < rest.length && !(wanted.size && found.size === wanted.size); at += AT_ONCE) {
      const answers = await Promise.allSettled(rest.slice(at, at + AT_ONCE).map(page));
      // Another proposal, or another lane, was opened while the pages were being read.
      if (mine !== run) return;
      for (const answer of answers) {
        if (answer.status !== 'fulfilled') whole = false;
        else {
          const next = take(answer.value);
          all.push(...next.votes);
          more = next.more;
        }
      }
      // A page that did not come is not gone back for: what was read stands, and the floor says it is not the whole.
      if (!whole) break;
      count();
      if (!first.total && !more) break;
    }
    // Where every validator's vote was found, the list is read as far as the floor needs it, whatever is left.
    const everyone = wanted.size > 0 && found.size === wanted.size;
    listCut.value = !whole || (!everyone && (first.total > all.length || more)) ? all.length : undefined;
    list.value = all;
    listRead.value = true;
    listFailed.value = false;
  } catch (error) {
    // No page came. The floor says that the votes were not returned; what an earlier reading found stands.
    if (mine === run && !listRead.value) listFailed.value = true;
  }
}

/* ---------- what is derived from the proposal ---------- */

const STATUS: Record<string, string> = {
  PROPOSAL_STATUS_VOTING_PERIOD: 'Voting',
  PROPOSAL_STATUS_PASSED: 'Passed',
  PROPOSAL_STATUS_REJECTED: 'Rejected',
  PROPOSAL_STATUS_DEPOSIT_PERIOD: 'In deposit',
  PROPOSAL_STATUS_FAILED: 'Failed',
};
const voting = computed(() => proposal.value?.status === 'PROPOSAL_STATUS_VOTING_PERIOD');
const passed = computed(() => proposal.value?.status === 'PROPOSAL_STATUS_PASSED');
const rejected = computed(() => proposal.value?.status === 'PROPOSAL_STATUS_REJECTED');
const statusLabel = computed(() => STATUS[proposal.value?.status || ''] || proposal.value?.status || 'Proposal');

const tally = computed(() => proposal.value?.final_tally_result as Record<string, string> | undefined);
const counts = computed(() => countsOf(tally.value));
const totalCast = computed(() => Object.values(counts.value).reduce((sum, count) => sum + count, 0));
const shares = computed(() => sharesOf(tally.value));
const options = [
  { key: 'yes', label: 'Yes' },
  { key: 'no', label: 'No' },
  { key: 'abstain', label: 'Abstain' },
  { key: 'veto', label: 'No with veto' },
] as const;
const shareLabel = (value: number | null) => value === null ? '—' : value > 0 && value < 0.005 ? '<0.01%' : pct(value);
const turnout = computed(() => turnoutOf(tally.value, staking.pool?.bonded_tokens));
const cast = computed(() => {
  const denom = staking.params.bond_denom;
  return totalCast.value && denom
    ? format.formatToken({ amount: String(Math.round(totalCast.value)), denom }, true, '0,0.[0]a').toUpperCase()
    : '';
});
const summary = computed(() =>
  format.multiLine(proposal.value?.summary || proposal.value?.content?.description || ''),
);
const deposit = computed(() =>
  proposal.value?.total_deposit ? format.formatTokens(proposal.value.total_deposit, false, '0,0') : '',
);
// This chain's API names two fields the type does not carry.
const extra = computed(() => proposal.value as (GovProposal & { expedited?: boolean; proposer?: string }) | null);
const expedited = computed(() => !!(extra.value?.expedited ?? extra.value?.is_expedited));
const thresholds = computed(() => {
  const params = gov.params.tally;
  const rate = (value?: string) => {
    const number = Number(value);
    return number > 0 && number <= 1 ? number * 100 : null;
  };
  return {
    quorum: rate(params?.quorum),
    yes: rate(expedited.value ? params?.expedited_threshold : params?.threshold),
    veto: rate(params?.veto_threshold),
  };
});
const checks = computed(() => {
  const { quorum, yes, veto } = thresholds.value;
  const participating = turnout.value !== null && turnout.value <= 100 ? turnout.value : null;
  const decisive = totalCast.value - counts.value.abstain;
  const support = decisive > 0 ? counts.value.yes / decisive * 100 : null;
  const vetoShare = totalCast.value > 0 ? shares.value.veto : null;
  return [
    { key: 'quorum', label: 'Turnout', basis: 'of bonded stake', value: participating, target: quorum, rule: 'Quorum ≥', met: participating !== null && quorum !== null ? participating >= quorum : null },
    { key: 'yes', label: 'Yes', basis: 'of non-abstaining power', value: support, target: yes, rule: 'Passes >', met: support !== null && yes !== null ? support > yes : null },
    { key: 'veto', label: 'No with veto', basis: 'of voting power cast', value: vetoShare, target: veto, rule: 'Limit ≤', met: vetoShare !== null && veto !== null ? vetoShare <= veto : null },
  ];
});
const tallyStatus = computed(() => {
  if (!tally.value) return 'Tally unavailable';
  if (!totalCast.value) return 'No votes tallied';
  if (turnout.value !== null && turnout.value > 100) return 'Current bonded stake is below the power cast';
  if (checks.value[0].met === false) return 'Below quorum';
  if (checks.value[2].met === false) return 'Veto limit exceeded';
  if (totalCast.value === counts.value.abstain) return 'All votes abstain';
  if (checks.value[1].met === false) return 'Yes threshold unmet';
  return checks.value.every(({ met }) => met) ? 'Meets all three thresholds' : 'Threshold check incomplete';
});
const proposer = computed(() => extra.value?.proposer || '');

/* ---------- messages ---------- */

// The fields that say what a message does: its addresses, amounts and targets, but not its type or anything long.
function linesOf(message: Message): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  for (const [key, value] of Object.entries(message)) {
    if (key === '@type') continue;
    if (Array.isArray(value) && value.length && typeof value[0] === 'object' && 'denom' in (value[0] as object)) {
      out.push({ label: key, value: format.formatTokens(value as { denom: string; amount: string }[]) });
    } else if (key === 'plan' && value && typeof value === 'object') {
      const plan = value as { name?: string; height?: string; time?: string };
      out.push({
        label: 'upgrade plan',
        value: `${plan.name || ''} at height ${plan.height ? int(plan.height) : '—'}${plan.time ? `, or at ${clock(plan.time)}` : ''}`,
      });
    } else if (Array.isArray(value)) {
      if (value.length) out.push({ label: key, value: `${value.length} ${key}` });
    } else if ((typeof value === 'string' || typeof value === 'number') && String(value)) {
      out.push({ label: key, value: String(value) });
    }
  }
  return out.slice(0, 4);
}

// A software upgrade the proposal schedules, for the timeline.
const plan = computed(() => {
  for (const message of messagesOf(proposal.value || undefined)) {
    const candidate = message.plan as { name?: string; height?: string; time?: string } | undefined;
    if (candidate) return candidate;
  }
  return null;
});
const planAhead = computed(() => {
  const height = Number(plan.value?.height || 0);
  const head = Number(base.latest?.block?.header?.height || 0);
  return height > head && base.blocktime > 0 ? duration((height - head) * base.blocktime) : '';
});

/* ---------- timeline ---------- */

const timeline = computed(() => {
  const p = proposal.value;
  if (!p) return [];
  const steps = [
    { title: 'Submitted', sub: clock(p.submit_time), state: 'is-done' },
    { title: 'Voting opened', sub: clock(p.voting_start_time), state: 'is-done' },
  ];
  steps.push({
    title: voting.value ? 'Voting ends' : 'Voting ended',
    sub: `${clock(p.voting_end_time)}${voting.value ? ` · in ${ago(p.voting_end_time).replace(/^in /, '')}` : ''}`,
    state: voting.value ? 'is-now' : 'is-done',
  });
  if (plan.value?.height) {
    steps.push({
      title: `Upgrade: ${plan.value.name || 'scheduled'}`,
      sub: plan.value.time ? clock(plan.value.time) : `at height ${int(plan.value.height)}${planAhead.value ? ` · about ${planAhead.value} after the latest block` : ''}`,
      state: plan.value.time || Number(plan.value.height) <= Number(base.latest?.block?.header?.height || 0) ? 'is-done' : 'is-next',
    });
  }
  return steps;
});

/* ---------- votes ---------- */

const optionOf = (vote: GovVote) =>
  vote.options?.length
    ? vote.options.map((x) => `${x.option.replace('VOTE_OPTION_', '').replace(/_/g, ' ')} ${pct(Number(x.weight) * 100, 1)}`).join(', ')
    : String(vote.option || '').replace('VOTE_OPTION_', '').replace(/_/g, ' ');

// The validators by the account each votes from, which is the address a vote names.
const voter = computed(() => byVoter(staking.validators));
// The tone an option is written in, as the page gives words of that state: a yes is live, a no and a veto are
// danger, and an abstain is neither.
const toneOf = (vote: GovVote) => {
  const weights = weightsOf(vote);
  if (!Object.keys(weights).length) return '';
  const key = lobbyOf(weights);
  return key === 'yes' ? 't-live' : key === 'abstain' ? '' : 't-danger';
};

const votePage = new PageRequest();
// The page of the Votes list being shown, so that the list can be read again where it was left.
let voteAt = 1;
function loadVotes(page: number) {
  const mine = run;
  const id = props.proposal_id;
  voteAt = page;
  votePage.setPage(page);
  gov
    .fetchProposalVotes(id, votePage)
    .then((x) => {
      if (mine !== run) return;
      votes.value = x.votes || [];
      voteTotal.value = x.pagination?.total;
    })
    .catch(() => {
      // Without the list the panel says the votes were not returned.
    });
}

async function loadMyVote() {
  const mine = run;
  const id = props.proposal_id;
  const voter = wallet.currentAddress;
  myVote.value = undefined;
  if (!voter) return;
  try {
    const res = await gov.fetchProposalVotesVoter(id, voter);
    if (mine === run) myVote.value = res?.vote || null;
  } catch (error) {
    // The API answers an address that has not voted with an error.
    if (mine === run) myVote.value = null;
  }
}
watch(() => wallet.currentAddress, loadMyVote);

/* ---------- casting a vote ---------- */

// The chip's tone for a vote, as the Votes list gives its option: a yes is live, a no and a veto are danger.
const chipOf = (vote: GovVote) => ({
  'chip--live': toneOf(vote) === 't-live',
  'chip--danger': toneOf(vote) === 't-danger',
});

// Opens the review of a vote. Where an option is not chosen, and this address has voted, its vote is the one offered.
function openVote(option?: (typeof OPTIONS)[number]) {
  const lobby = myVote.value ? lobbyOf(weightsOf(myVote.value)) : null;
  const current = OPTIONS.find((one) => lobbyNamed(one) === lobby);
  vote.review(props.proposal_id, option || current);
}

// The vote is in a block: what the page shows of the proposal is read again, the tally and the validators' votes
// among them, so that a validator's own vote is seen to move.
function reread() {
  void refreshVotes();
  loadMyVote();
  loadVotes(voteAt);
}
onUnmounted(() => vote.leave());

/* ---------- loading ---------- */

// Everything on this page is read for one proposal. Opening another while this one is still loading abandons the
// earlier read.
let run = 0;
let pendingReads = 0;
const validatorFilter = ref<ValidatorVoteFilter>();
const validatorFloor = ref<InstanceType<typeof VoteFloor> | null>(null);

async function showOption(option: Option) {
  validatorFilter.value = option;
  validatorFloor.value?.clearSearch();
  await nextTick();
  const heading = document.getElementById('validator-votes-title');
  heading?.focus({ preventScroll: true });
  document.getElementById('validator-votes')?.scrollIntoView({ block: 'start' });
}
function load() {
  const mine = ++run;
  const id = props.proposal_id;
  validatorFilter.value = undefined;
  validatorFloor.value?.clearSearch();
  proposal.value = null;
  missing.value = false;
  deposits.value = null;
  votes.value = [];
  voteTotal.value = undefined;
  list.value = [];
  listRead.value = false;
  listFailed.value = false;
  listCut.value = undefined;
  if (!id) return;

  gov
    .fetchProposal(id)
    .then(async (res) => {
      if (mine !== run) return;
      const detail = { ...res.proposal };
      // A proposal in voting carries no tally of its own. Its running tally is a document of its own.
      if (detail.status === 'PROPOSAL_STATUS_VOTING_PERIOD') {
        try {
          if (mine === run) detail.final_tally_result = (await gov.fetchTally(id))?.tally;
        } catch (error) {
          // Shown without its tally.
        }
      }
      if (mine === run) proposal.value = detail;
    })
    .catch(() => {
      if (mine === run) missing.value = true;
    });

  gov
    .fetchProposalDeposits(id)
    .then((x) => {
      if (mine === run) deposits.value = x;
    })
    .catch(() => {
      // The deposit is then left out.
    });

  loadVotes(1);
  loadMyVote();
  pendingReads++;
  void readList(id, mine).finally(() => { pendingReads--; });
}

watch(() => props.proposal_id, load, { immediate: true });
watch(() => props.chain, load);

/* ---------- the floor ---------- */

// The votes the validators cast, by the account each voted from.
const validatorVotes = computed(() => {
  const lookup = voter.value;
  const out = new Map<string, GovVote>();
  for (const vote of list.value) if (lookup(vote.voter)) out.set(vote.voter, vote);
  return out;
});
// Voting has ended and no vote is returned. This chain drops them at the close and keeps the result alone, so no
// validator can be placed: one left on the bench could not be told from one that voted.
const gone = computed(() => !!proposal.value && !voting.value && listRead.value && !list.value.length);
// The floor is shown once there is a vote to read: while the vote is open, and after it where a tally or a vote is
// carried. A proposal still collecting its deposit has none.
const showFloor = computed(() => !!proposal.value && (voting.value || totalCast.value > 0 || list.value.length > 0));

/* ---------- reading it again while the vote is open ---------- */

// Who voted is on the chain only while the vote is open. While the page is held open on a vote in progress, the
// tally and the list are read again each minute, in the tab that is being looked at.
const AGAIN = 60_000;
let again: ReturnType<typeof setInterval> | undefined;
async function refreshVotes() {
  const mine = run;
  const id = props.proposal_id;
  pendingReads++;
  try {
    await Promise.allSettled([
      gov.fetchTally(id).then((answer) => {
        if (mine === run && answer?.tally && proposal.value) proposal.value.final_tally_result = answer.tally;
      }),
      readList(id, mine),
    ]);
  } finally {
    pendingReads--;
  }
}
function keepReading() {
  clearInterval(again);
  again = undefined;
  if (!voting.value) return;
  again = setInterval(() => {
    if (document.visibilityState === 'visible' && !pendingReads) void refreshVotes();
  }, AGAIN);
}
watch(voting, keepReading);
onUnmounted(() => {
  run++;
  clearInterval(again);
});

const voters = computed(() => deposits.value?.deposits?.length);
</script>


<template>
  <div>
    <PageHead class="proposal-heading">
      <template #default>{{ proposal?.title || proposal?.content?.title || `Proposal #${proposal_id}` }}</template>
      <template #sub>
        <span class="proposal-status">
          <span class="num">#{{ proposal_id }}</span>
          <span v-if="proposal" class="status" :class="{ 'status--danger': rejected, 'status--idle': !voting && !passed && !rejected }">
            <span class="led" :class="{ 'led--danger': rejected, 'led--idle': !voting && !passed && !rejected }"></span>{{ statusLabel }}
          </span>
          <span v-if="voting && proposal?.voting_end_time" :title="clock(proposal.voting_end_time)">Ends {{ ago(proposal.voting_end_time) }}</span>
        </span>
      </template>
      <template #actions>
        <button v-if="voting && wallet.currentAddress && !vote.signingDisabled" type="button" class="btn btn-primary" @click="openVote()">
          <Icon icon="mdi:vote-outline" class="text-base" />Vote
        </button>
        <RouterLink class="btn" :to="`/${chain}/gov`">
          <Icon icon="mdi:arrow-left" class="text-base" />All proposals
        </RouterLink>
      </template>
    </PageHead>

    <div v-if="showFloor" class="cols">
      <section v-if="voting || totalCast > 0" class="panel">
        <div class="panel-h tally-heading">
          <h2>{{ voting ? 'Live tally' : 'Final tally' }}</h2>
          <span v-if="cast" class="meta">{{ cast }} cast</span>
        </div>
        <div class="tally-layout" :class="{ 'is-closed': !voting }">
          <div v-if="voting" class="tally-section">
            <p class="tally-status" :class="{ 't-live': checks.every(({ met }) => met) }">{{ tallyStatus }}</p>
            <dl class="tally-rows">
              <div v-for="{ key, label, basis, value, target, rule, met } in checks" :key="key" class="tally-row" :data-option="key">
                <dt>{{ label }} <small>{{ basis }}</small></dt>
                <dd class="tally-value">{{ shareLabel(value) }}</dd>
                <dd class="tally-plot"><ThresholdBar :value="value" :threshold="target" /></dd>
                <dd class="tally-target" :class="{ 't-live': met === true }">
                  {{ target === null ? 'Threshold unavailable' : `${rule} ${pct(target)}` }}
                  <template v-if="met !== null"> · {{ met ? 'Met' : 'Unmet' }}</template>
                </dd>
              </div>
            </dl>
          </div>
          <div class="tally-section breakdown">
            <h3>Share of votes cast</h3>
            <div class="vote-ribbon" aria-hidden="true">
              <span v-for="{ key } in options" :key="key" :data-option="key"
                :style="{ width: totalCast ? shares[key] + '%' : '0%' }"></span>
            </div>
            <dl class="tally-rows">
              <div v-for="{ key, label } in options" :key="key" class="tally-row" :data-option="key">
                <dt>
                  <button v-if="listRead && !gone && (active.length || validatorVotes.size)" type="button" class="tally-voters-link"
                    :aria-label="'Show validators who voted ' + label" aria-controls="validator-votes" @click="showOption(key)"
                  >{{ label }}</button>
                  <template v-else>{{ label }}</template>
                </dt>
                <dd class="tally-value">{{ shareLabel(totalCast > 0 ? shares[key] : null) }}</dd>
                <dd class="choice-amount num">{{ counts[key] && staking.params.bond_denom
                  ? format.formatToken({ amount: String(counts[key]), denom: staking.params.bond_denom }, true, '0,0.[00]a')
                  : totalCast ? '0' : '—' }}</dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      <VoteFloor
        ref="validatorFloor"
        v-model:filter="validatorFilter"
        :active="active"
        :known="staking.validators"
        :votes="validatorVotes"
        :read="listRead"
        :failed="listFailed"
        :gone="gone"
        :cut="listCut"
        :chain="chain"
      />
    </div>
    <div v-if="missing" class="cols">
      <section class="panel">
        <Empty icon="mdi:ballot-recount-outline" title="Proposal not returned">
          This {{ edition.noun }}’s API did not return proposal #{{ proposal_id }}. It may belong to another {{ edition.noun }}, or the {{ edition.noun }} may not be
          answering.
          <template #action><RouterLink class="btn btn-primary" :to="`/${chain}/gov`">All proposals</RouterLink></template>
        </Empty>
      </section>
    </div>

    <div v-else-if="proposal" class="cols cols-split">
      <div class="vstack">
        <section class="panel">
          <div class="panel-h">
            <h2>Summary</h2>
            <span class="chip message-types">{{ typeOf(proposal) || 'Proposal' }}</span>
          </div>
          <div class="panel-b">
            <MdPreview v-if="summary" :model-value="summary" :theme="base.theme || 'dark'" class="markdown" />
            <p v-else class="muted">The proposal carries no summary on this {{ edition.noun }}.</p>
            <dl class="kv" style="margin-top: 12px">
              <dt>Submitted</dt>
              <dd>{{ clock(proposal.submit_time) }}</dd>
              <dt>Deposit</dt>
              <dd>{{ deposit || '—' }}<span v-if="voters" class="dim"> · from {{ voters }} depositor{{ voters === 1 ? '' : 's' }}</span></dd>
              <dt>Proposer</dt>
              <dd>
                <RouterLink v-if="proposer" class="id" :to="`/${chain}/account/${proposer}`">{{ proposer }}</RouterLink>
                <span v-else class="dim">Not returned</span>
              </dd>
              <dt>Vote</dt>
              <dd>{{ expedited ? 'Expedited' : 'Regular' }}</dd>
            </dl>
          </div>
        </section>

        <section class="panel">
          <div class="panel-h"><h2>Messages</h2><span class="meta">{{ messagesOf(proposal).length }}</span></div>
          <ul v-if="messagesOf(proposal).length" class="list">
            <li v-for="(message, i) in messagesOf(proposal)" :key="i" class="li">
              <span class="li-main">
                <span class="li-title"><span class="chip">{{ message['@type'].split('.').pop()?.replace(/^Msg/, '') }}</span></span>
                <span v-for="line in linesOf(message)" :key="line.label" class="li-sub li-sub--wrap">
                  <span class="dim">{{ line.label }}:</span> <span class="mono">{{ line.value }}</span>
                </span>
              </span>
            </li>
          </ul>
          <Empty v-else icon="mdi:code-braces" title="No messages carried" />
        </section>

        <section class="panel">
          <div class="panel-h"><h2>Timeline</h2></div>
          <div class="panel-b">
            <div class="tline">
              <div v-for="step in timeline" :key="step.title" class="tstep" :class="step.state">
                <span class="tstep-dot"></span>
                <div>
                  <div class="tstep-title">{{ step.title }}</div>
                  <div class="tstep-sub">{{ step.sub }}</div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div class="vstack">
        <section v-if="voting" class="panel">
          <div class="panel-h">
            <h2>Your vote</h2>
            <span v-if="wallet.currentAddress" class="meta mono">{{ short(wallet.currentAddress) }}</span>
          </div>
          <div v-if="vote.signingDisabled" class="panel-b">
            <p v-if="edition.readOnly">Voting is disabled in this read-only explorer.</p>
            <p v-else>Voting is disabled because these lanes share a chain ID. A signature could count on multiple lanes.</p>
            <p v-if="myVote">This address voted {{ optionOf(myVote) }}.</p>
          </div>
          <div v-else-if="!wallet.currentAddress" class="panel-b">
            <Empty icon="mdi:wallet-outline" title="Connect your wallet to vote">
              Your vote is signed in Keplr and sent to this {{ edition.noun }}. Nothing is signed until you ask for it.
              <template #action><ConnectButton primary /></template>
            </Empty>
          </div>
          <div v-else-if="myVote" class="panel-b">
            <p>
              This address voted
              <span class="chip" :class="chipOf(myVote)">{{ optionOf(myVote) }}</span>
            </p>
            <p class="hint">Voting again before the vote ends replaces it.</p>
            <button type="button" class="btn" @click="openVote()">
              <Icon icon="mdi:vote-outline" class="text-base" />Vote again
            </button>
          </div>
          <div v-else-if="myVote === undefined" class="panel-b">
            <Empty icon="mdi:vote-outline" title="Reading the vote…" />
          </div>
          <div v-else class="panel-b">
            <div class="vote-options" role="group" aria-label="Vote with">
              <button
                v-for="option in OPTIONS"
                :key="option"
                type="button"
                class="vote-option"
                :class="`vote-option--${lobbyNamed(option)}`"
                @click="openVote(option)"
              >
                {{ OPTION_NAMES[option] }}
              </button>
            </div>
            <p class="hint">An option opens the vote for review. Nothing is signed before Keplr asks you to.</p>
          </div>
          <VoteDialog :id="proposal_id" :proposal="proposal" :chain="chain" @cast="reread" />
        </section>

        <section class="panel">
          <div class="panel-h"><h2>Votes</h2><span class="meta">{{ int(voteTotal) }}</span></div>
          <Empty v-if="!votes.length" icon="mdi:vote-outline" title="No votes returned">
            {{ voteTotal ? 'This page of the list is empty.' : `The ${edition.noun}’s API has returned no vote for this proposal.` }}
          </Empty>
          <div v-else class="tscroll">
            <table class="tbl">
              <thead>
                <tr>
                  <th scope="col">Voter</th>
                  <th scope="col">Option</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="vote in votes" :key="vote.voter">
                  <td>
                    <RouterLink
                      v-if="voter(vote.voter)"
                      class="id"
                      :to="`/${chain}/staking/${voter(vote.voter)?.operator_address}`"
                      >{{ voter(vote.voter)?.description?.moniker }}</RouterLink
                    >
                    <RouterLink v-else class="id" :to="`/${chain}/account/${vote.voter}`" :title="vote.voter">{{ short(vote.voter) }}</RouterLink>
                  </td>
                  <td class="num" :class="toneOf(vote)">{{ optionOf(vote) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <PaginationBar :total="voteTotal" :limit="votePage.limit" :callback="loadVotes" />
        </section>
      </div>
    </div>

    <div v-else class="cols">
      <section class="panel"><Empty icon="mdi:ballot-recount-outline" title="Reading the proposal…" /></section>
    </div>
    <div v-if="archiveFor(edition.edition, chain)" class="cols">
      <ArchiveVotes :key="chain + ':' + proposal_id" :chain="chain" :proposal="String(proposal_id)" />
    </div>
  </div>
</template>

<style scoped>
.proposal-heading :deep(h1) {
  font-size: var(--fs-28);
  overflow-wrap: anywhere;
  max-width: 46ch;
}
.message-types {
  white-space: normal;
  overflow-wrap: anywhere;
  max-width: 100%;
  height: auto;
}
.proposal-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 12px;
}
.tally-heading {
  flex-wrap: wrap;
}
.tally-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
}
.tally-layout.is-closed {
  grid-template-columns: minmax(0, 1fr);
}
.tally-section {
  min-width: 0;
  padding: 14px;
}
.tally-section + .tally-section {
  border-left: 1px solid var(--hairline);
}
.vote-ribbon {
  display: flex;
  height: 26px;
  background: hsl(var(--well));
  margin: 14px 0;
  overflow: hidden;
  border-radius: 3px;
}
.vote-ribbon span,
.breakdown dt::before {
  background: hsl(var(--bar-color));
}
.breakdown .tally-row {
  grid-template-columns: 1fr auto 5.5rem;
  align-items: center;
}
.breakdown dt::before {
  content: '';
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: 8px;
  border-radius: 2px;
}
.choice-amount {
  grid-column: 2;
  grid-row: 1;
  color: hsl(var(--text-2));
}
.breakdown .tally-value {
  grid-column: 3;
}
.tally-section h3,
.tally-status {
  font-size: var(--fs-16);
  font-weight: 700;
  margin: 0 0 8px;
}
.tally-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: baseline;
  gap: 3px 10px;
  padding: 6px 0;
}
.tally-row + .tally-row {
  border-top: 1px solid var(--hairline);
}
.tally-row dt {
  font-weight: 600;
}
.tally-row dt small,
.tally-target {
  color: hsl(var(--text-2));
  font-size: var(--fs-12);
  font-weight: 400;
}
.tally-value {
  text-align: right;
  font: 600 var(--fs-16) / 1.3 var(--mono);
}
.tally-target {
  grid-column: 1 / -1;
}
.tally-target.t-live {
  color: hsl(var(--live-text));
}
.tally-plot {
  grid-column: 1 / -1;
  padding-block: 3px;
}
[data-option='quorum'] {
  --bar-color: var(--info);
}
[data-option='yes'] {
  --bar-color: var(--t-yes);
}
[data-option='no'] {
  --bar-color: var(--t-no);
}
[data-option='abstain'] {
  --bar-color: var(--t-abstain);
}
[data-option='veto'] {
  --bar-color: var(--t-veto);
}
.tally-voters-link {
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
}
@media (max-width: 440px) {
  .breakdown .tally-row {
    grid-template-columns: 1fr auto;
  }
  .breakdown .tally-value {
    grid-column: 2;
  }
  .choice-amount {
    grid-row: 2;
    justify-self: end;
    font-size: var(--fs-12);
  }
}
@media (max-width: 760px) {
  .proposal-heading :deep(h1) {
    font-size: var(--fs-20);
  }
  .tally-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .tally-section + .tally-section {
    border-left: 0;
    border-top: 1px solid var(--hairline);
  }
}
</style>
