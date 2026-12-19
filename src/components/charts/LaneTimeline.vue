<script setup lang="ts">
import { computed } from 'vue';
import { useBlockHistory } from '@/composables/useBlockHistory';
import { nodeOf } from '@/libs/node';
import { duration } from '@/libs/lanes';
import { clock, int } from '@/libs/format';
import type { LaneView } from '@/stores/useLanes';

const props = defineProps<{ item: LaneView; now: number }>();
const reading = computed(() => props.item.reading);
const { blocks, mean, unavailable } = useBlockHistory(
  () => props.item.live ? nodeOf(props.item.chainName, props.item.chain) : undefined,
  () => reading.value?.height,
);
const visible = computed(() => blocks.value.filter(({ time }) => time >= props.now - 90000 && time <= props.now));
const age = computed(() => Math.max(0, props.now - Date.parse(reading.value?.time || '')));
const delayed = computed(() => age.value >= Math.max(30000, (mean.value || 0) * 5000));
const ageLabel = computed(() => !Number.isFinite(age.value) ? '—' : age.value < 1000 ? 'Just now' : duration(age.value) + ' ago');
</script>

<template>
  <div class="lane-grid lane-row" :style="{ '--ink': 'var(--lane-ink-' + item.version + ')' }">
    <div>
      <RouterLink class="name" :to="'/' + item.chainName">Pledge {{ item.version }}</RouterLink>
      <span class="caption">{{ item.tag }}</span>
    </div>
    <template v-if="item.live && reading">
      <div>
        <RouterLink class="num" :to="'/' + item.chainName + '/block/' + reading.height">{{ int(reading.height) }}</RouterLink>
        <span class="caption" :class="{ late: delayed }" :title="clock(reading.time)">{{ ageLabel }}</span>
      </div>
      <div class="track">
        <span class="caption" v-if="unavailable">History unavailable</span>
        <span class="caption" v-else-if="!blocks.length">Reading blocks…</span>
        <span class="late" v-else-if="!visible.length">No blocks in this window</span>
        <i v-for="block in visible" :key="'tick-' + block.height" class="tick" aria-hidden="true"
          :style="{ left: (1 - (now - block.time) / 90000) * 100 + '%' }" />
        <RouterLink v-for="block in visible" :key="block.height" class="mark"
          :to="'/' + item.chainName + '/block/' + block.height"
          :style="{ left: (1 - (now - block.time) / 90000) * 100 + '%' }"
          :title="'#' + int(block.height) + ' · ' + clock(block.time) + ' · ' + block.txs + ' tx'"
          :aria-label="'Block ' + block.height + ' at ' + clock(block.time)" />
      </div>
      <div>
        <span class="num">{{ mean === null ? '—' : mean.toFixed(2) + ' s' }}</span>
        <span class="caption narrow">Mean interval</span>
      </div>
      <RouterLink class="commit" :to="'/' + item.chainName + '/consensus'">
        <span :class="{ late: delayed || reading.signed.length < reading.activeSet }">
          {{ delayed ? 'Check consensus' : reading.activeSet ? reading.signed.length + '/' + reading.activeSet + ' signed' : 'Consensus' }}
        </span>
        <span v-if="reading.activeSet" aria-hidden="true" class="count">
          <i v-for="n in reading.activeSet" :key="n" :class="{ missing: n > reading.signed.length }"></i>
        </span>
      </RouterLink>
      <details v-if="visible.length" class="block-list">
        <summary>Browse recent blocks</summary>
        <RouterLink v-for="block in [...visible].reverse()" :key="block.height"
          :to="'/' + item.chainName + '/block/' + block.height">
          <span>#{{ int(block.height) }}</span>
          <span>{{ clock(block.time) }}</span>
        </RouterLink>
      </details>
    </template>
    <span v-else class="inactive" :class="{ 't-danger': reading?.failed && !item.staged }">
      {{ item.staged ? 'Launch pending' : reading?.failed ? 'Node unreachable' : 'Connecting…' }}
    </span>
  </div>
</template>

<style scoped>
.lane-row + .lane-row { border-top: 1px solid hsl(var(--line)); }
.name { font-size: var(--fs-16); font-weight: 600; color: hsl(var(--ink)); }
.num { font-size: var(--fs-16); color: hsl(var(--text)); }
.caption, .inactive { color: hsl(var(--text-2)); font-size: var(--fs-12); display: block; }
.inactive { grid-column: 2 / -1; }
.late { color: hsl(var(--warn-text)); }
a:hover { text-decoration: underline; }
.track {
  position: relative;
  height: 36px;
  display: flex;
  align-items: center;
  background: repeating-linear-gradient(to right, hsl(var(--line)) 0 1px, transparent 1px 33.3333%);
  border-right: 1px solid hsl(var(--line));
}
.track:has(.mark)::before { content: ''; width: 100%; border-top: 1px solid hsl(var(--line)); }
.mark { position: absolute; top: 0; bottom: 0; width: 5%; transform: translateX(-50%); display: grid; place-items: center; }
.mark::before { content: ''; width: 5px; height: 24px; background: hsl(var(--ink) / .8); }
.mark:is(:last-child,:hover,:focus-visible)::before { height: 36px; background: hsl(var(--ink)); }
.commit { color: hsl(var(--text)); font-size: var(--fs-12); }
.count { display: flex; gap: 3px; margin-top: 6px; }
.count i { flex: 1; max-width: 12px; height: 7px; background: hsl(var(--live)); }
.count .missing { background: hsl(var(--danger)); }
.narrow { display: none; }
.block-list, .tick { display: none; }
@media (max-width: 1100px), (pointer: coarse) {
  .mark { display: none; }
  .tick { display: block; position: absolute; width: 5px; height: 24px; transform: translateX(-50%); background: hsl(var(--ink)); }
  .block-list { display: block; grid-column: 1 / -1; }
  .block-list summary, .block-list a { min-height: 44px; padding-block: 12px; color: hsl(var(--ink)); cursor: pointer; }
  .block-list a { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px; border-top: 1px solid hsl(var(--line)); }
}
@media (max-width: 900px) {
  .track { grid-column: 1 / -1; grid-row: 2; }
  .narrow { display: block; }
}
</style>
