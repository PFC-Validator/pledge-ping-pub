<script setup lang="ts">
import { computed, ref } from 'vue';
import { Icon } from '@/plugins/icons';
import TokenFace from '@/components/TokenFace.vue';
import { useMarket } from '@/stores';
import { dollars, figure, worth } from '@/libs/tokens';
import type { Holding, HoldingGroup } from '@/composables/useHoldings';
import { edition } from '@/libs/edition';

// The holdings of an address as a table of lines: what is held, how much of it, what it is worth in the staking
// token, and where it is kept. The lines are grouped by what they are, and a group closes to its head.
const props = defineProps<{ groups: HoldingGroup[]; unit: string }>();
// A line the lane did not describe is asked for again by the reader.
const emit = defineEmits<{ retry: [ref: string] }>();
// Whether anything is priced in dollars on this edition.
const market = useMarket();

// A group is open until its head closes it, and stays as the reader left it.
const closed = ref<Record<string, boolean>>({});
const isOpen = (group: HoldingGroup) => !closed.value[group.key];
function toggle(key: string) {
  closed.value = { ...closed.value, [key]: !closed.value[key] };
}
const count = (group: HoldingGroup) => `${group.rows.length} ${group.rows.length === 1 ? 'position' : 'positions'}`;
// A line that is still being read, or that the lane did not describe.
const unread = (row: Holding) => !row.faces.length;
const unitText = computed(() => props.unit);
// A line worth more than the pools behind it hold says so when rested on.
const overTip = (row: Holding) =>
  `Priced through pools that hold only ${worth(row.over)} ${props.unit} in all: less than this line is worth`;
</script>

<template>
  <div class="holdings">
    <section v-for="group in groups" :key="group.key" class="holdgrp">
      <button type="button" class="holdhead" :aria-expanded="isOpen(group)" @click="toggle(group.key)">
        <span class="holdhead-text">
          <strong>{{ group.title }}</strong>
          <span class="hint">{{ count(group) }}</span>
        </span>
        <span v-if="group.pending" class="hint hold-unvalued">reading the {{ edition.noun }}'s pools…</span>
        <span v-else-if="group.unvalued" class="hint hold-unvalued">{{ group.unvalued }} not valued</span>
        <span v-if="group.value" class="holdpill num">≈ {{ worth(group.value) }} {{ unitText }}</span>
        <!-- In dollars, where the market or the pools put a price on a line. -->
        <span v-if="group.usd" class="holdpill num">≈ {{ dollars(group.usd) }}</span>
        <!-- Said only where a price is looked for at all: an edition that shows no dollar figures has nothing
             that is "not priced". -->
        <span v-else-if="market.priced && group.unpriced" class="hint hold-unvalued">{{ group.unpriced }} not priced</span>
        <Icon :icon="isOpen(group) ? 'mdi:chevron-up' : 'mdi:chevron-down'" class="chev text-base dim" />
      </button>
      <div v-if="isOpen(group)" class="tscroll">
        <table class="tbl hold">
          <thead>
            <tr>
              <th scope="col">Asset</th>
              <th scope="col" class="r">Amount</th>
              <th scope="col" class="r">Value</th>
              <th scope="col">Held in</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, at) in group.rows" :key="`${row.ref}-${at}`" :class="{ 'is-unread': unread(row) }">
              <td>
                <span class="asset">
                  <span v-if="row.faces.length" class="faces">
                    <TokenFace
                      v-for="(face, index) in row.faces"
                      :key="face.ref"
                      :token="face"
                      :class="{ 'face--back': index === 0 && row.faces.length > 1 }"
                    />
                  </span>
                  <span class="asset-text">
                    <RouterLink v-if="row.to" class="asset-name" :to="row.to">{{ row.title }}</RouterLink>
                    <span v-else class="asset-name" :class="{ dim: unread(row) }">{{ row.title }}</span>
                    <span v-if="row.tags.length" class="tags">
                      <span v-for="tag in row.tags" :key="tag" class="tag">{{ tag }}</span>
                    </span>
                  </span>
                </span>
              </td>
              <td class="r hold-amt">
                <div v-if="row.amount !== undefined" class="amt">
                  <span>{{ figure(row.amount) }}</span>
                  <small v-if="row.unit && row.unit !== row.title">&nbsp;{{ row.unit }}</small>
                </div>
                <!-- What a pool token stands for: the pool's tokens, each with its badge, as on the Phoenix treasury. -->
                <div v-if="row.underlying.length" class="under">
                  <span class="dim">≈</span>
                  <template v-for="(part, index) in row.underlying" :key="part.token.ref">
                    <span v-if="index" class="dim">+</span>
                    <TokenFace :token="part.token" small />
                    <span>{{ figure(part.amount) }}</span>
                  </template>
                </div>
                <div v-if="row.note" class="hint">{{ row.note }}</div>
                <button v-if="row.failed" type="button" class="linklike hint" @click="emit('retry', row.ref)">Try again</button>
              </td>
              <td class="r num hold-value">
                <!-- A line worth more than its pools holds says so when rested on; a token no pool trades, valued as
                     another of its name, says whose rate it took. -->
                <template v-if="row.value !== undefined || row.dollars !== undefined"
                  ><template v-if="row.value !== undefined"
                    >{{ worth(row.value) }} <span class="dim">{{ unitText }}</span>
                    <Icon v-if="row.over !== undefined" icon="mdi:alert-outline" class="hold-warn" :title="overTip(row)" />
                  </template>
                  <!-- What the market gives for it, in dollars; where the market lists nothing under it, what the
                       pools give for it in the staking token. -->
                  <div v-if="row.dollars !== undefined" :class="row.value !== undefined ? 'hint' : ''">
                    ≈ {{ dollars(row.dollars) }}
                  </div>
                  <div
                    v-if="row.alike"
                    class="hint"
                    :title="`No pool on this ${edition.noun} trades this token; it takes the rate of another of its name`"
                  >
                    at {{ row.alike }} rate
                  </div>
                </template>
                <span v-else-if="unread(row)" class="dim">—</span>
                <span v-else-if="row.pending" class="dim" :title="`The ${edition.noun}'s pools are still being read`">…</span>
                <span v-else class="dim" :title="`No pool on this ${edition.noun} trades this token for the staking token`">Not valued</span>
              </td>
              <td class="hold-where">
                <RouterLink v-if="row.to" :to="row.to">{{ row.protocol }}</RouterLink>
                <span v-else :class="{ dim: unread(row) || row.protocol === 'On hand' }">{{ row.protocol }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
