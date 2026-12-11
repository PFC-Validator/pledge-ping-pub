<script setup lang="ts">
import { computed, ref } from 'vue';
import { useBlockchain } from '@/stores';

// The events a transaction, or the start or the end of a block, ended with, as the chain recorded them: one to a
// line, each with what it says. An address among what it says leads to the address's page.
export interface Event {
  type: string;
  attributes: { key: string; value: string }[];
}

const props = defineProps<{ events: Event[] }>();

const SHOWN = 12;
const all = ref(false);
const blockchain = useBlockchain();

const lines = computed(() => props.events.filter((event) => event.type || event.attributes.length));
const shown = computed(() => (all.value ? lines.value : lines.value.slice(0, SHOWN)));
// An address in the chain's own format, among an event's values.
const isAddress = (value: string) => new RegExp(`^${blockchain.current?.bech32Prefix || '[a-z]+'}1[a-z0-9]{30,}$`).test(value);
</script>

<template>
  <div v-if="lines.length" class="tscroll">
    <table class="tbl events">
      <thead>
        <tr>
          <th scope="col">#</th>
          <th scope="col">Type</th>
          <th scope="col">Attributes</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(event, at) in shown" :key="at">
          <td class="dim num">{{ at + 1 }}</td>
          <td class="num"><span class="chip">{{ event.type || '—' }}</span></td>
          <td>
            <div v-for="(attribute, index) in event.attributes" :key="`${attribute.key}-${index}`" class="attr">
              <span class="dim">{{ attribute.key }}</span>
              <span class="dim">=</span>
              <RouterLink v-if="isAddress(attribute.value)" class="mono" :to="`/${blockchain.chainName}/account/${attribute.value}`">{{
                attribute.value
              }}</RouterLink>
              <span v-else class="mono" :title="attribute.value.length > 120 ? attribute.value : undefined">{{ attribute.value }}</span>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
  <div v-if="lines.length > SHOWN" class="panel-f">
    <span>{{ lines.length }} events</span>
    <button type="button" class="linklike" @click="all = !all">{{ all ? 'Show fewer' : `Show all ${lines.length}` }}</button>
  </div>
</template>
