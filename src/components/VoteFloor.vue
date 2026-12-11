<script setup lang="ts">
import { computed, ref } from 'vue';
import { LOBBIES, seatsOf, voterOf, type ValidatorVoteFilter } from '@/libs/floor';
import { int, pct, short } from '@/libs/format';
import type { GovVote, Validator } from '@/types';
import ValidatorWho from '@/components/ValidatorWho.vue';
import Empty from '@/components/Empty.vue';

const props = defineProps<{
  active: Validator[];
  known: Validator[];
  votes: Map<string, GovVote>;
  read: boolean;
  failed: boolean;
  gone: boolean;
  cut?: number;
  filter?: ValidatorVoteFilter;
  chain: string;
}>();
const emit = defineEmits<{ 'update:filter': [filter: ValidatorVoteFilter] }>();
const keyword = ref('');

const rows = computed(() => {
  const operatorAddresses = new Set(props.active.map((validator) => validator.operator_address));
  const inactiveVoters = props.known.filter((validator) =>
    !operatorAddresses.has(validator.operator_address) && props.votes.has(voterOf(validator))
  );
  const activeSeats = seatsOf(props.active, props.votes);
  const inactiveSeats = seatsOf(inactiveVoters, props.votes);
  return [...activeSeats, ...inactiveSeats].map(({ validator, weights, share, recorded }) => ({
    validator,
    recorded,
    name: validator.description?.moniker || short(validator.operator_address),
    power: operatorAddresses.has(validator.operator_address) ? share * 100 : null,
    choices: LOBBIES.flatMap(({ key, name }) => {
      if (key === 'none') return [];
      const weight = weights?.[key] || 0;
      return weight > 0 ? [{ key, name, weight }] : [];
    }),
  }));
});

const canIdentifyMissing = computed(() => props.read && !props.gone && props.cut === undefined && props.active.length > 0);
const filters = computed(() => {
  const choices: { key: ValidatorVoteFilter; label: string; count: number }[] = [
    { key: 'cast', label: 'All votes', count: rows.value.filter((row) => row.recorded).length },
  ];
  for (const { key, name } of LOBBIES) {
    if (key === 'none') {
      if (canIdentifyMissing.value) {
        choices.push({ key, label: 'No vote found', count: rows.value.filter((row) => !row.recorded).length });
      }
    } else {
      choices.push({ key, label: name, count: rows.value.filter((row) => row.choices.some((choice) => choice.key === key)).length });
    }
  }
  return choices;
});

const selectedFilter = computed(() => props.filter ?? (canIdentifyMissing.value && !filters.value[0].count ? 'none' : 'cast'));
const visibleRows = computed(() => {
  const term = keyword.value.trim().toLowerCase();
  return rows.value.filter((row) => {
    if (term && !row.name.toLowerCase().includes(term) && !row.validator.operator_address.includes(term)) return false;
    if (selectedFilter.value === 'none') return canIdentifyMissing.value && !row.recorded;
    if (selectedFilter.value === 'cast') return row.recorded || (!!term && canIdentifyMissing.value);
    return row.choices.some((choice) => choice.key === selectedFilter.value);
  });
});
const byChoice = computed(() => filters.value
  .filter(({ key, count }) => key !== 'cast' && key !== 'none' && count > 0)
  .map((filter) => ({
    ...filter,
    members: visibleRows.value.filter((row) => row.choices.some(({ key }) => key === filter.key))
      .sort((a, b) => (b.power ?? -1) - (a.power ?? -1)),
  })));
const grouped = computed(() => selectedFilter.value === 'cast' && !keyword.value.trim()
  && visibleRows.value.length && visibleRows.value.every((row) => row.choices.length));
const displayedPower = (value: number) => value > 0 && value < 0.005 ? '<0.01%' : pct(value);
defineExpose({ clearSearch: () => { keyword.value = ''; } });
</script>

<template>
  <section id="validator-votes" class="panel validator-votes" aria-labelledby="validator-votes-title">
    <div class="panel-h roster-heading">
      <h2 id="validator-votes-title" tabindex="-1">How validators voted</h2>
      <span v-if="read && !gone && rows.length" class="meta">{{ int(filters[0].count) }} validator votes · Current active power</span>
    </div>

    <Empty v-if="gone || failed || !read" icon="mdi:vote-outline"
      :title="gone ? 'Individual votes unavailable' : failed ? 'Could not read validator votes' : 'Reading validator votes…'"
    >
      <template v-if="gone">The chain returned the final tally. Individual voting records are no longer available.</template>
    </Empty>
    <Empty v-else-if="!rows.length" icon="mdi:account-switch-outline" title="Validator set unavailable">
      The explorer needs the validator set to match voting accounts to validator names.
    </Empty>
    <template v-else>
      <div class="roster-tools">
        <div class="seg vote-filters" role="group" aria-label="Filter by vote">
          <button v-for="{ key, label, count } in filters" :key="key" type="button" :aria-pressed="selectedFilter === key" @click="emit('update:filter', key)">
            {{ label }} <span class="count">{{ int(count) }}</span>
          </button>
        </div>
        <input v-model="keyword" class="input input-sm" type="search" placeholder="Find a validator" aria-label="Find a validator by name or operator address" />
      </div>
      <p v-if="cut !== undefined" class="panel-f roster-note">
        Only {{ int(cut) }} votes were returned. More validators may have voted.
      </p>
      <template v-if="grouped">
        <div class="roster-groups">
          <section v-for="group in byChoice" :key="group.key" :data-option="group.key">
            <h3><i class="vote-dot"></i>{{ group.label }} <span class="num">{{ group.count }}</span></h3>
            <ul>
              <li v-for="row in group.members" :key="row.validator.operator_address">
                <ValidatorWho :validator="row.validator" :sub="row.choices.length > 1
                  ? displayedPower((row.choices.find(choice => choice.key === group.key)?.weight || 0) * 100) + ' of vote'
                  : row.power === null ? 'Outside active set' : ''" />
                <span class="num">{{ row.power === null ? '—' : displayedPower(row.power) }}</span>
              </li>
            </ul>
          </section>
        </div>
        <p class="panel-f">Percentages show current active power. Split votes appear under each choice. The tally includes delegators.</p>
      </template>
      <div v-else-if="visibleRows.length" class="tscroll roster-scroll" role="region" aria-label="Validator voting records" tabindex="0">
        <table class="tbl vote-roster">
          <thead>
            <tr>
              <th scope="col">Validator</th>
              <th scope="col">Vote</th>
              <th scope="col" class="r">Current active power</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="{ validator, name, choices, recorded, power } in visibleRows" :key="validator.operator_address">
              <td>
                <RouterLink class="validator-link" :to="'/' + chain + '/staking/' + validator.operator_address">{{ name }}</RouterLink>
                <span v-if="power === null" class="validator-detail-text">Outside current active set</span>
              </td>
              <td>
                <ul v-if="choices.length" class="validator-choices" aria-label="Vote choices">
                  <li v-for="{ key, name: option, weight } in choices" :key="key" class="validator-choice" :data-option="key">
                    <span class="vote-dot" aria-hidden="true"></span>
                    <span>{{ option }}</span>
                    <span v-if="choices.length > 1" class="num dim">{{ displayedPower(weight * 100) }}</span>
                  </li>
                </ul>
                <span v-else class="dim">{{ recorded ? 'Vote option unavailable' : 'No vote found' }}</span>
              </td>
              <td class="r num">{{ power === null ? '—' : displayedPower(power) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <Empty v-else icon="mdi:magnify" :title="keyword.trim() ? 'No validators match' : 'No validator votes found for this option'">
        <template v-if="!keyword.trim() && selectedFilter !== 'none'">The proposal tally also includes delegator votes.</template>
      </Empty>
    </template>
  </section>
</template>

<style scoped>
.validator-votes {
  scroll-margin-top: calc(var(--topbar-h) + var(--rail-h) + var(--tabs-h) + 12px);
}
.roster-heading {
  flex-wrap: wrap;
  gap: 4px 12px;
}
.roster-tools {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 14px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--hairline);
}
.vote-filters {
  flex-wrap: wrap;
  min-width: 0;
}
.roster-tools input {
  width: min(100%, 15rem);
}
.roster-note {
  margin: 0;
}
.roster-groups {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
  max-height: 28rem;
  overflow-y: auto;
}
.roster-groups section {
  min-width: 0;
  border-inline-end: 1px solid var(--hairline);
}
.roster-groups h3, .roster-groups li {
  display: flex;
  gap: 10px;
  align-items: center;
  padding: 7px 14px;
  border-bottom: 1px solid var(--hairline);
}
.roster-groups h3 {
  position: sticky;
  top: 0;
  z-index: 1;
  background: color-mix(in srgb, hsl(var(--choice-color)) 10%, hsl(var(--panel)));
  font-weight: 700;
}
.roster-groups .vote-dot {
  flex-basis: 9px;
  height: 9px;
}
.roster-groups .num { margin-left: auto; }
.roster-groups li .num { color: hsl(var(--text-2)); }
.roster-groups :deep(.who) { min-width: 0; }
.roster-groups :deep(.who-name) { color: hsl(var(--text)); }
.roster-groups :deep(.who-name:hover) { text-decoration: underline; }
@media (max-width: 640px) {
  .roster-groups { max-height: none; }
}
.roster-scroll {
  max-height: 26rem;
  overflow: auto;
}
.vote-roster {
  table-layout: fixed;
}
.vote-roster th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: hsl(var(--panel));
  white-space: normal;
  overflow-wrap: anywhere;
}
.vote-roster th:first-child {
  width: 40%;
}
.vote-roster th:last-child {
  width: 24%;
}
.validator-link {
  font-weight: 600;
  overflow-wrap: anywhere;
}
.validator-detail-text {
  display: block;
  color: hsl(var(--text-2));
  font-size: var(--fs-12);
}
.validator-choices {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
}
.validator-choice {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
}
.vote-dot {
  align-self: center;
  flex: 0 0 6px;
  height: 6px;
  border-radius: 50%;
  background: hsl(var(--choice-color));
}
[data-option='yes'] { --choice-color: var(--t-yes); }
[data-option='no'] { --choice-color: var(--t-no); }
[data-option='abstain'] { --choice-color: var(--t-abstain); }
[data-option='veto'] { --choice-color: var(--t-veto); }
@media (max-width: 640px) {
  .roster-tools {
    align-items: stretch;
    flex-direction: column;
  }
  .roster-tools input {
    width: 100%;
  }
  .vote-roster :is(th, td) {
    padding-inline: 8px;
  }
  .vote-roster th:last-child {
    width: 25%;
  }
}
</style>
