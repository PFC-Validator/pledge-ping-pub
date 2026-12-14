<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { initialsOf, tintOf, type Token } from '@/libs/tokens';
import terraLogos from '@/data/terra-logos.json';
import { useBlockchain } from '@/stores';

// A token's badge: its logo where one is public, and otherwise its initials, on the colour its symbol gives it.
const props = defineProps<{ token: Pick<Token, 'ref' | 'symbol' | 'name' | 'logo'>; small?: boolean }>();
// Match the complete IBC denom, factory denom or CW20 contract, never the ticker.
const registry: Record<string, string> = terraLogos;
const blockchain = useBlockchain();
const logo = computed(() => {
  const path = blockchain.current?.chainId === 'phoenix-1' && Object.hasOwn(registry, props.token.ref)
    ? registry[props.token.ref]
    : undefined;
  return path ? 'https://raw.githubusercontent.com/cosmos/chain-registry/master/' + path : props.token.logo;
});
// A logo that fails to load gives way to the initials underneath it.
const broken = ref(false);
watch(
  logo,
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
    <img v-if="logo && !broken" :src="logo" alt="" loading="lazy" decoding="async" @error="broken = true" />
  </span>
</template>
