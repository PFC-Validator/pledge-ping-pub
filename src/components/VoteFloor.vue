<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onBeforeUpdate, onUpdated, ref, shallowRef, watch } from 'vue';
import { avatarOf, discardAvatar } from '@/libs/avatars';
import { monogram } from '@/libs/validators';
import { countsOf, sharesOf, turnoutOf, type Counts, type Thresholds } from '@/libs/gov';
import { LOBBIES, lobbyWidths, namedIn, seatsOf, type Lobby, type Option, type Seat } from '@/libs/floor';
import { int, pct, percent } from '@/libs/format';
import { edition } from '@/libs/edition';
import type { GovVote, Validator } from '@/types';
import Empty from '@/components/Empty.vue';

// The validators of the active set on one proposal, each standing in the lobby of the option it voted for, or on
// the bench with those that have not voted. A lobby is as wide as it needs to be for its validators to be read,
// whatever their stake, so that a handful of small validators that voted is seen beside a crowd that has not.
// Each option's share of the votes cast is on its lobby, and along the foot is how much of the bonded stake has
// voted against the quorum.

// No lobby is narrower than this, which is what holds a header's lines whole. Below this width the lobbies stand
// one under another, a header beside the badges, which leaves this much of the width to the names.
const LEAST = 132;
const SIDE_BY_SIDE = 880;
// What a lobby's padding takes off its width.
const PADDED = 28;
// What a header takes off a lobby laid out one under another, with its gap.
const BESIDE = 162;

const props = defineProps<{
  // The active set, the most powerful first.
  validators: Validator[];
  // The votes cast from the validators' own accounts, by the account that cast them.
  votes: Map<string, GovVote>;
  // Whether the votes have been read through once. Until then a validator on the bench may have voted.
  read: boolean;
  // No page of the list was returned.
  failed: boolean;
  // How many votes were read, where the list is longer than that. A validator on the bench may have voted past them.
  cut?: number;
  // A vote that has ended on a network that no longer returns who voted, so that none can be placed.
  gone: boolean;
  tally?: Record<string, string>;
  // What the chain has bonded, as the quorum is a share of it.
  bonded?: string;
  thresholds: Thresholds;
  voting: boolean;
  // More was cast than the chain has bonded, so no share of it can be given: the amount is shown instead.
  beyond: boolean;
  cast: string;
  verdict: string | null;
  chain: string;
}>();

const NAME: Record<Lobby, string> = {
  yes: 'Yes',
  no: 'No',
  abstain: 'Abstain',
  veto: 'No with veto',
  none: 'Not voted',
};

/* ---------- how wide the lobbies are ---------- */

const panel = ref<HTMLElement | null>(null);
const root = ref<HTMLElement | null>(null);
const width = ref(0);
const watching = new ResizeObserver(([entry]) => {
  width.value = entry.contentRect.width;
});
// The lobbies are not drawn until the active set is read, so the element is watched for as it comes and goes.
watch(
  root,
  (element, before) => {
    if (before) watching.unobserve(before);
    if (element) {
      width.value = element.clientWidth;
      watching.observe(element);
    }
  },
  { flush: 'post' },
);
onBeforeUnmount(() => watching.disconnect());

/* ---------- where each validator stands ---------- */

const seats = computed<Seat[]>(() => seatsOf(props.validators, props.votes));
const voted = computed(() => seats.value.filter((seat) => seat.lobby !== 'none').length);
// The lobbies on show. A vote whose voters are no longer returned has no bench: what did not vote cannot then be
// told from what did.
const shown = computed(() => LOBBIES.filter((lobby) => !props.gone || lobby.key !== 'none'));

function countOf(all: Seat[]): Record<Lobby, number> {
  const out: Record<Lobby, number> = { yes: 0, no: 0, abstain: 0, veto: 0, none: 0 };
  for (const seat of all) out[seat.lobby] += 1;
  return out;
}

// Side by side, each lobby as wide as its validators need it; or null, where they stand one under another.
const widths = computed(() =>
  width.value >= SIDE_BY_SIDE
    ? lobbyWidths(countOf(seats.value), shown.value.map((lobby) => lobby.key), width.value, LEAST)
    : null,
);
const grid = computed(() => ({
  gridTemplateColumns: widths.value
    ? shown.value.map((lobby) => `${(widths.value as Record<Lobby, number>)[lobby.key].toFixed(1)}px`).join(' ')
    : 'minmax(0, 1fr)',
}));

interface Column {
  key: Lobby;
  name: string;
  seats: Seat[];
  // How much of the active set's voting power stands here, in percent.
  power: number;
  // An option's share of the votes cast, and the mark it is read against: the pass mark on yes, the veto mark on
  // veto. Null on the bench, which is neither.
  share: number;
  tick: number | null;
  named: Seat[];
  others: number;
  // What is said under the bar of how many stand here: the count in a lobby, and on the bench that they have not
  // voted.
  stood: string;
}

const lobbies = computed<Column[]>(() => {
  const shares = sharesOf(props.tally);
  const marks: Partial<Record<Lobby, number>> = {
    yes: props.thresholds.threshold * 100,
    veto: props.thresholds.veto * 100,
  };
  return shown.value.map((lobby) => {
    const standing = seats.value.filter((seat) => seat.lobby === lobby.key);
    const room = widths.value ? widths.value[lobby.key] - PADDED : width.value - BESIDE;
    // The most powerful are named, as many as three lines hold. Where that leaves out more than two, the rest are
    // counted.
    const named = standing.slice(0, namedIn(standing.length, Math.max(0, room)));
    return {
      key: lobby.key,
      // A vote that has ended says of its bench that those validators did not vote: nothing more is coming.
      name: lobby.key === 'none' && !props.voting ? 'Did not vote' : NAME[lobby.key],
      seats: standing,
      power: standing.reduce((sum, seat) => sum + seat.share * 100, 0),
      share: lobby.key === 'none' ? 0 : shares[lobby.key],
      tick: marks[lobby.key] ?? null,
      named,
      others: standing.length - named.length,
      stood:
        lobby.key === 'none'
          ? props.voting
            ? 'have not voted'
            : 'did not vote'
          : `${standing.length || 'No'} validator${standing.length === 1 ? '' : 's'}`,
    };
  });
});

// A badge is larger for more voting power, as far as the floor leaves room for it: the least stays legible and
// the most does not crowd its row. All are smaller on a narrow floor, and for a set of more than a hundred. A
// validator that voted is kept larger still: a handful of small ones that voted is the floor's news, and it is
// not to be lost in a crowd that has not.
const size = computed(() => {
  const most = seats.value[0]?.share || 0;
  const scale = Math.min(1, Math.max(0.68, width.value / 1000), Math.max(0.7, 100 / Math.max(seats.value.length, 1)));
  return { most, least: 20 * scale, voted: 26 * scale, base: 20 * scale, span: 26 * scale, cap: 44 * scale };
});
const diameter = (seat: Seat) => {
  const { most, least, voted, base, span, cap } = size.value;
  const grown = most ? Math.sqrt(seat.share / most) : 0;
  return Math.round(Math.min(cap, Math.max(seat.weights ? voted : least, base + span * grown)));
};

// The ring of a badge is the vote: an option's colour and, where the vote was split, a share of the ring each.
const COLOUR: Partial<Record<Lobby, string>> = {
  yes: 'var(--t-yes)',
  no: 'var(--t-no)',
  abstain: 'var(--t-abstain)',
  veto: 'var(--t-veto)',
};
function ring(seat: Seat): string {
  if (!seat.weights) return 'var(--line-strong)';
  const parts = (Object.keys(seat.weights) as Option[]).map((key) => ({ key, weight: seat.weights?.[key] || 0 }));
  if (parts.length === 1) return `hsl(${COLOUR[parts[0].key]})`;
  // Each share is rounded to a whole percent, that the last ends the ring where the first began.
  let at = 0;
  const stops: string[] = [];
  for (const { key, weight } of parts) {
    const till = at + Math.round(weight * 100);
    stops.push(`hsl(${COLOUR[key]}) ${at}% ${till}%`);
    at = till;
  }
  return `conic-gradient(${stops.join(', ')})`;
}

// What is said of a vote: the option, or how it was split.
function optionText(seat: Seat): string {
  const parts = (Object.keys(seat.weights || {}) as Option[]).map((key) => ({ key, weight: seat.weights?.[key] || 0 }));
  if (!parts.length) return 'Has not voted';
  const said = parts.map(({ key, weight }) => (parts.length > 1 ? `${NAME[key]} ${pct(weight * 100, 0)}` : NAME[key]));
  return `Voted ${said.join(', ')}`;
}

/* ---------- names and logos ---------- */

const logo = (seat: Seat) => avatarOf(seat.validator.description?.identity);
const link = (seat: Seat) => `/${props.chain}/staking/${seat.validator.operator_address}`;

/* ---------- the tally against the bonded stake ---------- */

// Whether a vote has been cast at all, which the shares of the options say.
const castAny = computed(() => {
  const shares = sharesOf(props.tally);
  return shares.yes + shares.no + shares.abstain + shares.veto > 0;
});
const turnout = computed(() => turnoutOf(props.tally, props.bonded));
// Each option as a share of all the bonded stake. The tally gives its share of the votes cast; the ruler wants
// this one, which is what the quorum is a share of.
const ofBonded = computed<Counts>(() => {
  const counts = countsOf(props.tally);
  const bonded = Number(props.bonded);
  // More may have been cast than is bonded today, and the ruler cannot show more than the whole of it.
  const part = (count: number) => (bonded > 0 && Number.isFinite(bonded) ? Math.min(100, (count / bonded) * 100) : 0);
  return { yes: part(counts.yes), no: part(counts.no), abstain: part(counts.abstain), veto: part(counts.veto) };
});
const quorum = computed(() => (props.thresholds.quorum ? props.thresholds.quorum * 100 : null));
// The quorum's mark keeps clear of the ends of the scale: where it lies near one, that end's label gives way.
const lowEnd = computed(() => quorum.value !== null && quorum.value < 14);
const highEnd = computed(() => quorum.value !== null && quorum.value > 86);
// A share too small for its two places is said to be under the least of them, and not to be nothing.
const share = (value: number) => (value > 0 && value < 0.005 ? '<0.01%' : pct(value));

const trackTell = computed(() => {
  if (turnout.value === null) return 'The bonded stake is not known, so no share of it can be given.';
  let said = `${props.cast} voted in all, which is more than is bonded today.`;
  if (!props.beyond) {
    const of = ofBonded.value;
    const parts = [
      `yes ${pct(of.yes)}`,
      `no ${pct(of.no)}`,
      `abstain ${pct(of.abstain)}`,
      `no with veto ${pct(of.veto)}`,
    ];
    said = `${pct(turnout.value)} of the bonded stake voted: ${parts.join(', ')}.`;
  }
  return quorum.value === null ? said : `${said} The quorum is ${percent(props.thresholds.quorum)}.`;
});
// What stands large on a lobby, and what it is: an option's share of the votes cast, and on the bench how many
// validators are on it.
const figureOf = (lobby: Column) =>
  lobby.key === 'none' ? int(lobby.seats.length) : castAny.value ? share(lobby.share) : '—';
const unitOf = (lobby: Column) =>
  lobby.key === 'none' ? (lobby.seats.length === 1 ? 'validator' : 'validators') : 'of the votes cast';
// What the mark on a bar says it is: on yes the pass mark, and on veto the mark past which the vote fails.
const markOf = (key: Lobby) =>
  key === 'veto'
    ? `Fails above ${percent(props.thresholds.veto)}`
    : `Passes above ${percent(props.thresholds.threshold)}`;

/* ---------- the validator under the pointer or the focus ---------- */

// The badge held: which validator, and where its middle and its top are, from the panel's corner. It is held as
// it was given: a validator is told of by its address, and not by being the same object after a tick.
interface Held {
  key: string;
  seat: Seat;
  x: number;
  top: number;
}
const held = shallowRef<Held | null>(null);
const card = ref<HTMLElement | null>(null);
// Where its card lies, in pixels: over the badge, and inside the panel.
const cardAt = ref({ left: '0px', top: '0px' });

async function tell(seat: Seat, event: Event) {
  const badge = event.currentTarget as HTMLElement | null;
  const frame = panel.value?.getBoundingClientRect();
  const box = badge?.getBoundingClientRect();
  if (!frame || !box) return;
  const key = seat.validator.operator_address;
  held.value = { key, seat, x: box.left - frame.left + box.width / 2, top: box.top - frame.top };
  // The card's width is known once it is drawn.
  await nextTick();
  const element = card.value;
  const at = held.value;
  // Another badge was held meanwhile, or the pointer left this one.
  if (!element || !at || at.key !== key) return;
  const half = element.offsetWidth / 2;
  cardAt.value = {
    left: `${Math.min(Math.max(at.x, half + 8), frame.width - half - 8)}px`,
    top: `${at.top - element.offsetHeight - 10}px`,
  };
}

// What a badge is named by, for what is read out: the validator, its vote, and its share of the power.
const told = (seat: Seat) => {
  const power = `${share(seat.share * 100)} of the voting power`;
  return `${seat.validator.description?.moniker || 'Validator'}: ${optionText(seat).toLowerCase()}, ${power}`;
};
// The tone a card gives a vote in: the option's own, and none for a validator that has not voted.
const toneOf = (seat: Seat) => (seat.weights ? `is-${seat.lobby}` : 'dim');

// The place in the set, in words: "1st of 100".
function ordinal(at: number): string {
  const last = at % 100;
  if (last >= 11 && last <= 13) return `${at}th`;
  return `${at}${['th', 'st', 'nd', 'rd'][at % 10] || 'th'}`;
}
// What is said of a validator's standing in the set: its share of the power, and its place.
const standing = (seat: Seat) =>
  `${share(seat.share * 100)} of the voting power · ${ordinal(seat.rank)} of ${int(seats.value.length)}`;

/* ---------- a vote read again ---------- */

// Where each badge stood before an update. A validator that votes leaves the bench for a lobby, which is another
// element in another place: the move is drawn from where its badge was to where it is now.
let stood = new Map<string, DOMRect>();
// A floor laid out again for another width is no move: every badge has a new place, and none is drawn travelling
// to it, least of all from a place measured against the width before.
let relaid = false;
onBeforeUpdate(() => {
  stood = relaid ? new Map<string, DOMRect>() : new Map();
  if (!relaid) {
    for (const badge of Array.from(root.value?.querySelectorAll<HTMLElement>('[data-seat]') || [])) {
      stood.set(badge.dataset.seat || '', badge.getBoundingClientRect());
    }
  }
  relaid = false;
});
onUpdated(() => {
  let moved = false;
  for (const badge of Array.from(root.value?.querySelectorAll<HTMLElement>('[data-seat]') || [])) {
    const before = stood.get(badge.dataset.seat || '');
    if (!before) continue;
    const after = badge.getBoundingClientRect();
    const dx = before.left - after.left;
    const dy = before.top - after.top;
    if (!dx && !dy) continue;
    moved = true;
    badge.style.transition = 'none';
    badge.style.transform = `translate(${dx}px, ${dy}px)`;
    // Read, that the place it is put in is drawn before it is taken from it.
    void badge.offsetWidth;
    badge.style.transition = '';
    badge.style.transform = '';
  }
  // A card is put over the badge it tells of. Once that has moved it is taken away, to not be left where the badge was.
  if (moved) held.value = null;
});
// The same for the floor being laid out another way.
watch([width, () => props.votes, () => props.validators], () => (held.value = null));
watch(width, () => (relaid = true));

// The lobby whose header is under the pointer. Its validators are then the ones lit.
const lit = ref<Lobby | null>(null);
</script>

<template>
  <section ref="panel" class="panel floor">
    <div class="panel-h">
      <h2>Validators</h2>
      <span class="meta">
        <template v-if="gone">who voted is no longer returned</template>
        <template v-else-if="failed">votes not returned</template>
        <template v-else-if="!read">Reading the votes…</template>
        <template v-else>{{ int(voted) }} of {{ int(seats.length) }} {{ voted === 1 ? 'has' : 'have' }} voted</template>
      </span>
    </div>

    <Empty v-if="!seats.length" icon="mdi:account-switch-outline" title="Validator set not returned">
      The {{ edition.noun }}’s nodes and its API have not returned the active set, so no validator can be placed by
      its vote. The figures below are the proposal’s own.
    </Empty>

    <div
      v-else
      ref="root"
      class="floor-lobbies"
      :class="{ 'is-waiting': !read && !gone, 'is-stacked': !widths }"
      :style="grid"
      :data-lit="lit || undefined"
    >
      <div
        v-for="lobby in lobbies"
        :key="lobby.key"
        class="floor-lobby"
        :class="`floor-lobby--${lobby.key}`"
        role="group"
        :aria-label="`${lobby.name}: ${lobby.seats.length} validator${lobby.seats.length === 1 ? '' : 's'}${
          lobby.key === 'none' ? '' : `, ${castAny ? share(lobby.share) : 'none'} of the votes cast`
        }`"
      >
        <div class="floor-head" @pointerenter="lit = lobby.key" @pointerleave="lit = null">
          <span class="floor-label">{{ lobby.name }}</span>
          <span class="floor-figure">{{ figureOf(lobby) }}</span>
          <span class="floor-unit">{{ unitOf(lobby) }}</span>
          <span class="floor-rule">
            <span class="floor-bar">
              <i
                :class="{ 'is-none': !(lobby.key === 'none' ? lobby.power : castAny && lobby.share) }"
                :style="{ width: `${lobby.key === 'none' ? lobby.power : castAny ? lobby.share : 0}%` }"
              ></i>
            </span>
            <b
              v-if="lobby.tick !== null"
              class="floor-tick"
              :style="{ left: `${lobby.tick}%` }"
              :title="markOf(lobby.key)"
            ></b>
          </span>
          <!-- Where no vote is returned, nothing is said of the validators: that none is placed is not that none
               voted. -->
          <template v-if="!gone">
            <span class="floor-sub">{{ lobby.stood }}</span>
            <span class="floor-sub">{{ share(lobby.power) }} of power</span>
          </template>
        </div>

        <div class="floor-seats">
          <RouterLink
            v-for="seat in lobby.seats"
            :key="seat.validator.operator_address"
            custom
            :to="link(seat)"
            v-slot="{ href, navigate }"
          >
            <a
              class="floor-seat"
              :class="{ 'is-on': !!seat.weights }"
              :data-seat="seat.validator.operator_address"
              :style="{ '--d': `${diameter(seat)}px`, '--ring': ring(seat) }"
              :href="href"
              :aria-label="told(seat)"
              @click="navigate"
              @pointerenter="tell(seat, $event)"
              @pointerleave="held = null"
              @focus="tell(seat, $event)"
              @blur="held = null"
            >
              <span class="floor-face">
                <img
                  v-if="logo(seat)"
                  class="floor-logo"
                  :src="logo(seat)"
                  alt=""
                  @error="discardAvatar(seat.validator.description?.identity, $event)"
                />
                <span v-else class="floor-mark">{{ monogram(seat.validator.description?.moniker) }}</span>
              </span>
            </a>
          </RouterLink>
        </div>

        <p v-if="lobby.named.length" class="floor-names">
          <span v-for="seat in lobby.named" :key="seat.validator.operator_address" class="floor-name">{{
            seat.validator.description?.moniker || 'Unknown validator'
          }}</span>
          <span v-if="lobby.others" class="floor-name dim"
            >and {{ int(lobby.others) }} other{{ lobby.others === 1 ? '' : 's' }}</span
          >
        </p>
      </div>
    </div>

    <p v-if="gone && seats.length" class="floor-note">
      Voting has ended, and no vote of this proposal is returned. The {{ edition.noun }} keeps its result; who voted,
      and which validator did not, can no longer be read.
    </p>
    <p v-else-if="failed && seats.length" class="floor-note">
      The {{ edition.noun }}’s nodes and its API did not return the votes of this proposal, so no validator can be
      placed by its vote.
    </p>
    <p v-else-if="cut !== undefined" class="floor-note">
      The first {{ int(cut) }} votes were read. A validator on the bench may have voted past them.
    </p>

    <div class="floor-foot">
      <div class="floor-turn">
        <div class="floor-read">
          <span class="floor-k">Of the bonded stake</span>
          <span class="floor-figure">
            {{ turnout === null ? '—' : beyond ? cast : pct(turnout) }}
            <small>{{ voting ? 'has voted' : 'voted' }}</small>
          </span>
        </div>
        <div class="floor-rule">
          <div class="floor-track" role="img" :aria-label="trackTell">
            <i class="y" :class="{ 'is-none': !ofBonded.yes }" :style="{ width: `${ofBonded.yes}%` }"></i>
            <i class="n" :class="{ 'is-none': !ofBonded.no }" :style="{ width: `${ofBonded.no}%` }"></i>
            <i class="a" :class="{ 'is-none': !ofBonded.abstain }" :style="{ width: `${ofBonded.abstain}%` }"></i>
            <i class="v" :class="{ 'is-none': !ofBonded.veto }" :style="{ width: `${ofBonded.veto}%` }"></i>
          </div>
          <b v-if="quorum !== null" class="floor-tick" :style="{ left: `${quorum}%` }"></b>
        </div>
        <div class="floor-scale">
          <span v-if="!lowEnd">0%</span>
          <span v-if="quorum !== null" class="floor-quorum-label" :style="{ left: `${quorum}%` }"
            >quorum {{ percent(thresholds.quorum) }}</span
          >
          <span v-if="!highEnd" class="is-end">100%</span>
        </div>
      </div>
      <p class="note">
        <template v-if="thresholds.veto"
          >Passes above {{ percent(thresholds.threshold) }} yes and at or below {{ percent(thresholds.veto) }} veto,
          once {{ percent(thresholds.quorum) }} of the bonded tokens has voted. </template
        ><template v-if="beyond"
          >More was cast than the {{ edition.noun }} has bonded today: the vote was taken against a larger stake, so
          no share of today’s stake is given. </template
        ><template v-if="verdict"
          ><span
            :class="{
              't-live': verdict.includes('meets every threshold') || verdict.includes('passes the vote'),
              't-danger': verdict.includes('fails') || verdict.includes('fell short'),
            }"
            >{{ verdict }}</span
          ></template
        ><template v-else-if="voting && !castAny">Nobody has voted on this proposal so far.</template>
      </p>
    </div>

    <div v-if="held" ref="card" class="floor-card" :style="cardAt" role="tooltip">
      <span class="floor-seat" :style="{ '--d': '26px', '--ring': ring(held.seat) }"
        ><span class="floor-face">
          <img
            v-if="logo(held.seat)"
            class="floor-logo"
            :src="logo(held.seat)"
            alt=""
            @error="discardAvatar(held.seat.validator.description?.identity, $event)"
          />
          <span v-else class="floor-mark">{{ monogram(held.seat.validator.description?.moniker) }}</span> </span
      ></span>
      <span class="floor-card-text">
        <span class="floor-card-name">{{ held.seat.validator.description?.moniker || 'Unknown validator' }}</span>
        <span class="floor-card-line" :class="toneOf(held.seat)">{{ optionText(held.seat) }}</span>
        <span class="floor-card-line dim">{{ standing(held.seat) }}</span>
      </span>
    </div>
  </section>
</template>
