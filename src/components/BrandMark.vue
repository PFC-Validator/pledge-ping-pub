<script setup lang="ts">
import { edition } from '@/libs/edition';
</script>

<template>
  <!-- Phoenix carries the Terra mark, as the network's registry keeps it. -->
  <img v-if="edition.mark" class="brandmark" :src="edition.mark" alt="" />
  <!-- The Pledgeway mark, as the network's own artwork draws it: the P, and the ember under its bowl. -->
  <svg v-else class="brandmark" viewBox="12 10 41 45" aria-hidden="true" focusable="false">
    <path
      d="M16 50V14h18c9 0 15 5 15 13s-6 13-15 13H25"
      fill="none"
      stroke="hsl(var(--sea))"
      stroke-width="7"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
    <path d="m35 37 16 16-12-4-9 6Z" fill="hsl(var(--ember))" />
  </svg>
</template>
