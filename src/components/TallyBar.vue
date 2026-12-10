<script setup lang="ts">
import { computed } from 'vue';
import { sharesOf } from '@/libs/gov';

// The four options as shares of the votes cast, on one bar, with a line naming them.
const props = defineProps<{
  // A tally as the API carries it: counts by option.
  tally?: Record<string, string>;
}>();
const shares = computed(() => sharesOf(props.tally));
const pct = (value: number) => `${value.toFixed(1)}%`;
</script>

<template>
  <div>
    <span
      class="tally"
      role="img"
      :aria-label="`Yes ${pct(shares.yes)}, no ${pct(shares.no)}, abstain ${pct(shares.abstain)}, veto ${pct(shares.veto)}`"
    >
      <i class="y" :style="{ width: `${shares.yes}%` }"></i>
      <i class="n" :style="{ width: `${shares.no}%` }"></i>
      <i class="a" :style="{ width: `${shares.abstain}%` }"></i>
      <i class="v" :style="{ width: `${shares.veto}%` }"></i>
    </span>
    <div class="hint hint--t">
      Yes {{ pct(shares.yes) }} · No {{ pct(shares.no) }} · Abstain {{ pct(shares.abstain) }}<template v-if="shares.veto"> · Veto {{ pct(shares.veto) }}</template>
    </div>
  </div>
</template>
