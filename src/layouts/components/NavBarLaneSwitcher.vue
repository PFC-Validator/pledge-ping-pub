<script setup lang="ts">
import { ref } from 'vue';
import { Icon } from '@/plugins/icons';
import { useBlockchain } from '@/stores';
import { useLanes } from '@/stores/useLanes';
import { laneLed, laneStatus } from '@/libs/lanes';
import { useLaneContext } from '@/composables/useLaneContext';
import { usePopover } from '@/composables/usePopover';
import { edition } from '@/libs/edition';

const blockchain = useBlockchain();
const lanes = useLanes();
const { home, lane } = useLaneContext();

const anchor = ref<HTMLElement | null>(null);
const { open, panel, place, close, toggle } = usePopover(anchor);

// The swatch is the lane's own colour, v1 sea, v2 indigo, v3 umber.
const swatch = (tint: string) => ({ '--sw': `hsl(var(--lane-${tint}))` });
</script>

<template>
  <!-- An edition of one chain has nothing to switch between: the plate names it and is not a control. -->
  <span v-if="!edition.lineage" class="laneplate laneplate--all laneplate--still" :title="blockchain.current?.chainId">
    {{ blockchain.current?.prettyName || blockchain.chainName }}<span>· {{ blockchain.current?.chainId }}</span>
  </span>

  <button
    v-else
    ref="anchor"
    type="button"
    class="laneplate"
    :class="{ 'laneplate--all': !lane }"
    aria-haspopup="dialog"
    :aria-expanded="open"
    title="Switch testnet"
    @click="toggle"
  >
    <template v-if="lane">Pledge {{ lane.version }}<span>· {{ lane.tag }}</span></template>
    <template v-else-if="home">Testnets</template>
    <template v-else>{{ blockchain.current?.prettyName || blockchain.chainName || 'Testnets' }}</template>
    <Icon icon="mdi:chevron-down" class="text-base" />
  </button>

  <div v-if="open" ref="panel" class="pop" :style="place">
    <div class="pop-h">
      <div class="pop-title">Terra Phoenix testnets</div>
      <div class="pop-sub">Each Pledge testnet has its own nodes. All three share a chain ID.</div>
    </div>
    <div class="pop-list">
      <RouterLink
        v-for="item in lanes.lanes"
        :key="item.chainName"
        class="pop-row lanemenu-row"
        :to="`/${item.chainName}`"
        :aria-current="!home && item.chainName === blockchain.chainName ? 'true' : undefined"
        :style="swatch(item.tint)"
        @click="close"
      >
        <span class="sw-lane"></span>
        <span class="grow">
          <span class="lanemenu-name">Pledge {{ item.version }} · {{ item.tag }}</span>
          <span class="lanemenu-sub">
            <span class="led" :class="laneLed(item)"></span>{{ laneStatus(item) }}
          </span>
        </span>
      </RouterLink>
    </div>
    <div class="pop-list pop-list--div">
      <RouterLink class="pop-row" to="/" :aria-current="lane ? undefined : 'true'" @click="close">
        <Icon icon="mdi:sitemap-outline" class="text-base dim" />
        <span>All testnets</span>
      </RouterLink>
    </div>
  </div>
</template>
