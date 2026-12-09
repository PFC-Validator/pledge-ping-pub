<script lang="ts" setup>
import { Icon } from '@iconify/vue';
import { useDashboard, LoadingStatus } from '@/stores';
import type { ChainConfig } from '@/types/chaindata';
import ChainSummary from '@/components/ChainSummary.vue';
import { computed, ref } from 'vue';

const dashboard = useDashboard();

const keywords = ref('');
const chains = computed(() => {
  if (keywords.value) {
    const lowercaseKeywords = keywords.value.toLowerCase();

    return Object.values(dashboard.chains).filter(
      (x: ChainConfig) =>
        x.chainName.toLowerCase().indexOf(lowercaseKeywords) > -1 ||
        x.prettyName.toLowerCase().indexOf(lowercaseKeywords) > -1
    );
  } else {
    return Object.values(dashboard.chains);
  }
});

</script>
<template>
  <div>
    <div
      class="flex md:!flex-row flex-col items-center justify-center mb-6 mt-14 gap-2"
    >
      <div class="w-16">
        <img src="/pledgeway.svg" alt="Pledgeway" class="w-16 h-16" />
      </div>
      <h1 class="text-primary text-3xl md:!text-6xl font-bold">
        {{ $t('pages.title') }}
      </h1>
    </div>
    <div class="text-center text-base">
      <p class="mb-1">
        {{ $t('pages.slogan') }}
      </p>
    </div>
    <div v-if="dashboard.status !== LoadingStatus.Loaded" class="flex justify-center">
      <progress class="progress progress-info w-80 h-1"></progress>
    </div>

    <div class="text-center text-base mt-8 text-primary">
      <h2 class="mb-2 text-2xl font-semibold">Three forks, one Phoenix lineage</h2>
      <p class="text-base-content/60">Compare live state without sharing signer controls between lanes.</p>
    </div>

    <div class="flex items-center rounded-lg bg-base-100 border border-gray-200 dark:border-gray-700 mt-8">
      <Icon icon="mdi:magnify" class="text-2xl text-gray-400 ml-3" />
      <input
        :placeholder="$t('pages.search_placeholder')"
        class="px-4 h-10 bg-transparent flex-1 outline-none text-base"
        v-model="keywords"
      />
      <div class="px-4 text-base hidden md:!block">{{ chains.length }}/{{ dashboard.length }}</div>
    </div>

    <div class="grid grid-cols-1 gap-4 mt-6 md:!grid-cols-3 lg:!grid-cols-4 2xl:!grid-cols-5">
      <ChainSummary v-for="(chain, index) in chains" :key="index" :name="chain.chainName" />
    </div>
  </div>
</template>
