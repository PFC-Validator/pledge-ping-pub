import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useBlockchain } from '@/stores';
import { laneOf } from '@/libs/lanes';

// Where the shell is. The lineage page shows every lane; a chain's own pages are that lane's, and carry its tint.
// The chain store keeps the last chain that was opened, so the page, not the store, says which it is.
export function useLaneContext() {
  const route = useRoute();
  const blockchain = useBlockchain();
  const home = computed(() => route.path === '/');
  const lane = computed(() => (home.value ? undefined : laneOf(blockchain.chainName)));
  const inChain = computed(() => !home.value && !!blockchain.current);
  const tint = computed(() => lane.value?.tint || '');
  return { home, lane, inChain, tint };
}
