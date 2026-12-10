<script setup lang="ts">
import { useNotice } from '@/stores/useNotice';

const notice = useNotice();
</script>

<template>
  <div
    v-if="notice.text"
    class="notice"
    :class="`notice--${notice.kind}`"
    :role="notice.kind === 'warn' ? 'alert' : 'status'"
  >
    <span class="led" :class="{ 'led--warn': notice.kind === 'warn' }"></span>
    <span>{{ notice.text }}</span>
  </div>
</template>
