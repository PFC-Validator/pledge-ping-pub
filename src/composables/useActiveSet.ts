import { computed } from 'vue';
import { useStakingStore } from '@/stores/useStakingStore';
import type { Validator } from '@/types';

// The active set as the explorer ranks it: the bonded validators by voting power, largest first.
export function useActiveSet() {
  const staking = useStakingStore();
  const active = computed(() =>
    staking.validators
      .filter((v) => v.status === 'BOND_STATUS_BONDED')
      .slice()
      .sort((a, b) => Number(b.tokens) - Number(a.tokens)),
  );
  const power = computed(() => active.value.reduce((sum, v) => sum + Number(v.tokens || 0), 0));
  const share = (v: Validator) => (power.value ? Number(v.tokens || 0) / power.value : 0);
  // Zero for a validator outside the set. It is matched by address: a page may hold its own copy of the validator.
  const rank = (v: Validator) => active.value.findIndex((x) => x.operator_address === v.operator_address) + 1;
  return { active, power, share, rank };
}
