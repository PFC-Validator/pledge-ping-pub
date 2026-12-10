<script setup lang="ts">
import { ago, int, shortHash } from '@/libs/format';
import type { TxRow } from '@/libs/tx';

// Transactions as rows: where they are, what they say, what they cost, and whether they went through.
defineProps<{
  rows: TxRow[];
  chain: string;
}>();
</script>

<template>
  <table class="tbl">
    <thead>
      <tr>
        <th scope="col">Height</th>
        <th scope="col">Hash</th>
        <th scope="col">Message</th>
        <th scope="col" class="r">Fee</th>
        <th scope="col">Result</th>
        <th scope="col">Time</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="row in rows" :key="row.hash">
        <td><RouterLink class="id" :to="`/${chain}/block/${row.height}`">{{ int(row.height) }}</RouterLink></td>
        <td><RouterLink class="id" :to="`/${chain}/tx/${row.hash}`">{{ shortHash(row.hash) }}</RouterLink></td>
        <td>{{ row.messages }}</td>
        <td class="r num">{{ row.fee }}</td>
        <td>
          <span v-if="row.ok === null" class="dim">—</span>
          <span v-else class="status" :class="row.ok ? 't-live' : 'status--danger'">
            <span class="led" :class="{ 'led--danger': !row.ok }"></span>{{ row.ok ? 'Success' : 'Failed' }}
          </span>
        </td>
        <td class="muted">{{ ago(row.time) }}</td>
      </tr>
    </tbody>
  </table>
</template>
