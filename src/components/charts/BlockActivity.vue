<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useBlockchain } from '@/stores';
import { useActiveSet } from '@/composables/useActiveSet';
import { useBlockHistory } from '@/composables/useBlockHistory';
import { consensusHex } from '@/libs/validators';
import { clock, int } from '@/libs/format';

const props = defineProps<{ chain: string; height: string; rehearsal: boolean }>();
const blockchain = useBlockchain();
const { active } = useActiveSet();
const { blocks, mean, unavailable } = useBlockHistory(() => blockchain.node, () => props.height);
const measure = ref<'txs' | 'bytes' | 'proposers'>(props.rehearsal ? 'proposers' : 'txs');
const validators = computed(() => new Map(active.value.map(v =>
  [consensusHex(v), v.description?.moniker || v.operator_address] as const)));
const nameOf = (address: string) => validators.value.get(address) || address.slice(0, 10) || 'Unknown';
const rows = computed(() => {
  const counts = new Map<string, number>();
  if (validators.value.size <= 10) validators.value.forEach((_, key) => counts.set(key, 0));
  for (const block of blocks.value) counts.set(block.proposer, (counts.get(block.proposer) || 0) + 1);
  return [...counts].map(([address, count]) => ({ name: nameOf(address), address, count }));
});
const pinned = ref('');
const hovered = ref('');
const selected = computed(() => blocks.value.find((block) => block.height === (pinned.value || hovered.value))
  || blocks.value[blocks.value.length - 1]);
const proposer = computed(() => selected.value && nameOf(selected.value.proposer));
const totalTx = computed(() => blocks.value.reduce((sum, block) => sum + block.txs, 0));
const peak = computed(() => Math.max(1, ...blocks.value.map((block) => block[measure.value === 'bytes' ? 'bytes' : 'txs'])));
const longest = computed(() => Math.max(1, ...blocks.value.map((block) => block.seconds || 0)));
const seconds = (value: number | null) => value === null ? '—' : value.toFixed(2) + ' s';

function follow() {
  pinned.value = '';
  hovered.value = '';
}
watch(blocks, (list) => {
  if (!list.some((item) => item.height === pinned.value)) pinned.value = '';
});
watch(() => props.chain, follow);
</script>

<template>
  <section class="panel pulse">
    <div class="panel-h">
      <h2>Block activity <span class="dim" v-if="blocks.length">· {{ blocks.length }} blocks</span></h2>
      <div class="seg" role="group" aria-label="Block activity metric">
        <button v-if="rehearsal" type="button" :aria-pressed="measure === 'proposers'" @click="measure = 'proposers'">Proposers</button>
        <button type="button" :aria-pressed="measure === 'txs'" @click="measure = 'txs'">Transactions</button>
        <button type="button" :aria-pressed="measure === 'bytes'" @click="measure = 'bytes'">Block size</button>
      </div>
    </div>
    <template v-if="selected">
      <div class="pulse-chart" :class="{ rotation: measure === 'proposers' }">
        <div v-if="measure === 'proposers'" class="row-names">
          <div v-for="row in rows" :key="row.address" :class="{ chosen: row.address === selected.proposer }">
            <span :title="row.name">{{ row.name }}</span><b class="num">{{ row.count }}</b>
          </div>
        </div>
        <div v-else class="measure">
          <span>{{ measure === 'txs' ? 'Transactions' : 'Peak size' }}</span>
          <strong>{{ measure === 'txs' ? int(totalTx) : int(peak) + ' B' }}</strong>
        </div>
        <div v-if="measure !== 'proposers'" class="measure second">
          <span>Mean interval</span>
          <strong>{{ seconds(mean) }}</strong>
        </div>
        <div class="columns" @mouseleave="hovered = ''">
          <button v-for="block in blocks" :key="block.height" type="button" class="pulse-column"
            :class="{ current: selected.height === block.height }" :aria-pressed="pinned === block.height"
            :aria-label="`Block ${block.height}, ${nameOf(block.proposer)}, ${block.txs} transactions, ${int(block.bytes)} bytes, interval ${seconds(block.seconds)}`"
            @mouseenter="hovered = block.height" @focus="hovered = block.height" @blur="hovered = ''"
            @click="pinned === block.height ? follow() : pinned = block.height">
            <template v-if="measure === 'proposers'">
              <span v-for="row in rows" :key="row.address" class="cell"><i v-if="block.proposer === row.address"></i></span>
            </template>
            <template v-else>
            <span><i :style="{ height: block[measure] / peak * 100 + '%' }"></i></span>
            <span><i v-if="block.seconds !== null" :style="{ height: block.seconds / longest * 100 + '%' }"></i></span>
            </template>
          </button>
        </div>
        <div class="axis num"><span>#{{ int(blocks[0].height) }}</span>
          <span v-if="measure === 'proposers' && mean">{{ seconds(mean) }} mean</span>
          <span>#{{ int(blocks[blocks.length - 1].height) }}</span></div>
      </div>
      <div class="panel-f">
        <RouterLink class="num" :to="`/${chain}/block/${selected.height}`">#{{ int(selected.height) }}</RouterLink>
        <span>{{ clock(selected.time).slice(11) }}</span>
        <span v-if="proposer">{{ proposer }}</span>
        <span>{{ int(selected.txs) }} tx · {{ int(selected.bytes) }} B · {{ seconds(selected.seconds) }}</span>
        <button type="button" class="pulse-latest" v-if="pinned" @click="follow">Follow latest</button>
      </div>
    </template>
    <p v-else class="panel-b muted">{{ unavailable ? 'Block history unavailable from this node.' : 'Reading recent blocks…' }}</p>
  </section>
</template>

<style scoped>
.panel-h { flex-wrap: wrap; }
.pulse-chart {
  display: grid;
  grid-template-columns: 7.5rem minmax(0, 1fr);
  grid-template-rows: 54px 54px auto;
  gap: 10px 12px;
  margin: auto 0;
  padding: 16px 16px 10px;
}
.measure { align-self: center; color: hsl(var(--text-2)); font-size: var(--fs-12); }
.measure strong { display: block; font: 600 var(--fs-20) / 1.5 var(--mono); color: hsl(var(--text)); }
.second { grid-row: 2; }
.columns { grid-area: 1 / 2 / 3; display: flex; }
.pulse-column {
  flex: 1;
  min-width: 0;
  display: grid;
  grid-template-rows: 1fr 1fr;
  gap: 10px;
}
.pulse-column span {
  display: flex;
  align-items: end;
  border-bottom: 1px solid hsl(var(--line-strong));
  padding-inline: 10%;
}
.pulse-column i { width: 100%; background: hsl(var(--info) / .7); }
.pulse-column span + span i { background: hsl(var(--live) / .67); }
.pulse-column.current { background: hsl(var(--text) / .08); }
.current i { background: hsl(var(--info)); }
.current span + span i { background: hsl(var(--live)); }
.axis { display: flex; justify-content: space-between; grid-column: 2; color: hsl(var(--text-3)); font-size: var(--fs-11); }
.pulse .panel-f { justify-content: flex-start; gap: 5px 16px; overflow-wrap: anywhere; }
.pulse-latest { color: hsl(var(--link)); text-decoration: underline; }
.rotation { grid-template-columns: 10rem minmax(0, 1fr); grid-template-rows: auto auto; padding-top: 10px; }
.rotation .columns { grid-row: 1; }
.rotation .pulse-column { display: flex; flex-direction: column; gap: 0; }
.row-names > div, .rotation .cell { height: 21px; display: flex; align-items: center; }
.row-names > div { justify-content: space-between; gap: 5px; font-size: var(--fs-12); color: hsl(var(--text-2)); }
.row-names span { text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
.row-names .chosen { color: hsl(var(--text)); font-weight: 600; }
.rotation .cell { width: 100%; padding: 0; justify-content: center; border-bottom: 1px solid hsl(var(--line) / .6); }
.rotation .cell i { width: min(70%, 11px); aspect-ratio: 1; border-radius: 50%; background: hsl(var(--info)); }
.rotation .current .cell i { background: hsl(var(--live)); outline: 1px solid hsl(var(--live)); outline-offset: 2px; }
@media (max-width: 560px) {
  .pulse-chart { grid-template-columns: 5.5rem minmax(0,1fr); padding: 12px; column-gap: 6px; }
  .rotation { grid-template-columns: 7rem minmax(0, 1fr); }
  .rotation .current .cell i { outline-offset: 0; }
  .measure strong { font-size: var(--fs-14); }
  .axis { grid-column: 1 / -1; }
}
</style>
