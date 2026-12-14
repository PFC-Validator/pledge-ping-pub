<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { observedPower, voteMark, type VoteMark, type VoteSet } from '@/libs/consensus';
import { int, pct } from '@/libs/format';
import { consensusHex } from '@/libs/validators';
import type { ConsensusValidator } from '@/libs/consensus';
import type { Validator } from '@/types';
import Empty from '@/components/Empty.vue';

const props = defineProps<{
  height: string;
  rounds: VoteSet[];
  selected?: number;
  target: string;
  leading?: string;
  interactive: boolean;
  stale: boolean;
  validators: ConsensusValidator[];
  staking: Validator[];
  chain: string;
}>();
const emit = defineEmits<{ select: [round: number]; 'clear-target': [] }>();

const shown = 8;
const page = ref(0);
const keyword = ref('');
const missingCommit = ref(false);
const newest = computed(() => [...props.rounds].sort((a, b) => b.round - a.round));
const columns = computed(() => newest.value.slice(page.value * shown, (page.value + 1) * shown).map((set) => ({
  set,
  prevotePower: observedPower(set.prevotes_bit_array),
  precommitPower: observedPower(set.precommits_bit_array),
  splitPrevote: split(set.prevotes),
  splitPrecommit: split(set.precommits),
})));
const totalPower = computed(() => props.validators.reduce((total, validator) => total + Number(validator.voting_power), 0));
const directory = computed(() => new Map(props.staking.map((validator) => [consensusHex(validator), validator])));

function split(votes?: string[]) {
  return new Set((votes || []).map((vote) => voteMark(vote).block).filter(Boolean)).size > 1;
}

// Match a short vote fingerprint only when the directory identifies one validator.
const fingerprints = computed(() => {
  const names = new Map<string, Validator | undefined>();
  for (const [address, validator] of directory.value) {
    const key = address.slice(0, 12);
    names.set(key, names.has(key) ? undefined : validator);
  }
  return names;
});

const signers = computed(() => {
  const result = new Map<number, string>();
  for (const round of newest.value) {
    for (const votes of [round.prevotes, round.precommits]) {
      votes?.forEach((vote, index) => {
        if (props.validators[index]?.address || result.has(index)) return;
        const key = /^\s*Vote\{\d+:([a-f0-9]{12})\s/i.exec(vote || '')?.[1];
        if (key) result.set(index, key.toUpperCase());
      });
    }
  }
  return result;
});

const rows = computed(() => {
  const positions = newest.value.reduce(
    (size, set) => Math.max(size, set.prevotes?.length || 0, set.precommits?.length || 0),
    props.validators.length,
  );
  const filter = keyword.value.trim().toLowerCase();
  const current = newest.value[0];
  const inspected = newest.value.find((set) => set.round === props.selected);
  return Array.from({ length: positions }, (_, index) => {
    const exact = props.validators[index]?.address?.toUpperCase();
    const address = exact || signers.value.get(index) || '';
    const validator = exact ? directory.value.get(exact) : address ? fingerprints.value.get(address) : undefined;
    const name = validator?.description?.moniker || (address ? address.slice(0, 12) : 'Validator #' + (index + 1));
    const power = totalPower.value && props.validators[index] ? Number(props.validators[index].voting_power) / totalPower.value * 100 : null;
    const last = voteMark(current?.precommits?.[index]).type;
    return { index, address, validator, name, power, withoutCommit: last === 'nil' || last === 'unseen' };
  }).filter(({ index, name, address, withoutCommit }) => {
    if (props.target) {
      const mark = voteMark(inspected?.precommits?.[index]);
      if ((mark.block || mark.type) !== props.target) return false;
    }
    if (missingCommit.value && !withoutCommit) return false;
    return !filter || name.toLowerCase().includes(filter) || address.toLowerCase().includes(filter);
  });
});

const labels: Record<VoteMark['type'], string> = {
  block: 'Block',
  nil: 'Nil vote',
  unseen: 'Not seen',
  unavailable: 'Unavailable',
  received: 'Unknown',
};
const symbols: Record<VoteMark['type'], string> = { block: 'B', nil: 'N', unseen: '–', unavailable: '?', received: 'V' };

function describe(mark: VoteMark) {
  return mark.block ? 'Block ' + mark.block : labels[mark.type];
}

watch(() => props.height, () => { page.value = 0; });
</script>

<template>
  <section class="panel">
    <div class="panel-h matrix-heading">
      <h2>Validator votes by round</h2>
      <span class="meta">Height #{{ int(height) }} · {{ int(rounds.length) }} {{ rounds.length === 1 ? 'round' : 'rounds' }} observed<span v-if="stale"> · Snapshot</span></span>
    </div>
    <div class="panel-b matrix-tools">
      <button v-if="target" type="button" class="btn" @click="emit('clear-target')">Clear precommit filter · {{ target }}</button>
      <input v-model="keyword" class="input input-sm" type="search" aria-label="Filter consensus validators" placeholder="Filter validators" />
      <label><input v-model="missingCommit" type="checkbox" class="checkbox checkbox-xs" /> Nil or unseen precommit in newest round</label>
      <div v-if="rounds.length > shown" class="matrix-pages">
        <button type="button" class="btn" :disabled="page === 0" @click="page--">Newer rounds</button>
        <button type="button" class="btn" :disabled="(page + 1) * shown >= rounds.length" @click="page++">Older rounds</button>
      </div>
    </div>
    <div class="matrix-legend">
      <template v-if="columns.length >= 4">
        <span v-for="(label, type) in labels" :key="type">
          <b class="vote-chip" :data-vote="type">{{ symbols[type] }}</b> {{ label }}
        </span>
      </template>
      <span>Split votes show block fingerprints. Select a precommit group above to filter. “Not seen” means this node hadn’t observed the vote.</span>
    </div>
    <div v-if="rows.length && columns.length" class="tscroll matrix-scroll" tabindex="0" role="region" aria-label="Scrollable validator round matrix">
      <table class="tbl round-table" :style="{ '--round-width': columns.length * 9 + 'rem' }">
        <thead>
          <tr>
            <th scope="col">Validator</th>
            <th v-for="column in columns" :key="column.set.round" scope="col" class="round-column" :class="{ 'is-selected': selected === column.set.round }">
              <button
                v-if="interactive && rounds.length > 1"
                class="round-button"
                type="button"
                :aria-pressed="selected === column.set.round"
                @click="emit('select', column.set.round)"
              >Round {{ int(column.set.round) }}</button>
              <span v-else>Round {{ int(column.set.round) }}</span>
              <span class="round-key"><span>Prevote</span><span>Precommit</span></span>
              <span class="round-power" aria-label="Observed share of voting power">
                <span>{{ column.prevotePower === null ? '—' : pct(column.prevotePower, 0) }}</span>
                <span>{{ column.precommitPower === null ? '—' : pct(column.precommitPower, 0) }}</span>
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.index">
            <th scope="row">
              <span class="round-validator">
                <RouterLink v-if="row.validator" :to="'/' + chain + '/staking/' + row.validator.operator_address" :title="row.name">{{ row.name }}</RouterLink>
                <span v-else :title="row.address || row.name">{{ row.name }}</span>
                <small v-if="row.power !== null">{{ row.power > 0 && row.power < 0.005 ? '<0.01%' : pct(row.power) }}</small>
              </span>
            </th>
            <td v-for="column in columns" :key="column.set.round" :class="{ 'is-selected': selected === column.set.round }">
              <div class="vote-pair">
                <span
                  v-for="{ vote, phase, split } in [
                    { vote: voteMark(column.set.prevotes?.[row.index]), phase: 'Prevote', split: column.splitPrevote },
                    { vote: voteMark(column.set.precommits?.[row.index]), phase: 'Precommit', split: column.splitPrecommit },
                  ]"
                  :key="phase"
                  class="vote-chip"
                  :class="{ 'is-split': split && vote.block && !(column.set.round === selected && vote.block === leading) }"
                  :data-vote="vote.type"
                  :title="phase + ' · ' + describe(vote)"
                >
                  <span aria-hidden="true">{{ split && vote.block ? vote.block.slice(0, 4) : columns.length < 4 ? labels[vote.type] : symbols[vote.type] }}</span>
                  <span class="sr-only">{{ phase }} {{ describe(vote) }}</span>
                </span>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <Empty v-else icon="mdi:vote-outline" :title="rounds.length ? 'No validators match' : 'Round votes unavailable'" />
  </section>
</template>

<style scoped>
.matrix-heading,
.matrix-tools,
.matrix-legend,
.matrix-pages {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
}
.matrix-tools { padding-block: 8px; }
.matrix-tools input[type='search'] {
  width: min(100%, 15rem);
}
.matrix-tools label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.matrix-tools .checkbox {
  min-width: 1rem;
}
.matrix-pages {
  margin-left: auto;
}
.matrix-legend {
  padding: 0 14px 10px;
  color: hsl(var(--text-2));
  font-size: var(--fs-12);
}
.matrix-legend > span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.matrix-scroll {
  max-height: 34rem;
  overflow: auto;
}
.round-table {
  min-width: calc(18rem + var(--round-width));
  table-layout: fixed;
}
.round-table thead th {
  position: sticky;
  top: 0;
  z-index: 2;
}
.round-table th {
  background: hsl(var(--panel));
}
.round-table tr > :first-child {
  position: sticky;
  left: 0;
  z-index: 1;
  border-right: 1px solid hsl(var(--line));
}
.round-table thead tr > :first-child {
  width: 18rem;
  z-index: 3;
}
.round-table th[scope='row'] {
  color: hsl(var(--text));
  text-transform: none;
  letter-spacing: 0;
  font: inherit;
  border-bottom: 1px solid var(--hairline);
}
.round-table :is(td, .round-column) {
  min-width: 9rem;
  text-align: center;
  border-right: 1px solid var(--hairline);
  padding-inline: 6px;
}
.round-table .is-selected {
  background: color-mix(in srgb, hsl(var(--live)) 8%, hsl(var(--panel)));
}
.round-button {
  font-size: var(--fs-12);
  color: hsl(var(--link));
  text-transform: none;
}
.round-button:hover {
  text-decoration: underline;
}
.round-key,
.round-power,
.vote-pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  justify-items: center;
  gap: 4px;
}
.round-key,
.round-power {
  text-transform: none;
  letter-spacing: 0;
}
.round-power {
  color: hsl(var(--text));
}
.round-validator {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 5px 10px;
  width: 16rem;
}
.round-validator > :first-child {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.round-validator small {
  font: 400 var(--fs-11) / 1.4 var(--mono);
  color: hsl(var(--text-2));
}
.vote-chip {
  display: inline-grid;
  place-items: center;
  width: 100%;
  height: 1.25rem;
  background: hsl(var(--well));
  border: 1px solid hsl(var(--line-strong));
  border-radius: 2px;
  color: hsl(var(--text-2));
  font: 600 var(--fs-11) / 1 var(--mono);
}
.matrix-legend .vote-chip { min-width: 1.5rem; width: auto; }
.vote-chip[data-vote='block'] {
  background: hsl(var(--live) / .13);
  color: hsl(var(--live-text));
  border-color: hsl(var(--live) / 0.45);
}
.vote-chip[data-vote='nil'] {
  background: hsl(var(--warn) / .13);
  color: hsl(var(--warn-text));
  border-color: hsl(var(--warn) / 0.55);
}
.vote-chip.is-split {
  background: hsl(var(--info) / .13);
  padding-inline: 3px;
  color: hsl(var(--info));
  border-color: hsl(var(--info) / 0.55);
}
@media (max-width: 680px) {
  .round-table { min-width: calc(min(38vw, 11rem) + 28px + var(--round-width)); }
  .round-table thead tr > :first-child { width: calc(min(38vw, 11rem) + 28px); }
  .round-validator {
    width: min(38vw, 11rem);
    flex-direction: column;
    align-items: start;
    gap: 1px;
  }
  .round-validator > :first-child {
    max-width: 100%;
  }
  .round-table :is(td, .round-column) {
    min-width: 9rem;
  }
}
</style>
