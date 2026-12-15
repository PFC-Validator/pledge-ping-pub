<script setup lang="ts">
import { computed, ref } from 'vue';
import { useElementSize } from '@vueuse/core';
import { LINEAGE } from '@/libs/lanes';

// The lineage chart: a shared height axis from the Phoenix snapshot, one track per lane. The tracks are drawn from
// the lanes' live heads, so the gap between them is what the chart shows.
interface Head {
  name: string;
  // The lane's version, "v1", which is also the key of its colour.
  version: string;
  height: number;
}

interface Track extends Head {
  x: number;
  y: number;
}

const props = defineProps<{
  // A lane that is not answering has no head.
  v1: Head | null;
  v2: Head | null;
  v3: Head | null;
  // The name of the third lane while it has not launched, for its pending label.
  pendingName?: string;
  // The version of the lane Keplr's entry is on, when Keplr says: its head is ringed in the lane's colour.
  wallet?: string;
}>();

const chart = ref<HTMLElement>();
const { width } = useElementSize(chart);
const W = computed(() => Math.max(330, Math.min(780, width.value || 780)));
const H = 218;
const X0 = 16;
const X1 = computed(() => W.value - (W.value < 520 ? 112 : 150));
const Y = [58, 118, 178];
const DY = Y[1] - Y[0];
const number = new Intl.NumberFormat('en-US');
const firstHeight = LINEAGE.phoenixState + 1;

const min = LINEAGE.phoenixState - 260;
const max = computed(
  () => Math.max(props.v1?.height || firstHeight, props.v2?.height || firstHeight, props.v3?.height || 0) + 520,
);

const x = (height: number) => X0 + ((height - min) / (max.value - min)) * (X1.value - X0);
const f = (n: number) => n.toFixed(1);

// A round step that gives three or four ticks.
function niceStep(raw: number) {
  const power = Math.pow(10, Math.floor(Math.log10(raw)));
  const unit = raw / power;
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5.5 ? 5 : 10) * power;
}

const ticks = computed(() => {
  const out: { x: string; label: string; near: boolean }[] = [];
  const step = niceStep((max.value - min) / (W.value < 520 ? 2 : 4));
  for (let height = Math.ceil(min / step) * step; height <= max.value; height += step) {
    const at = x(height);
    out.push({ x: f(at), label: number.format(height), near: at < 44 });
  }
  return out;
});

// Each lane on its own track, at its live head. A lane that is not answering has no track.
const track = (head: Head | null, row: number): Track | null =>
  head ? { ...head, x: x(head.height), y: Y[row] } : null;
const first = computed(() => track(props.v1, 0));
const second = computed(() => track(props.v2, 1));
const third = computed(() => track(props.v3, 2));

const startX = computed(() => f(x(firstHeight)));
const cutX = computed(() => f(x(LINEAGE.v2Cut)));

// Pledge v2 runs on the v1 line until its cut, then follows its own.
const secondPath = computed(() => {
  if (!second.value) return '';
  // On a narrow chart the v2 head can be less than a full bend beyond its snapshot.
  const bend = Math.min(22, Math.max(0, second.value.x - x(LINEAGE.v2Cut)));
  const mid = f(bend / 2);
  return `M${startX.value} ${Y[0]}H${cutX.value}c${mid} 0 ${mid} ${DY} ${f(bend)} ${DY}H${f(second.value.x)}`;
});

// Pledge v3 starts from v2.23 state, so it leaves from v2's head: a dashed line while it has not launched.
const thirdPath = computed(() => {
  // Without a name there is no third lane to draw.
  if (!second.value || (!third.value && !props.pendingName)) return null;
  const start = f(second.value.x - 14);
  return third.value
    ? `M${start} ${Y[1]}c10 0 10 ${DY} 22 ${DY}H${f(third.value.x)}`
    : `M${start} ${Y[1]}c10 0 10 ${DY} 22 ${DY}h12`;
});

// Where the pending v3 sits at the end of its dashed line.
const thirdPendingX = computed(() => (second.value ? second.value.x + 36 : 0));
const pendingLabelX = computed(() => Math.min(W.value - 100, thirdPendingX.value + 12));

const heads = computed(() => [first.value, second.value, third.value].filter((t): t is Track => !!t));

const drift = computed(() => {
  const a = first.value;
  const b = second.value;
  if (!a || !b) return null;
  const gap = a.height - b.height;
  const left = Math.min(a.x, b.x);
  const right = Math.max(a.x, b.x);
  const text = !gap
    ? `${b.name} is level with ${a.name}`
    : `${b.name} ${gap > 0 ? 'trails' : 'leads'} ${a.name} by ${number.format(Math.abs(gap))} blocks`;
  return { gap, text, left, right, x: (left + right) / 2, y: (Y[0] + Y[1]) / 2 };
});

// The head of the lane Keplr is on, when that lane is answering.
const walletHead = computed(() => heads.value.find((head) => head.version === props.wallet) || null);

const label = computed(() => {
  const parts = [
    `Testnet history. Pledge v1 uses Phoenix state from block ${number.format(LINEAGE.phoenixState)}. Pledge v2 starts from Pledge v1 state.`,
  ];
  if (drift.value) parts.push(`${drift.value.text}.`);
  parts.push(
    third.value
      ? `${props.v3?.name} is at height ${number.format(props.v3?.height || 0)}.`
      : `${props.pendingName || 'The third lane'} has not launched.`,
  );
  if (props.wallet) {
    parts.push(
      walletHead.value
        ? `Keplr is on ${walletHead.value.name}.`
        : `Keplr is on Pledge ${props.wallet}, which is ${props.wallet === 'v3' && !third.value ? 'not launched yet' : 'not answering'}.`,
    );
  }
  return parts.join(' ');
});
</script>

<template>
  <div ref="chart">
  <svg class="lineage" style="min-width: 0" :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="label">
    <line v-for="tick in ticks" :key="tick.label" class="lin-grid" :x1="tick.x" y1="30" :x2="tick.x" y2="190" />
    <text
      v-for="tick in ticks"
      :key="`t-${tick.label}`"
      class="lin-tick"
      :x="tick.near ? 0 : tick.x"
      y="18"
      :text-anchor="tick.near ? 'start' : 'middle'"
    >
      {{ tick.label }}
    </text>

    <line class="lin-start" :x1="startX" y1="30" :x2="startX" y2="190" />
    <text class="lin-startlabel" :x="startX" y="208">Pledge v1 start</text>
    <circle :cx="startX" :cy="Y[0]" r="4" fill="hsl(var(--ember))" />

    <line v-if="first" class="lin-track" style="stroke: hsl(var(--lane-ink-v1))" :x1="startX" :y1="Y[0]" :x2="f(first.x)" :y2="Y[0]" />
    <path v-if="second" class="lin-track" style="stroke: hsl(var(--lane-ink-v2))" :d="secondPath" />
    <circle v-if="second" :cx="cutX" :cy="Y[0]" r="4" fill="hsl(var(--panel))" stroke="hsl(var(--lane-ink-v2))" stroke-width="2">
      <title>{{ second.name }} uses a snapshot at height {{ number.format(LINEAGE.v2Cut) }}</title>
    </circle>

    <path v-if="thirdPath" style="stroke: hsl(var(--lane-ink-v3))" :class="third ? 'lin-track' : 'lin-pending'" :d="thirdPath" />
    <circle v-if="thirdPath && !third" class="lin-hollow" :cx="f(thirdPendingX)" :cy="Y[2]" r="5" />

    <g v-for="head in heads" :key="head.name">
      <circle class="lin-halo" :cx="f(head.x)" :cy="head.y" r="10" />
      <circle class="lin-head" :style="{ fill: `hsl(var(--lane-ink-${head.version}))` }" :cx="f(head.x)" :cy="head.y" r="5" />
      <!-- The lane Keplr is on: its head ringed in the lane's own colour, and said under its height. -->
      <circle
        v-if="head.version === wallet"
        class="lin-wallet"
        :cx="f(head.x)"
        :cy="head.y"
        r="9"
        :style="{ stroke: `hsl(var(--lane-ink-${head.version}))` }"
      />
      <text class="lin-lane" :style="{ fill: `hsl(var(--lane-ink-${head.version}))` }" :x="f(head.x + 16)" :y="head.y - 1">{{ head.name }}</text>
      <text class="lin-h" :x="f(head.x + 16)" :y="head.y + 14">{{ number.format(head.height) }}</text>
      <text
        v-if="head.version === wallet"
        class="lin-keplr"
        :x="f(head.x + 16)"
        :y="head.y + 27"
        :style="{ fill: `hsl(var(--lane-ink-${head.version}))` }"
      >
        Keplr is here
      </text>
    </g>
    <template v-if="thirdPath && !third">
      <text class="lin-lane" :x="f(pendingLabelX)" :y="Y[2] + 4">{{ pendingName }}</text>
      <text class="lin-h" :x="f(pendingLabelX)" :y="Y[2] + 19">launch pending</text>
    </template>

    <template v-if="drift && drift.right - drift.left > 150">
      <path class="lin-drift" :d="`M${f(drift.right)} ${f(drift.y - 5)}v5H${f(drift.left)}v-5`" />
      <text class="lin-driftlabel" :x="f(drift.x)" :y="f(drift.y - 8)" text-anchor="middle">{{ number.format(Math.abs(drift.gap)) }} blocks</text>
    </template>
  </svg>
  </div>
</template>
