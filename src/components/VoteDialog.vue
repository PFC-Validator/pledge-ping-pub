<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue';
import { Icon } from '@/plugins/icons';
import { useVote, VOTE_STAGES, type VoteStep } from '@/stores/useVote';
import { useFormatter } from '@/stores/useFormatter';
import { useKeplr } from '@/stores/useKeplr';
import { useBlockchain } from '@/stores/useBlockchain';
import { chainTitle, laneName, laneOf } from '@/libs/lanes';
import { lobbyNamed } from '@/libs/floor';
import { GAS_LIMIT, OPTION_NAMES, OPTIONS } from '@/libs/vote';
import { ago, clock, int, shortHash } from '@/libs/format';
import type { GovProposal } from '@/types';
import { edition } from '@/libs/edition';

// The review of a vote, and what becomes of it once the reader signs it in Keplr. A proposal's page opens it over
// itself. Nothing is signed from the review: Keplr is asked only by the button that says so.
const props = defineProps<{
  // The proposal being voted on: its number as the page was asked for it, and the rest as the page read it.
  id: string;
  proposal: GovProposal;
  chain: string;
}>();
const emit = defineEmits<{ (event: 'cast'): void }>();

const vote = useVote();
const format = useFormatter();
const keplr = useKeplr();
// The chain being viewed, as its file describes it. (The prop `chain` is its name in the page's address.)
const current = computed(() => useBlockchain().current);

// Where the vote is signed for and sent to, named as the page names it: a lane by its whole name, any other chain
// by its own.
const signedOn = computed(() => {
  const held = current.value;
  if (!held) return '';
  const lane = laneOf(held.chainName);
  return lane ? laneName(lane) : chainTitle(held);
});
// The nodes the signed vote is offered to, by host. The first is asked first; each of the others where it did not
// answer.
const hosts = computed(() =>
  (current.value?.endpoints?.rpc || []).map((node) => {
    try {
      return new URL(node.address).host;
    } catch (error) {
      return node.address;
    }
  }),
);

const title = computed(() => props.proposal.title || props.proposal.content?.title || 'Proposal');
const ends = computed(() => props.proposal.voting_end_time);
// An option as a page names it, and where its name is not known here, the chain's own words for it.
const optionName = (option: string) =>
  OPTION_NAMES[option] || option.replace('VOTE_OPTION_', '').replaceAll('_', ' ').toLowerCase();
const token = (amount?: string | number) =>
  vote.fee.denom ? format.formatToken({ amount: String(amount ?? 0), denom: vote.fee.denom }, true, '0,0.[0000]') : '';
// What stands behind this address's vote: what it has delegated and what it holds, both in the staking token.
const stake = computed(() => token(Number(vote.delegated) + Number(vote.balance?.amount || 0)));
// The fee Keplr's window signed, in its own token's terms, where that is not the one the review showed.
const feeKeplrSet = computed(() =>
  vote.feeKeplrSet
    ? format.formatToken({ amount: vote.feeKeplrSet.amount, denom: vote.feeKeplrSet.denom }, true, '0,0.[0000]')
    : '',
);
// The staking token as a word: "LUNA", or its smallest part's name where the chain gives no other.
const symbol = computed(
  () => current.value?.assets?.find((asset) => asset.base === vote.fee.denom)?.symbol || vote.fee.denom,
);

// Each step's state: done, the one being done or waited for, the one that failed, or one not come to.
const stageOf = (step: VoteStep) => VOTE_STAGES.findIndex((stage) => stage.steps.includes(step));
const stageState = (stage: (typeof VOTE_STAGES)[number]) => {
  const at = VOTE_STAGES.indexOf(stage);
  const now = stageOf(vote.step);
  if (at < now) return 'is-done';
  if (at > now) return 'is-next';
  if (vote.failed) return 'is-failed';
  return vote.step === 'done' ? 'is-done' : 'is-now';
};

// Why the button that asks Keplr to sign cannot be pressed yet, where it cannot.
const waitingFor = computed(() => {
  if (!vote.option) return 'Choose an option.';
  if (!(vote.price > 0)) return 'This chain’s file names no price of gas, so no fee can be worked out.';
  if (vote.needsAcknowledgement && !vote.understood) {
    return `Acknowledge below where this vote is sent: ${signedOn.value}.`;
  }
  if (vote.short) return `This address holds less than the fee on this ${edition.noun}.`;
  return '';
});

// What is said of the lanes, where the chain being viewed shares its chain-id with others.
const laneNote = computed(() => {
  const held = keplr.heldTitle;
  const where = signedOn.value;
  const shared =
    'All Pledge lanes share one chain-id, so a signature for this vote is a valid vote on any of them where this ' +
    'account stands at the same sequence.';
  const sent = `This explorer sends it to ${where} alone.`;
  return held
    ? `Keplr holds ${held}, not ${where}, and shows that lane’s balance. ${shared} ${sent}`
    : `Keplr has not said which Pledge lane its entry came from. ${shared} ${sent}`;
});

// What the reader ticks, where a tick is asked for: the lane the vote is sent to, and the one Keplr holds where
// that is another.
const acknowledgement = computed(
  () =>
    `I understand this vote is sent to ${signedOn.value}` +
    (keplr.heldTitle ? ', and not to the lane Keplr holds' : '') +
    '.',
);

// The focus comes into the dialog as it opens and goes back to what opened it as it closes. Escape closes it,
// where nothing is being signed or sent.
const dialog = ref<HTMLElement | null>(null);
let opener: HTMLElement | null = null;
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && vote.open) vote.close();
}
watch(
  () => vote.open,
  async (open) => {
    if (open) document.addEventListener('keydown', onKeydown);
    else document.removeEventListener('keydown', onKeydown);
    if (!open) {
      opener?.focus?.();
      return;
    }
    opener = document.activeElement as HTMLElement | null;
    await nextTick();
    // In the review the options come first: choosing one is the least that can be done there, and nothing is signed
    // from the keyboard by accident. Afterwards the first button of the footer.
    const first = '.vote-options .vote-option, .dialog-f .btn-primary:not([disabled]), .dialog-f .btn';
    dialog.value?.querySelector<HTMLElement>(first)?.focus();
  },
  { immediate: true },
);
onUnmounted(() => document.removeEventListener('keydown', onKeydown));

// The vote is in a block: the page reads the proposal again.
watch(
  () => vote.step,
  (step) => {
    if (step === 'done') emit('cast');
  },
);
</script>

<template>
  <Teleport to="body">
    <div v-if="vote.open" class="scrim" @click="vote.close()">
      <section
        ref="dialog"
        class="dialog vote-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="vote-title"
        @click.stop
      >
        <div class="dialog-h vote-h">
          <h2 id="vote-title">Vote on #{{ id }}</h2>
          <button type="button" class="btn btn-ghost" :disabled="vote.busy" @click="vote.close()">Close</button>
        </div>

        <ol class="vsteps" aria-label="How a vote goes">
          <li
            v-for="stage in VOTE_STAGES"
            :key="stage.name"
            class="vstep"
            :class="stageState(stage)"
            :aria-current="stageState(stage) === 'is-now' ? 'step' : undefined"
          >
            <span class="vstep-dot"></span>
            <span class="vstep-name">{{ stage.name }}</span>
          </li>
        </ol>

        <div class="dialog-b">
          <div class="li li--flush vote-target">
            <span class="li-main">
              <span class="li-title">#{{ id }} · {{ title }}</span>
              <span v-if="ends" class="li-sub">Voting ends {{ clock(ends) }} · {{ ago(ends) }}</span>
            </span>
          </div>

          <template v-if="vote.step === 'review'">
            <div class="field">
              <span id="vote-option-label" class="field-label">Option</span>
              <div class="vote-options" role="group" aria-labelledby="vote-option-label">
                <button
                  v-for="option in OPTIONS"
                  :key="option"
                  type="button"
                  class="vote-option"
                  :class="`vote-option--${lobbyNamed(option)}`"
                  :aria-pressed="vote.option === option"
                  @click="vote.option = option"
                >
                  {{ optionName(option) }}
                </button>
              </div>
              <span class="hint">Voting again before the vote ends replaces this address’s earlier vote.</span>
            </div>

            <dl class="readout">
              <div>
                <dt>Votes with</dt>
                <dd>{{ stake || '—' }}</dd>
              </div>
              <div>
                <dt>Gas</dt>
                <dd>{{ int(GAS_LIMIT) }} <small>at most</small></dd>
              </div>
              <div>
                <dt>Fee</dt>
                <dd>{{ token(vote.fee.amount) }} <small>at most</small></dd>
              </div>
              <div>
                <dt>This address holds</dt>
                <dd>
                  <template v-if="vote.balance">{{ token(vote.balance.amount) }}</template>
                  <span v-else class="dim">Reading…</span>
                </dd>
              </div>
            </dl>
            <span class="hint">
              Delegated and liquid {{ symbol }} count for this address in the vote, in place of its validators’ votes.
              The fee comes out of what it holds.
            </span>

            <div class="banner vote-lane" :class="{ 'banner--info': !vote.needsAcknowledgement }">
              <span class="led" :class="vote.needsAcknowledgement ? 'led--warn' : 'led--live'"></span>
              <div class="banner-body">
                <strong>Signing on {{ signedOn }}</strong>
                <p>
                  Sent to {{ hosts.join(', ') }}, and to nothing else. Keplr signs in its own window, and the key
                  stays there.
                </p>
              </div>
            </div>

            <template v-if="vote.needsAcknowledgement">
              <p class="note">{{ laneNote }}</p>
              <label class="vote-check">
                <input v-model="vote.understood" type="checkbox" class="checkbox checkbox-sm" />
                <span>{{ acknowledgement }}</span>
              </label>
            </template>
          </template>

          <!-- What is being done, while it is being done. A step that failed says what went wrong instead. -->
          <p v-else-if="vote.step === 'signing' && !vote.failed" class="vote-state" role="status">Waiting for Keplr…</p>
          <p v-else-if="vote.step === 'sending' && !vote.failed" class="vote-state" role="status">
            Sending the vote to {{ hosts[0] }}…
          </p>
          <p v-else-if="vote.step === 'waiting' && !vote.failed" class="vote-state" role="status">
            Sent. Waiting for the block that carries it…
            <RouterLink v-if="vote.hash" class="id" :to="`/${chain}/tx/${vote.hash}`">
              {{ shortHash(vote.hash) }}
            </RouterLink>
          </p>

          <div v-if="vote.step === 'done'" class="vote-done" role="status">
            <Icon icon="mdi:check-circle-outline" class="t-live" />
            <div>
              <strong>Voted {{ optionName(vote.option) }} in block #{{ int(vote.height) }}.</strong>
              <p>
                Transaction
                <RouterLink class="id" :to="`/${chain}/tx/${vote.hash}`">{{ shortHash(vote.hash) }}</RouterLink>
              </p>
              <!-- Keplr's window was asked to keep the review's fee. Where it signed another, the reader set it
                   there, and agreed to it. -->
              <p v-if="vote.feeKeplrSet">Fee {{ feeKeplrSet }}, as set in Keplr.</p>
            </div>
          </div>

          <p v-if="vote.failed" class="vote-failed" role="alert">
            <Icon icon="mdi:alert-circle-outline" />
            <span>{{ vote.message }}</span>
          </p>
          <!-- The transaction's hash is known from the signing on. Where what became of the vote is not certain, it
               is what to look for. -->
          <p v-if="vote.failed && vote.hash" class="vote-look">
            Transaction
            <RouterLink class="id" :to="`/${chain}/tx/${vote.hash}`">{{ shortHash(vote.hash) }}</RouterLink>
          </p>
        </div>

        <div class="dialog-f">
          <template v-if="vote.step === 'review'">
            <button type="button" class="btn btn-ghost" @click="vote.close()">Cancel</button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="!vote.canSign"
              :title="waitingFor"
              @click="vote.cast()"
            >
              <Icon icon="mdi:wallet-outline" class="text-base" />Sign in Keplr
            </button>
          </template>
          <template v-else-if="vote.failed">
            <button type="button" class="btn btn-ghost" @click="vote.close()">Close</button>
            <button type="button" class="btn" @click="vote.again()">Back to the review</button>
          </template>
          <button v-else-if="vote.step === 'done'" type="button" class="btn btn-primary" @click="vote.close()">
            Done
          </button>
        </div>
        <p v-if="vote.step === 'review' && waitingFor" class="vote-wait">{{ waitingFor }}</p>
      </section>
    </div>
  </Teleport>
</template>
