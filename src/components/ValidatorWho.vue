<script setup lang="ts">
import { computed } from 'vue';
import { avatarOf, discardAvatar } from '@/libs/avatars';
import { byConsensus, monogram } from '@/libs/validators';
import { useBlockchain, useStakingStore } from '@/stores';
import type { Validator } from '@/types';

// A validator as the explorer names it everywhere: its mark, its moniker leading to its page, and a line under
// the name. A block names a validator by the consensus address it signs with, so that is accepted as well.
const props = defineProps<{
  validator?: Validator;
  consensus?: string;
  // The line under the name. The validator's website, or its Keybase identity, when it is left out.
  sub?: string;
  // Where the name leads. The validator's page unless it is set to an empty string.
  to?: string;
  lg?: boolean;
}>();

const staking = useStakingStore();
const blockchain = useBlockchain();

const validator = computed(() => props.validator || byConsensus(staking.validators, props.consensus));
const logo = computed(() => avatarOf(validator.value?.description?.identity));
const name = computed(() => validator.value?.description?.moniker || validator.value?.operator_address || 'Unknown validator');
const line = computed(() => {
  if (props.sub !== undefined) return props.sub;
  const description = validator.value?.description;
  return description?.website?.replace(/^https?:\/\//, '').replace(/\/$/, '') || description?.identity || '';
});
const link = computed(() => {
  if (props.to !== undefined) return props.to;
  return validator.value ? `/${blockchain.chainName}/staking/${validator.value.operator_address}` : '';
});
</script>

<template>
  <span class="who">
    <img
      v-if="logo"
      class="mg mg--img"
      :class="{ 'mg--lg': lg }"
      :src="logo"
      alt=""
      @error="discardAvatar(validator?.description?.identity, $event)"
    />
    <span v-else class="mg" :class="{ 'mg--lg': lg }">{{ monogram(name) }}</span>
    <span class="who-text">
      <RouterLink v-if="link" class="who-name" :to="link">{{ name }}</RouterLink>
      <span v-else class="who-name">{{ name }}</span>
      <span v-if="line" class="who-sub">{{ line }}</span>
    </span>
  </span>
</template>
