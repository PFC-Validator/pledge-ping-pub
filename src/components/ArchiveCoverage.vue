<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { HeightRange } from '@/libs/archive';
import { archiveSource, selectedArchive } from '@/composables/useArchive';
import { edition } from '@/libs/edition';
import { int } from '@/libs/format';
import { useBaseStore } from '@/stores';

const props = defineProps<{ chain: string; source?: 'Archive' | 'Live node' }>();
const base = useBaseStore();
const archive = computed(() => selectedArchive(props.chain));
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
    <label v-if="edition.edition === 'phoenix'" class="picker">
      History
      <select v-model="archiveSource" class="select select-sm">
        <option value="current">Current archive</option>
        <option value="legacy">Legacy archive</option>
      </select>
    </label>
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
    <span v-if="edition.edition === 'phoenix'" class="note">
      {{ archiveSource === 'current' ? 'Try the legacy archive for older blocks during backfill.' : 'Legacy coverage is separate. Switch to the current archive for recent blocks.' }}
    </span>
  </div>
</template>

<style scoped>
.coverage { display: flex; align-items: center; flex-wrap: wrap; gap: .4rem .75rem; font-size: .82rem; margin-block: .7rem; }
.picker { display: inline-flex; gap: .45rem; align-items: center; }
.note { flex-basis: 100%; }
.coverage a { text-decoration: underline; text-underline-offset: .15em; }
</style>
