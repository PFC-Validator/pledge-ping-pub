<script setup lang="ts">
import { computed, ref } from 'vue';
import { Icon } from '@/plugins/icons';
import { useBaseStore, useBlockchain, useEndpoint } from '@/stores';
import { useLanes } from '@/stores/useLanes';
import { laneLed, laneStatus } from '@/libs/lanes';
import { edition } from '@/libs/edition';
import { useLaneContext } from '@/composables/useLaneContext';
import { usePopover } from '@/composables/usePopover';
import type { Endpoint } from '@/types/chaindata';

const blockchain = useBlockchain();
const baseStore = useBaseStore();
const lanes = useLanes();
const { home, lane, inChain } = useLaneContext();
const endpoint = useEndpoint();

// How the endpoint in use is doing. The lane counts as heard from while its node gives the latest block and its API
// answers. A lane that has not answered is still being asked for as long as the endpoint store waits before calling
// it silent, so one just opened reads neither as answering nor as not.
const state = computed(() =>
  baseStore.connected && !endpoint.apiOut ? 'synced' : endpoint.silent ? 'silent' : 'asking',
);
const pending = computed(() => state.value === 'asking' || (state.value === 'silent' && !!lane.value?.staged));
const statusClass = computed(() => (state.value === 'silent' && !pending.value ? 'status--danger' : pending.value ? 'status--idle' : ''));
const ledClass = computed(() => (state.value === 'silent' && !pending.value ? 'led--danger' : pending.value ? 'led--idle' : ''));
const statusText = computed(() =>
  state.value === 'synced' ? 'Synced' : state.value === 'silent' ? (lane.value?.staged ? 'Launch pending' : 'Not answering') : 'Asking…',
);

const anchor = ref<HTMLElement | null>(null);
const { open, panel, place, close, toggle } = usePopover(anchor);

const host = (address?: string) => {
  if (!address) return '';
  try {
    return new URL(address).host;
  } catch (error) {
    return address;
  }
};

// The endpoint the explorer reads this lane from. Every store is loaded again from the new one, once the
// client for it exists.
async function changeEndpoint(item: Endpoint) {
  close();
  await endpoint.choose(item);
}
</script>

<template>
  <div class="rail">
    <div class="rail-in">
      <div class="rail-tabs" role="navigation" :aria-label="edition.lineage ? 'Lanes' : 'Chains'">
        <RouterLink
          v-for="item in lanes.tabs"
          :key="item.chainName"
          class="lanetab"
          :to="`/${item.chainName}`"
          :aria-current="!home && item.chainName === blockchain.chainName ? 'page' : undefined"
        >
          <span class="led" :class="laneLed(item)"></span>
          <span>{{ item.name }}</span>
          <span class="lt">· {{ item.note }}</span>
          <span v-if="item.live" class="h num">{{ laneStatus(item) }}</span>
          <span v-else class="lt">{{ laneStatus(item) }}</span>
        </RouterLink>
      </div>
      <div class="rail-end">
        <template v-if="inChain && blockchain.endpoint?.address">
          <!-- The endpoint in use, with how it is doing. It stays reachable while the lane is silent: choosing -->
          <!-- another endpoint by hand is the one thing left to try then. -->
          <button
            ref="anchor"
            type="button"
            class="endpoint"
            aria-label="API endpoint"
            aria-haspopup="dialog"
            :aria-expanded="open"
            @click="toggle"
          >
            <span class="status" :class="statusClass">
              <span class="led" :class="ledClass"></span>
              {{ statusText }}
            </span>
            <span class="mono">{{ host(blockchain.endpoint.address) }}</span>
            <Icon icon="mdi:chevron-down" class="text-base" />
          </button>
        </template>
        <span v-else-if="lane?.staged" class="status status--idle">
          <span class="led led--idle"></span>Launch pending
        </span>
        <span v-else class="rail-note">{{ lanes.liveCount }} of {{ lanes.lanes.length }} {{ edition.noun }}s live</span>
      </div>
    </div>

    <div v-if="open" ref="panel" class="pop" :style="place">
      <div class="pop-h">
        <div class="pop-title">API endpoint</div>
        <div class="pop-sub">
          The explorer reads this {{ edition.noun }} from one API. Keplr receives the {{ edition.noun }}'s RPC
          address separately.
        </div>
      </div>
      <div class="pop-list">
        <div
          v-for="(item, index) in blockchain.current?.endpoints?.rest || []"
          :key="index"
          class="pop-row"
          :aria-current="item.address === blockchain.endpoint?.address ? 'true' : undefined"
        >
          <!-- Only the endpoint in use is known to answer or not, so only it carries a light. -->
          <span v-if="item.address === blockchain.endpoint?.address" class="led" :class="ledClass"></span>
          <span class="grow">
            <span class="mono">{{ host(item.address) }}</span>
            <br />
            <span class="dim">{{ item.provider }}</span>
          </span>
          <span v-if="item.address === blockchain.endpoint?.address" class="chip" :class="{ 'chip--live': state === 'synced' }">In use</span>
          <button v-else type="button" class="btn btn-sm" @click="changeEndpoint(item)">Use</button>
        </div>
      </div>
    </div>
  </div>
</template>
