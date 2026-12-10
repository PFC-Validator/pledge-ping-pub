<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useBlockchain } from '@/stores';
import { useLanes } from '@/stores/useLanes';
import { useLaneContext } from '@/composables/useLaneContext';
import type { NavLink } from '@/layouts/types';

const props = defineProps<{ chain: string }>();
const route = useRoute();
const blockchain = useBlockchain();
const lanes = useLanes();
const { lane } = useLaneContext();

// On a staged lane only the overview has anything to show. The other modules stay listed, as text.
const closed = computed(
  () => !!lane.value?.staged && lanes.readings[blockchain.chainName]?.failed !== false,
);

// The overview is current only on its own page. Every other module stays current on its detail pages, which
// sit under the module's path.
function selected(nav: NavLink) {
  return route.path === nav.to?.path || (route.path.startsWith(nav.to?.path) && nav.key !== 'dashboard');
}
</script>

<template>
  <nav class="modtabs" :aria-label="`${props.chain} modules`">
    <div class="modtabs-in">
      <template v-for="nav in blockchain.modules" :key="nav.title">
        <span
          v-if="closed && nav.key !== 'dashboard'"
          class="modtab"
          aria-disabled="true"
          :title="'Public launch pending'"
          >{{ $t(nav.title) }}</span
        >
        <RouterLink v-else class="modtab" :to="nav.to" :aria-current="selected(nav) ? 'page' : undefined">
          {{ $t(nav.title) }}
        </RouterLink>
      </template>
    </div>
  </nav>
</template>
