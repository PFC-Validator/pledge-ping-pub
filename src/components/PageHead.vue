<script setup lang="ts">
import { computed, useSlots } from 'vue';
import { useBaseStore, useBlockchain, useEndpoint } from '@/stores';
import { chainTitle } from '@/libs/lanes';

// The head of a module page. Its title names the lane and the page, with a light for whether the lane's API is
// answering; under the title a line to read; at the right, what can be done from the page.
defineProps<{
  // The page's own name, after the lane's: "Staking", "Blocks".
  page?: string;
  sub?: string;
}>();
const slots = useSlots();
const blockchain = useBlockchain();
const base = useBaseStore();
const endpoint = useEndpoint();

const title = computed(() => {
  const chain = blockchain.current;
  return chain ? chainTitle(chain) : blockchain.chainName;
});
// The lane answers, is still being asked, or has stayed silent.
const led = computed(() => {
  if (base.connected) return '';
  return endpoint.silent ? 'led--danger' : 'led--idle';
});
</script>

<template>
  <div class="pagehead">
    <div class="pagehead-main">
      <h1>
        <slot>
          <span class="status">
            <span class="led" :class="led"></span>
            {{ title }}<template v-if="page"> · {{ page }}</template>
          </span>
        </slot>
      </h1>
      <p v-if="sub || slots.sub" class="sub"><slot name="sub">{{ sub }}</slot></p>
    </div>
    <div v-if="slots.actions" class="actions"><slot name="actions" /></div>
  </div>
</template>
