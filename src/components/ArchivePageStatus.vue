<script setup lang="ts">
defineProps<{ state: 'loading' | 'ready' | 'failed'; more: string; empty: boolean; emptyText: string }>();
defineEmits<{ more: []; retry: [] }>();
</script>

<template>
  <div v-if="state !== 'ready' || more || empty" class="panel-f" role="status">
    <span v-if="state === 'loading'">Reading the archive…</span>
    <template v-else-if="state === 'failed'">
      <span>Archive report unavailable.</span>
      <button class="btn btn-sm" type="button" @click="$emit('retry')">Try again</button>
    </template>
    <template v-else>
      <span v-if="empty">{{ emptyText }}</span>
      <button v-if="more" class="btn btn-sm" type="button" @click="$emit('more')">Load more</button>
    </template>
  </div>
</template>
