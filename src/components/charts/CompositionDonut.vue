<script setup lang="ts">
import { computed, ref } from 'vue';
import { Icon } from '@/plugins/icons';
import TokenFace from '@/components/TokenFace.vue';
import { pct } from '@/libs/format';
import { figure, tintOf, worth } from '@/libs/tokens';
import type { Slice } from '@/composables/useHoldings';
import { edition } from '@/libs/edition';

// What an address holds, counted in each token, as a ring: one colour for each token, the same wherever that
// token is shown, and the largest few named beside it.
const props = defineProps<{ slices: Slice[]; unit: string }>();
const NAMED = 6;

const active = ref(-1);
const total = computed(() => props.slices.reduce((sum, slice) => sum + slice.value, 0));
const share = (value: number) => (total.value > 0 ? (value / total.value) * 100 : 0);
const percent = (value: number) => (value > 0 && value < 0.01 ? '<0.01%' : pct(value));

interface Part {
  key: string;
  token: Slice['token'] | undefined;
  amount: number;
  value: number;
  index: number;
  color: string;
}
const parts = computed<Part[]>(() => {
  const top: Part[] = props.slices.slice(0, NAMED).map((slice, index) => ({
    key: slice.key,
    token: slice.token,
    amount: slice.amount,
    value: slice.value,
    index,
    color: `hsl(${tintOf(slice.token.symbol)})`,
  }));
  const rest = props.slices.slice(NAMED);
  if (rest.length) {
    const value = rest.reduce((sum, slice) => sum + slice.value, 0);
    top.push({ key: 'others', token: undefined, amount: 0, value, index: -1, color: 'hsl(var(--text-3))' });
  }
  return top.filter((part) => part.value > 0);
});
// Tokens can share a name, having arrived by other channels; where they do, the channel tells them apart.
const named = (token: Part['token']) =>
  token && props.slices.filter((slice) => slice.token.symbol === token.symbol).length > 1 && token.channel
    ? `${token.symbol} ch-${token.channel}`
    : token?.symbol || 'others';
// What a line says when it is rested on: how much of the token, and what that comes to.
const tip = (part: Part) =>
  part.token ? `${figure(part.amount)} ${part.token.symbol} · ${worth(part.value)} ${props.unit}` : `${worth(part.value)} ${props.unit}`;

// The ring is drawn as arcs laid end to end, each one a dash on the same circle, with a gap between neighbours.
const RADIUS = 58;
const RING = 2 * Math.PI * RADIUS;
const arcs = computed(() => {
  let offset = 0;
  const gap = parts.value.length > 1 ? 2 : 0;
  return parts.value.map((part) => {
    const length = (part.value / total.value) * RING;
    const arc = { ...part, length, gap, offset, on: active.value === -1 || active.value === part.index };
    offset += length;
    return arc;
  });
});

const label = computed(
  () =>
    `What is held, by token: ${parts.value
      .map((part) => `${named(part.token)} ${percent(share(part.value))}`)
      .join(', ')}.`,
);
</script>

<template>
  <div v-if="total > 0" class="donut-wrap">
    <svg viewBox="0 0 160 160" class="donut" role="img" :aria-label="label">
      <circle cx="80" cy="80" :r="RADIUS" fill="none" class="donut-track" stroke-width="22" />
      <circle
        v-for="arc in arcs"
        :key="arc.key"
        cx="80"
        cy="80"
        :r="RADIUS"
        fill="none"
        :stroke="arc.color"
        stroke-width="22"
        :stroke-dasharray="`${Math.max(arc.length - arc.gap, 0)} ${RING - arc.length + arc.gap}`"
        :stroke-dashoffset="-arc.offset"
        :class="{ 'is-off': !arc.on }"
        transform="rotate(-90 80 80)"
        @mouseenter="active = arc.index"
        @mouseleave="active = -1"
      />
    </svg>
    <ul class="donut-legend">
      <li
        v-for="part in parts"
        :key="part.key"
        :class="{ 'is-off': active !== -1 && active !== part.index }"
        :title="tip(part)"
        @mouseenter="active = part.index"
        @mouseleave="active = -1"
      >
        <TokenFace v-if="part.token" :token="part.token" small />
        <span v-else class="face face--sm face--others" aria-hidden="true">···</span>
        <span class="donut-label">{{ part.token ? named(part.token) : 'Others' }}</span>
        <span class="donut-value">{{ worth(part.value) }} <span class="dim">{{ unit }}</span></span>
        <span class="num donut-share">{{ percent(share(part.value)) }}</span>
      </li>
    </ul>
  </div>
  <div v-else class="empty">
    <Icon icon="mdi:chart-donut" class="text-xl dim" />
    <div class="empty-title">Nothing to show by value</div>
    <p>No pool on this {{ edition.noun }} trades what is held for the staking token, so nothing can be valued.</p>
  </div>
</template>
