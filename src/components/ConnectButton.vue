<script setup lang="ts">
import { Icon } from '@/plugins/icons';
import { useKeplr } from '@/stores/useKeplr';
import { useNotice } from '@/stores/useNotice';

// Offers the lane to Keplr and reads its address. It sits on the pages that have something to show once a wallet is
// connected.
defineProps<{
  primary?: boolean;
}>();
const keplr = useKeplr();
const notice = useNotice();

async function connect() {
  const outcome = await keplr.connect();
  if (!outcome.ok && outcome.message) notice.show(outcome.message, 'warn');
}
</script>

<template>
  <button type="button" class="btn" :class="{ 'btn-primary': primary }" :disabled="keplr.busy" @click="connect">
    <Icon icon="mdi:wallet-outline" class="text-base" />
    {{ keplr.busy ? 'Waiting for Keplr' : 'Connect Keplr' }}
  </button>
</template>
