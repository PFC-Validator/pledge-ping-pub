<script setup lang="ts">
import { computed, reactive, ref, shallowRef, watch } from 'vue';
import { useBlockchain, useTokens } from '@/stores';
import { loadLimits, type Side, type TransferLimits } from '@/libs/transferLimits';
import { figure, shortName } from '@/libs/tokens';

// How much of each token can still cross each IBC channel before the chain refuses a transfer. Shows nothing on a
// chain without the module that keeps such limits.
const props = defineProps<{ chain: string }>();
const blockchain = useBlockchain();
const tokens = useTokens();
const found = shallowRef<TransferLimits>();
const failed = ref(false);
const again = ref(0);
const names = reactive<Record<string, { symbol: string; decimals: number }>>({});

const endpoint = computed(() => (props.chain === blockchain.chainName ? blockchain.endpoint?.address || '' : ''));
watch([endpoint, again], async ([url], _, cleanup) => {
  found.value = undefined;
  failed.value = false;
  if (!url) return;
  const controller = new AbortController();
  cleanup(() => controller.abort());
  try {
    const answer = await loadLimits(url, controller.signal);
    if (controller.signal.aborted) return;
    found.value = answer;
    for (const denom of new Set([...(answer?.limits || []).map((limit) => limit.denom), ...(answer?.blocked || [])])) {
      tokens.describe(denom).then((token) => {
        if (token.decimals || token.exact) names[denom] = token;
      }).catch(() => undefined);
    }
  } catch {
    if (!controller.signal.aborted) failed.value = true;
  }
}, { immediate: true });

const symbol = (denom: string) => names[denom]?.symbol || shortName(denom);
// An amount in the token's own units where the chain says them, and otherwise as the share that is left.
const left = (denom: string, side: Side) => {
  const known = names[denom];
  return known ? `${figure(Number(side.left) / 10 ** known.decimals)} ${known.symbol}` : `${side.percent}%`;
};
const kind = (side: Side) => (side.percent <= 0 ? 'full' : side.percent < 20 ? 'low' : '');
</script>

<template>
  <div v-if="found || failed" class="cols">
    <section class="panel limits" aria-label="Transfer limits">
      <div class="panel-h">
        <h2>Transfer limits</h2>
        <button type="button" class="btn btn-sm" @click="again++">Refresh</button>
      </div>
      <p v-if="failed" class="line" role="alert">The transfer limits could not be read.</p>
      <template v-else-if="found">
        <p v-if="!found.limits.length && !found.blocked.length" class="line">
          No limits are set. The chain does not cap IBC transfers.
        </p>
        <p v-else class="line">A transfer larger than what is left here is refused until the limit resets. Your tokens stay with you.</p>
        <ul v-if="found.limits.length">
          <li v-for="limit in found.limits" :key="limit.denom + limit.channel">
            <div class="crossing">
              <strong>{{ symbol(limit.denom) }}</strong>
              <span class="dim">{{ limit.channel }} · resets every {{ limit.hours }} hours</span>
            </div>
            <div v-for="[name, side] in ([['Can leave', limit.send], ['Can arrive', limit.receive]] as const)" :key="name" class="side">
              <span>{{ name }}</span>
              <template v-if="side">
                <strong :class="kind(side)">{{ !side.cap ? 'Not allowed' : side.left ? left(limit.denom, side) : 'None until it resets' }}</strong>
                <div class="gauge" :class="kind(side)" aria-hidden="true"><i :style="{ width: `${side.percent}%` }"></i></div>
              </template>
              <strong v-else>No cap in this window</strong>
            </div>
          </li>
        </ul>
        <p v-if="found.blocked.length" class="line stop">
          <strong>Blocked from every channel:</strong> {{ found.blocked.map(symbol).join(', ') }}
        </p>
      </template>
    </section>
  </div>
</template>

<style scoped>
.limits { font-size:var(--fs-14); container-type:inline-size }
.line { padding:12px 14px; color:hsl(var(--text-2)); font-size:var(--fs-13) }
li { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px 24px; padding:12px 14px; border-top:1px solid var(--hairline) }
.crossing { display:flex; flex-direction:column }
.dim,.side > span { font-size:var(--fs-12) }
.side > span { color:hsl(var(--text-2)) }
.side { display:grid; gap:3px; min-width:0 }
.side strong { font:500 var(--fs-14) var(--mono); overflow-wrap:anywhere }
.gauge { height:5px; background:hsl(var(--line)) }
.gauge i { display:block; height:100%; background:hsl(var(--live)) }
.gauge.low i { background:hsl(var(--warn)) }
strong.low,strong.full,.stop strong { color:hsl(var(--warn-text)) }
.stop { border-top:1px solid var(--hairline); overflow-wrap:anywhere }
@container (max-width:620px) {
  li { grid-template-columns:repeat(2,minmax(0,1fr)) }
  .crossing { grid-column:1/-1 }
}
</style>
