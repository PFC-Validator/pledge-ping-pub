<script setup lang="ts">
import { computed } from 'vue';
import { int, percent } from '@/libs/format';
import type { appVoteImpact, Group, Projection } from '@/libs/alliances';

const props = defineProps<{
  impact: ReturnType<typeof appVoteImpact>;
  selected: string;
  range: Projection;
  rate: number;
}>();
const emit = defineEmits<{ (e: 'select', app: string): void; (e: 'group', group: Group): void }>();
const active = computed(() => props.impact.rows?.find((r) => r.app === props.selected) ?? props.impact.rows?.[0]);
const largest = computed(() => Math.max(0, ...(props.impact.rows ?? []).map((r) => Math.abs(r.delta))));
const unit = computed(() => (props.range === 'Per block' ? 'block' : props.range));

function value(fraction: number, signed = false) {
  if (!Number.isFinite(props.rate)) return '—';
  if (!fraction) return '0';
  const number = Math.abs(fraction) * props.rate;
  const prefix = fraction < 0 ? '−' : signed ? '+' : '';
  const perBlock = props.range === 'Per block';
  if (number < (perBlock ? 0.0001 : 1)) return prefix + (perBlock ? '<0.0001' : '<1');
  return prefix + (perBlock ? number.toFixed(4) : int(Math.round(number)));
}
function relative(now: number, delta: number) {
  if (!now) return 'New';
  if (!delta) return 'Unchanged';
  return (delta > 0 ? '+' : '−') + percent(Math.abs(delta) / now);
}
const tone = (delta: number) => (delta > 0 ? 'gain' : delta < 0 ? 'loss' : '');
</script>

<template>
  <div class="impact">
    <p v-if="impact.message" class="panel-b" role="status">{{ impact.message }}</p>
    <template v-else-if="active">
      <div class="intro">
        <strong>Period {{ impact.period }} · provisional · LUNA / {{ unit }}</strong>
        <span
          >Both columns use today’s reward rate and group weights. Only the ve vote splits change. Groups without a
          gauge stay fixed.</span
        >
      </div>
      <div class="comparison headings">
        <span>App</span><span class="axis"><span>Loss</span><span>Gain</span></span> <span>Now</span><span>Next</span
        ><span>Change</span>
      </div>
      <button
        v-for="row in impact.rows"
        :key="row.app"
        class="comparison result"
        :aria-pressed="active.app === row.app"
        @click="emit('select', row.app)"
      >
        <strong>{{ row.app }}</strong>
        <span class="scale" aria-hidden="true">
          <i
            v-if="row.delta"
            :class="tone(row.delta)"
            :style="{ width: (50 * Math.abs(row.delta)) / largest + '%' }"
          ></i>
        </span>
        <span>{{ value(row.now) }}</span>
        <b>{{ value(row.next) }}</b>
        <strong :class="tone(row.delta)"
          >{{ value(row.delta, true) }}<small>{{ relative(row.now, row.delta) }}</small></strong
        >
      </button>
      <div class="panel-h breakdown">
        <h2>{{ active.app }} by group</h2>
        <span class="meta">LUNA / {{ unit }}</span>
      </div>
      <div class="comparison headings">
        <span>Group</span><span class="split-label">Share of group rewards</span> <span>Now</span><span>Next</span
        ><span>Change</span>
      </div>
      <button
        v-for="s in active.sources"
        :key="s.group.denom"
        class="comparison source-row"
        :title="'View ' + s.group.name + ' destinations'"
        @click="emit('group', s.group)"
      >
        <b>{{ s.group.name }}</b>
        <span class="splits">{{ percent(s.now / s.group.share) }} → {{ percent(s.next / s.group.share) }}</span>
        <span>{{ value(s.now) }}</span><b>{{ value(s.next) }}</b>
        <b :class="tone(s.delta)">{{ value(s.delta, true) }}</b>
      </button>
      <p class="footnote">
        Changes use unrounded amounts and percentages are relative to today’s allocation. Votes can change until the
        seven-day period closes.
      </p>
    </template>
  </div>
</template>

<style scoped>
.impact {
  font-size: var(--fs-14);
}
.intro,
.footnote {
  padding: 12px 16px;
  color: hsl(var(--text-2));
  font-size: var(--fs-13);
  line-height: 1.55;
}
.intro strong {
  color: hsl(var(--warn-text));
  margin-right: 12px;
  white-space: nowrap;
}
.comparison {
  display: grid;
  align-items: center;
  grid-template-columns: 156px minmax(0, 1fr) repeat(3, minmax(111px, 12%));
  gap: 16px;
  text-align: right;
  padding: 10px 16px;
  width: 100%;
}
.comparison > :first-child,
.split-label,
.splits {
  text-align: left;
}
.headings,
.splits,
.result small,
.footnote {
  font-size: var(--fs-12);
  color: hsl(var(--text-3));
}
.result,
.source-row,
.breakdown,
.footnote {
  border-top: 1px solid var(--hairline);
}
.result {
  min-height: 64px;
}
.result[aria-pressed='true'] {
  background: var(--sel);
  box-shadow: inset 3px 0 hsl(var(--live));
}
.comparison:hover:is(button) {
  background: var(--row-hover);
}
.result strong:last-child {
  font-size: var(--fs-16);
}
.result small {
  display: block;
  font-weight: 500;
  margin-top: 2px;
}
.axis {
  display: flex;
  justify-content: space-between;
}
.scale {
  height: 14px;
  position: relative;
  background: hsl(var(--idle) / 0.1);
}
.scale::after {
  content: '';
  position: absolute;
  left: 50%;
  top: -5px;
  height: 24px;
  border-left: 1px solid hsl(var(--text-3));
}
.scale i {
  position: absolute;
  height: 100%;
}
.gain {
  color: hsl(var(--live-text));
}
.loss {
  color: hsl(var(--warn-text));
}
.scale .gain {
  left: 50%;
  background: hsl(var(--live));
}
.scale .loss {
  right: 50%;
  background: hsl(var(--warn));
}
.breakdown {
  background: hsl(var(--well));
  padding: 12px 16px;
}
.source-row {
  min-height: 44px;
  font-size: var(--fs-13);
}
.source-row b:first-child {
  color: hsl(var(--link));
}
.source-row:hover b:first-child {
  text-decoration: underline;
}
@container (max-width:820px) {
  .comparison {
    grid-template-columns: minmax(0, 1fr) repeat(3, minmax(88px, 19%));
    gap: 8px;
  }
  .scale,
  .splits {
    grid-row: 2;
    grid-column: 1/-1;
  }
  .axis,
  .split-label {
    display: none;
  }
  .scale {
    height: 8px;
    margin-block: 5px;
  }
  .scale::after {
    height: 14px;
    top: -3px;
  }
}
@container (max-width:530px) {
  .comparison {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    font-size: var(--fs-13);
    padding: 10px 12px;
    gap: 6px;
  }
  .comparison > :first-child {
    grid-column: 1/-1;
  }
  .comparison > :nth-child(3) {
    text-align: left;
  }
  .headings > :first-child {
    display: none;
  }
  .headings {
    font-size: var(--fs-12);
    padding-block: 6px;
  }
  .result strong:last-child {
    font-size: var(--fs-14);
  }
  .result small {
    display: block;
    font-size: var(--fs-11);
  }
  .result > :nth-child(3),
  .result > :nth-child(4) {
    align-self: start;
  }
  .intro strong {
    display: block;
    white-space: normal;
  }
  .intro,
  .footnote {
    padding: 10px 12px;
    font-size: var(--fs-12);
  }
  .source-row .splits {
    grid-row: 1;
    text-align: right;
    grid-column: 2/-1;
  }
  .source-row > :first-child {
    grid-column: 1;
  }
}
</style>
