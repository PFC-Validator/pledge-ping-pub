<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { initialsOf, tintOf, type Token } from '@/libs/tokens';

// A token's badge: its logo where one is public, and otherwise its initials, on the colour its symbol gives it.
const props = defineProps<{ token: Token; small?: boolean }>();
// A logo that fails to load gives way to the initials underneath it.
const broken = ref(false);
watch(
  () => props.token.logo,
  () => {
    broken.value = false;
  },
);
const initials = computed(() => initialsOf(props.token.symbol));
</script>

<template>
  <span
    class="face"
    :class="{ 'face--sm': small }"
    :style="{ '--tint': tintOf(token.symbol) }"
    :title="token.name && token.name !== token.symbol ? token.name : undefined"
    aria-hidden="true"
  >
    <span class="face-text" :class="{ 'face-text--four': initials.length === 4 }">{{ initials }}</span>
    <img v-if="token.logo && !broken" :src="token.logo" alt="" loading="lazy" decoding="async" @error="broken = true" />
  </span>
</template>
