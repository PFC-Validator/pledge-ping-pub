<script setup lang="ts">
import { Icon } from '@/plugins/icons';

// The state of a panel that has nothing to show: why, in a line, and what can be done instead.
defineProps<{
  icon?: string;
  title: string;
}>();
</script>

<template>
  <div class="empty">
    <Icon v-if="icon" :icon="icon" class="dim" width="20" height="20" />
    <div class="empty-title">{{ title }}</div>
    <p><slot></slot></p>
    <slot name="action"></slot>
  </div>
</template>
