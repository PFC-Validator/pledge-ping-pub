<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { archiveFor, type HeightRange } from '@/libs/archive';
import { edition } from '@/libs/edition';
import { int } from '@/libs/format';
import { useBaseStore } from '@/stores';

const props = defineProps<{ chain: string; source?: 'Archive' | 'Live node' }>();
const base = useBaseStore();
const archive = computed(() => archiveFor(edition.edition, props.chain));
const ranges = ref<HeightRange[]>();
const failed = ref(false);
const lag = computed(() => {
  const end = ranges.value?.at(-1)?.end_height;
  return end ? Number(base.latest?.block?.header?.height || 0) - end : 0;
});

watch(archive, (api, _, cleanup) => {
  ranges.value = undefined;
  failed.value = false;
  if (!api) return;
  const controller = new AbortController();
  const { signal } = controller;
  const refresh = async () => {
    try {
      const data = await api.coverage(signal);
      if (!signal.aborted) {
        ranges.value = data;
        failed.value = false;
      }
    } catch {
      if (!signal.aborted) failed.value = true;
    }
  };
  refresh();
  const timer = setInterval(refresh, 60000);
  cleanup(() => { controller.abort(); clearInterval(timer); });
}, { immediate: true });
</script>

<template>
  <div v-if="archive" class="coverage muted" role="status">
    <span v-if="source" class="chip">{{ source }}</span>
    <span v-if="failed">Archive coverage unavailable</span>
    <span v-else-if="!ranges">Checking archive coverage…</span>
    <span v-else-if="!ranges.length">No blocks archived yet</span>
    <template v-else>
      <span>Archived blocks</span>
      <span v-for="range in ranges" :key="range.start_height" class="mono">
        <RouterLink :to="`/${chain}/block/${range.start_height}`">{{ int(range.start_height) }}</RouterLink>–<RouterLink
          :to="`/${chain}/block/${range.end_height}`">{{ int(range.end_height) }}</RouterLink>
      </span>
      <span v-if="ranges.length > 1">Gaps between ranges</span>
      <span v-if="lag > 0">{{ int(lag) }} {{ lag === 1 ? 'block' : 'blocks' }} behind live</span>
    </template>
  </div>
</template>

<style scoped>
.coverage { display: flex; align-items: center; flex-wrap: wrap; gap: .4rem .75rem; font-size: .82rem; margin-block: .7rem; }
.coverage a { text-decoration: underline; text-underline-offset: .15em; }
</style>
