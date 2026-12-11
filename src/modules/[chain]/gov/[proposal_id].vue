<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { MdPreview } from 'md-editor-v3';
import 'md-editor-v3/lib/preview.css';
import { Icon } from '@iconify/vue';
import { useBaseStore, useFormatter, useGovStore, useStakingStore, useWalletStore } from '@/stores';
import { countsOf, messagesOf, sharesOf, turnoutOf, typeOf, verdictOf, type Message } from '@/libs/gov';
import { duration } from '@/libs/lanes';
import { byOperator } from '@/libs/validators';
import { ago, clock, int, pct, percent, short } from '@/libs/format';
import { PageRequest, type GovProposal, type GovVote, type PaginatedProposalDeposit, type Pagination } from '@/types';
import PageHead from '@/components/PageHead.vue';
import Empty from '@/components/Empty.vue';
import PaginationBar from '@/components/PaginationBar.vue';
import TallyBar from '@/components/TallyBar.vue';
import ConnectButton from '@/components/ConnectButton.vue';
import { edition } from '@/libs/edition';

const props = defineProps(['proposal_id', 'chain']);

const gov = useGovStore();
const staking = useStakingStore();
const format = useFormatter();
const base = useBaseStore();
const wallet = useWalletStore();

const proposal = ref<GovProposal | null>(null);
// The lane's API did not return it.
const missing = ref(false);
const deposits = ref<PaginatedProposalDeposit | null>(null);
const votes = ref<GovVote[]>([]);
const voteTotal = ref<string | undefined>();
// The connected address's vote: undefined until it is known, null when it has not voted.
const myVote = ref<GovVote | null | undefined>(undefined);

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

const thresholds = computed(() => ({
  quorum: Number(gov.params.tally?.quorum || 0),
  threshold: Number(gov.params.tally?.threshold || 0),
  veto: Number(gov.params.tally?.veto_threshold || 0),
}));
const tally = computed(() => proposal.value?.final_tally_result as Record<string, string> | undefined);
const shares = computed(() => sharesOf(tally.value));
const voted = computed(() => {
  const s = shares.value;
  return s.yes + s.no + s.abstain + s.veto > 0;
});
const turnout = computed(() => turnoutOf(tally.value, staking.pool?.bonded_tokens));
// The tokens cast in all, named as the lane names its staking token.
const cast = computed(() => {
  const counts = countsOf(tally.value);
  const total = counts.yes + counts.no + counts.abstain + counts.veto;
  const denom = staking.params.bond_denom;
  return total && denom ? format.formatToken({ amount: String(Math.round(total)), denom }, true, '0,0.[0]a').toUpperCase() : '';
});
// A vote carrying more than the lane has bonded today was cast against a larger stake: no share of today's
// stake can be given for it, so the amount alone is shown.
const beyond = computed(() => turnout.value !== null && turnout.value > 100);
const verdict = computed(() =>
  thresholds.value.quorum ? verdictOf(tally.value, staking.pool?.bonded_tokens, thresholds.value, voting.value) : null,
);
const options = computed(() => [
  { name: 'Yes', key: 'y', share: shares.value.yes },
  { name: 'No', key: 'n', share: shares.value.no },
  { name: 'Abstain', key: 'a', share: shares.value.abstain },
  { name: 'No with veto', key: 'v', share: shares.value.veto },
]);

const summary = computed(() =>
  format.multiLine(proposal.value?.summary || proposal.value?.content?.description || ''),
);
const deposit = computed(() =>
  proposal.value?.total_deposit ? format.formatTokens(proposal.value.total_deposit, false, '0,0') : '',
);
// This chain's API names two fields the type does not carry.
const extra = computed(() => proposal.value as (GovProposal & { expedited?: boolean; proposer?: string }) | null);
const expedited = computed(() => !!extra.value?.expedited);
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

const votePage = new PageRequest();
function loadVotes(page: number) {
  const mine = run;
  const id = props.proposal_id;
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

/* ---------- loading ---------- */

// Everything on this page is read for one proposal. Opening another while this one is still loading abandons the
// earlier read.
let run = 0;
function load() {
  const mine = ++run;
  const id = props.proposal_id;
  proposal.value = null;
  missing.value = false;
  deposits.value = null;
  votes.value = [];
  voteTotal.value = undefined;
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
}

watch(() => props.proposal_id, load, { immediate: true });
watch(() => props.chain, load);

const voters = computed(() => deposits.value?.deposits?.length);
</script>


<template>
  <div>
    <PageHead>
      <template #default>
        <span class="status" :class="{ 'status--danger': rejected, 'status--idle': !voting && !passed && !rejected }">
          <span class="led" :class="{ 'led--danger': rejected, 'led--idle': !voting && !passed && !rejected }"></span>
          {{ proposal ? statusLabel : 'Proposal' }}
        </span>
        <span class="dim">#{{ proposal_id }}</span>
      </template>
      <template #sub>{{ proposal?.title || proposal?.content?.title || 'Proposal' }}</template>
      <template #actions>
        <RouterLink class="btn" :to="`/${chain}/gov`">
          <Icon icon="mdi:arrow-left" class="text-base" />All proposals
        </RouterLink>
      </template>
    </PageHead>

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
            <span class="chip">{{ typeOf(proposal) || 'Proposal' }}</span>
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
              <dd>{{ expedited ? 'Expedited' : 'Regular' }}<template v-if="thresholds.threshold"> · passes above {{ percent(thresholds.threshold) }} yes</template></dd>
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
        <section class="panel">
          <div class="panel-h"><h2>Tally</h2><span class="meta">{{ voting ? 'running' : 'final' }}</span></div>
          <template v-if="voted">
            <ul class="list list--bleed-c panel-b--flush" style="padding: 14px 0 4px">
              <li v-for="option in options" :key="option.name" class="li">
                <span class="li-main">
                  <span class="li-title">{{ option.name }}</span>
                  <span class="bar bar--full"><i :class="option.key" :style="{ width: `${option.share}%` }"></i></span>
                </span>
                <span class="li-side num">{{ pct(option.share) }}</span>
              </li>
            </ul>
            <div class="panel-b" style="padding-top: 0">
              <dl class="kv">
                <dt>Turnout</dt>
                <dd>
                  <template v-if="turnout === null">—</template>
                  <template v-else-if="beyond">{{ cast || '—' }}<span class="dim"> voted in all</span></template>
                  <template v-else>{{ pct(turnout) }}<span v-if="thresholds.quorum" class="dim"> of bonded · quorum {{ percent(thresholds.quorum) }}</span></template>
                </dd>
              </dl>
              <p class="note">
                <template v-if="thresholds.veto">Passes above {{ percent(thresholds.threshold) }} yes and at or below {{ percent(thresholds.veto) }} veto, once {{ percent(thresholds.quorum) }} of the bonded tokens has voted. </template>
                <template v-if="beyond">More was cast than the {{ edition.noun }} has bonded today: the vote was taken against a larger stake, so no share of today’s stake is given. </template>
                <template v-if="verdict"><span :class="{ 't-live': verdict.includes('meets every threshold') || verdict.includes('passes the vote'), 't-danger': verdict.includes('fails') || verdict.includes('fell short') }">{{ verdict }}</span></template>
              </p>
            </div>
          </template>
          <Empty v-else icon="mdi:vote-outline" :title="voting ? 'No votes cast yet' : 'No tally carried'">
            <template v-if="voting">Nobody has voted on this proposal so far.</template>
            <template v-else>This {{ edition.noun }} carries the proposal without a tally of its votes.</template>
          </Empty>
        </section>

        <section v-if="voting" class="panel">
          <div class="panel-h"><h2>Your vote</h2></div>
          <div v-if="wallet.currentAddress && myVote" class="panel-b">
            <p>
              This address voted <span class="chip chip--live">{{ optionOf(myVote) }}</span>
            </p>
            <p class="note">Votes are cast from a wallet. This explorer reads them and asks for no signature.</p>
          </div>
          <div v-else-if="wallet.currentAddress" class="panel-b">
            <Empty icon="mdi:vote-outline" :title="myVote === null ? 'Not voted from this address' : 'Reading the vote…'" />
          </div>
          <div v-else class="panel-b">
            <Empty icon="mdi:wallet-outline" title="Connect Keplr to see your vote">
              The vote of your address on this proposal is read from this {{ edition.noun }}.
              <template #action><ConnectButton /></template>
            </Empty>
          </div>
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
                    <RouterLink v-if="byOperator(staking.validators, vote.voter)" class="id" :to="`/${chain}/staking/${vote.voter}`">{{ byOperator(staking.validators, vote.voter)?.description?.moniker }}</RouterLink>
                    <RouterLink v-else class="id" :to="`/${chain}/account/${vote.voter}`" :title="vote.voter">{{ short(vote.voter) }}</RouterLink>
                  </td>
                  <td class="num">{{ optionOf(vote) }}</td>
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
  </div>
</template>
