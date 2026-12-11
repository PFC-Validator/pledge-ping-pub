<script setup lang="ts">
defineProps<{
  // Percentages on the same 0–100 scale. Null means the observation is unavailable.
  value: number | null;
  threshold?: number | null;
}>();
</script>

<template>
  <div class="threshold-bar" aria-hidden="true">
    <span v-if="value !== null" class="threshold-fill" :style="{ width: `${value}%` }"></span>
    <span
      v-if="threshold != null"
      class="threshold-line"
      :style="{ left: `clamp(1px, ${threshold}%, calc(100% - 1px))` }"
    ></span>
  </div>
</template>

<style scoped>
.threshold-bar {
  position: relative;
  height: 9px;
  border-radius: 2px;
  background: hsl(var(--well));
  box-shadow: inset 0 0 0 1px hsl(var(--line));
}
.threshold-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: hsl(var(--bar-color, var(--live)));
}
.threshold-line {
  position: absolute;
  top: -3px;
  bottom: -3px;
  border-left: 2px solid hsl(var(--text));
  transform: translateX(-50%);
}
</style>
