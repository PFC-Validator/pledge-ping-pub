<script setup lang="ts">
import { reactive, watch } from 'vue';
import { useBlockchain, useFormatter } from '@/stores';
import { actionOf, fieldsOf } from '@/libs/tx';
import { liquidName } from '@/libs/liquidMessages';
import { contractLabel, couldBeContract } from '@/libs/contracts';

// The messages a transaction or a proposal carries: what each one is, and the fields that say what it does. A
// call on a contract also says what it asks the contract to do, and what the contract calls itself.
const props = defineProps<{
  messages: Record<string, unknown>[];
}>();
const format = useFormatter();
const blockchain = useBlockchain();
const coins = (amount: { denom: string; amount: string }[]) => format.formatTokens(amount, true, '0,0.[00]');
const nameOf = (message: Record<string, unknown>) =>
  liquidName(message['@type']) || String(message['@type'] || '').split('.').pop()?.replace(/^Msg/, '') || 'Message';

// What each contract met here calls itself, by its address, as the chain says. Empty until it has said.
const names = reactive<Record<string, string>>({});
watch(
  () => [
    blockchain.endpoint?.address || '',
    // Each field called "contract", with the type of the message it is in.
    ...props.messages.flatMap((message) => [String(message['@type'] || ''), message.contract]),
  ] as unknown[],
  (met) => {
    const api = String(met[0] || '');
    const prefix = blockchain.current?.bech32Prefix || '';
    for (let i = 1; i < met.length; i += 2) {
      const type = String(met[i]);
      const address = met[i + 1];
      if (typeof address !== 'string' || !address.startsWith(prefix) || address in names) continue;
      // A call on a contract names one, whatever the length of its address. Anywhere else a field called
      // "contract" can hold another kind of address, which the chain would refuse: that one is left unasked.
      if (!/Contract$/.test(type) && !couldBeContract(address)) continue;
      names[address] = '';
      contractLabel(api, address).then((label) => {
        if (label) names[address] = label;
      });
    }
  },
  { immediate: true },
);
</script>

<template>
  <ul class="list">
    <li v-for="(message, i) in messages" :key="i" class="li">
      <span class="li-main">
        <span class="li-title">
          <span class="chip">{{ nameOf(message) }}</span>
          <!-- What the call asks the contract to do. -->
          <span v-if="actionOf(message)" class="chip chip--live">{{ actionOf(message) }}</span>
        </span>
        <span v-for="line in fieldsOf(message, coins)" :key="line.label" class="li-sub li-sub--wrap">
          <span class="dim">{{ line.label }}:</span>
          <RouterLink v-if="['sender', 'signer', 'recipient', 'contract', 'admin'].includes(line.label) && /^[a-z0-9]+1[a-z0-9]{38,}$/.test(line.value)"
            class="id" :to="`/${blockchain.chainName}/account/${line.value}`">{{ line.value }}</RouterLink>
          <RouterLink v-else-if="line.label === 'code_id' && /^\d+$/.test(line.value)" class="id"
            :to="`/${blockchain.chainName}/cosmwasm/${line.value}`">#{{ line.value }}</RouterLink>
          <span v-else class="mono">{{ line.value }}</span>
          <!-- What the contract calls itself, where the chain said. -->
          <span v-if="line.label === 'contract' && names[line.value]" class="dim"> · {{ names[line.value] }}</span>
        </span>
      </span>
    </li>
  </ul>
</template>
