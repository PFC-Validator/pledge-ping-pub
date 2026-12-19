<script setup lang="ts">
import { ref, onUnmounted } from 'vue';
import { useLanes } from '@/stores/useLanes';
import LaneTimeline from './LaneTimeline.vue';

const lanes = useLanes();
const now = ref(Date.now());
const timer = setInterval(() => { now.value = Date.now(); }, 1000);
onUnmounted(() => clearInterval(timer));
</script>

<template>
  <section class="panel lane-health">
    <div class="panel-h">
      <h2>Block production</h2>
      <button type="button" class="btn" :aria-busy="lanes.refreshing" @click="lanes.refresh(true)">
        {{ lanes.refreshing ? 'Checking…' : 'Refresh' }}
      </button>
    </div>
    <div class="window-note">Last 90 seconds · One mark per block</div>
    <div v-if="lanes.liveCount" class="lane-grid labels" aria-hidden="true">
      <span>Testnet</span>
      <span>Latest block</span>
      <div class="time-scale"><span>90s ago</span><span>60s</span><span>30s</span><span>Now</span></div>
      <span>Mean interval</span>
      <span>Last commit</span>
    </div>
    <LaneTimeline v-for="item in lanes.lanes" :key="item.chainName" :item="item" :now="now" />
  </section>
</template>

<style scoped>
.lane-health { margin: 12px 0; }
.lane-grid {
  display: grid;
  grid-template-columns: 9rem 8.5rem minmax(0, 1fr) 6rem 7rem;
  align-items: center;
  gap: 10px 20px;
  padding: 14px 18px;
}
.labels { padding-block: 12px 4px; color: hsl(var(--text-2)); font-size: var(--fs-12); }
.time-scale { display: flex; justify-content: space-between; font-family: var(--mono); }
@media (max-width: 900px) {
  .lane-grid { grid-template-columns: 1fr 1fr 1fr 1fr; gap: 8px; }
  .labels { display: none; }
}
@media (max-width: 560px) {
  .lane-grid { grid-template-columns: 1fr 1fr; padding-inline: 12px; }
}
</style>
