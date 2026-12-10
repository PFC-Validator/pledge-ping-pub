<script setup lang="ts">
import { useFormatter } from '@/stores';
import { fieldsOf } from '@/libs/tx';

// The messages a transaction or a proposal carries: what each one is, and the fields that say what it does.
defineProps<{
  messages: Record<string, unknown>[];
}>();
const format = useFormatter();
const coins = (amount: { denom: string; amount: string }[]) => format.formatTokens(amount, true, '0,0.[00]');
const nameOf = (message: Record<string, unknown>) =>
  String(message['@type'] || '').split('.').pop()?.replace(/^Msg/, '') || 'Message';
</script>

<template>
  <ul class="list">
    <li v-for="(message, i) in messages" :key="i" class="li">
      <span class="li-main">
        <span class="li-title"><span class="chip">{{ nameOf(message) }}</span></span>
        <span v-for="line in fieldsOf(message, coins)" :key="line.label" class="li-sub li-sub--wrap">
          <span class="dim">{{ line.label }}:</span> <span class="mono">{{ line.value }}</span>
        </span>
      </span>
    </li>
  </ul>
</template>
