<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useBaseStore, useBlockchain } from '@/stores';
import { ago, clock, int } from '@/libs/format';
import { duration } from '@/libs/lanes';
import { recentBlockInterval } from '@/libs/consensus';
import ThresholdBar from '@/components/ThresholdBar.vue';

const props = defineProps<{ height: string; round: number; observed: boolean }>();
const base = useBaseStore();
const blockchain = useBlockchain();
const plan = ref<{ name: string; height: string } | null>(null);
const lastPlan = ref<{ name: string; height: string } | null>(null);
const status = ref<'reading' | 'ready' | 'unavailable'>('reading');
const now = ref(Date.now());
let monitor: ReturnType<typeof setInterval>;
let timer: ReturnType<typeof setTimeout>;
let run = 0;

async function readPlan() {
  const mine = ++run;
  const rpc = blockchain.rpc;
  if (!rpc) return;
  if (!document.hidden) {
    try {
      const result = await rpc.getUpgradePlan();
      if (mine !== run) return;
      const next = result?.plan;
      plan.value = next && Number(next.height) > 0 ? next : null;
      if (plan.value) lastPlan.value = plan.value;
      status.value = 'ready';
    } catch {
      if (mine !== run) return;
      status.value = 'unavailable';
    }
  }
  if (mine === run) timer = setTimeout(readPlan, 20_000);
}
watch(() => [blockchain.chainName, blockchain.rpc], () => {
  clearTimeout(timer);
  plan.value = null;
  lastPlan.value = null;
  status.value = 'reading';
  void readPlan();
}, { immediate: true });
onMounted(() => {
  monitor = setInterval(() => { now.value = Date.now(); }, 1000);
});
onUnmounted(() => {
  run++;
  clearTimeout(timer);
  clearInterval(monitor);
});

const header = computed(() => base.latest?.block?.header);
const committed = computed(() => Number(header.value?.height) || 0);
const elapsed = computed(() => header.value ? Math.max(0, now.value - Date.parse(header.value.time)) : 0);
const cadence = computed(() => recentBlockInterval(
  base.recents.slice(-13).flatMap((item) => item.block?.header ? [item.block.header] : []),
));
const waiting = computed(() => !!committed.value && elapsed.value >= Math.max(30_000, 5 * (cadence.value || 0)));
const observedPlan = computed(() => plan.value || (lastPlan.value && committed.value >= Number(lastPlan.value.height) ? lastPlan.value : null));
const upgradeHeight = computed(() => Number(observedPlan.value?.height) || 0);
const remaining = computed(() => Math.max(0, upgradeHeight.value - committed.value));
const reached = computed(() => upgradeHeight.value > 0 && (committed.value >= upgradeHeight.value || props.observed && Number(props.height) >= upgradeHeight.value));
const passedHeight = computed(() => upgradeHeight.value > 0 && committed.value >= upgradeHeight.value);
const eta = computed(() => {
  if (!header.value || !cadence.value || waiting.value || reached.value || !remaining.value) return null;
  return Date.parse(header.value.time) + remaining.value * cadence.value;
});
const heading = computed(() => {
  if (passedHeight.value) return 'Upgrade height committed';
  if (waiting.value && reached.value) return 'No new block at the upgrade height';
  if (waiting.value && upgradeHeight.value > 0 && committed.value + 1 === upgradeHeight.value) return 'Waiting for the upgrade block';
  if (reached.value) return 'Upgrade height reached';
  if (waiting.value) return 'Waiting for the next block';
  if (observedPlan.value) return 'Network upgrade scheduled';
  if (status.value === 'unavailable') return 'Upgrade plan unavailable';
  return status.value === 'ready' ? 'No upgrade scheduled' : 'Reading upgrade plan…';
});
</script>

<template>
  <section class="panel upgrade-status" :class="{ 'is-waiting': waiting || reached && !passedHeight }" aria-label="Upgrade and block progress">
    <div class="panel-h upgrade-heading">
      <h2>{{ heading }}</h2>
      <span v-if="observedPlan" class="meta mono">{{ observedPlan.name }} · #{{ int(observedPlan.height) }}</span>
    </div>
    <div v-if="committed || observedPlan || observed" class="panel-b upgrade-progress">
      <dl>
        <div>
          <dt>Last committed block</dt>
          <dd>{{ committed ? '#' + int(committed) : '—' }} <small v-if="header" :title="clock(header.time)">{{ waiting ? duration(elapsed) + ' ago' : ago(header.time) }}</small></dd>
        </div>
        <div v-if="observed">
          <dt>Observer height / round</dt>
          <dd>#{{ int(height) }} / {{ int(round) }}</dd>
        </div>
        <div v-if="cadence">
          <dt>Recent block interval</dt>
          <dd>{{ duration(cadence) }}</dd>
        </div>
        <div v-if="observedPlan && !reached && committed">
          <dt>Blocks to upgrade</dt>
          <dd>{{ int(remaining) }} <small v-if="eta" :title="clock(eta)">· estimated {{ ago(eta) }}</small></dd>
        </div>
      </dl>
      <div v-if="observedPlan && committed && remaining <= 100 && !reached" class="upgrade-track">
        <ThresholdBar :value="100 - remaining" :threshold="100" />
        <p class="note">Committed blocks in the final 100-block run-up to #{{ int(upgradeHeight) }}</p>
      </div>
      <p v-if="observedPlan && status === 'unavailable'" class="note">
        The upgrade plan could not be refreshed.
      </p>
    </div>
  </section>
</template>

<style scoped>
@media (min-width: 960px) {
  .upgrade-status {
    flex-direction: row;
    align-items: stretch;
  }
  .upgrade-status .upgrade-heading {
    flex: 1;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 4px;
    border-bottom: none;
    border-right: 1px solid var(--hairline);
  }
  .upgrade-status .upgrade-progress {
    flex: 2;
    padding: 10px 14px;
  }
  .upgrade-progress dl { justify-content: space-between; }
}
.upgrade-heading {
  flex-wrap: wrap;
}
.upgrade-heading .meta {
  white-space: normal;
  overflow-wrap: anywhere;
}
.is-waiting .upgrade-heading {
  background: hsl(var(--warn) / 0.08);
}
.is-waiting h2 {
  color: hsl(var(--warn-text));
}
.upgrade-progress {
  display: grid;
  gap: 10px;
}
.upgrade-progress dl {
  display: flex;
  flex-wrap: wrap;
  column-gap: 36px;
  row-gap: 8px;
}
.upgrade-progress dt {
  color: hsl(var(--text-2));
  font-size: var(--fs-12);
}
.upgrade-progress dd {
  font: 500 var(--fs-14) / 1.5 var(--mono);
}
.upgrade-progress small {
  color: hsl(var(--text-2));
}
.upgrade-track {
  --bar-color: var(--warn);
  display: grid;
  gap: 4px;
}
</style>
