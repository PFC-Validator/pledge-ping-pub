<script setup lang="ts">
import dayjs from 'dayjs';
import { useStakingStore } from '@/stores';
import { isCommit } from '@/libs/misc';
import ValidatorWho from '@/components/ValidatorWho.vue';
import type { Block } from '@/types';

// Blocks as rows: height, age, proposer, transactions, and how much of the active set signed.
const props = defineProps<{
  blocks: Block[];
  chain: string;
}>();

const staking = useStakingStore();
const number = new Intl.NumberFormat('en-US');

const signatures = (block: Block) => block.block?.last_commit?.signatures || [];
const signed = (block: Block) => signatures(block).filter((s) => isCommit(s.block_id_flag)).length;
// The size of the active set: the bonded validators when they are known, otherwise those listed in the commit.
const setActive = (block: Block) => staking.validators.length || signatures(block).length;
const age = (time?: string) => (time ? dayjs(time).fromNow() : '');
const txs = (block: Block) => block.block?.data?.txs?.length || 0;
</script>

<template>
  <table class="tbl">
    <thead>
      <tr>
        <th scope="col">Height</th>
        <th scope="col">Age</th>
        <th scope="col">Proposer</th>
        <th scope="col" class="r">Txs</th>
        <th scope="col" class="r">Signatures</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="b in props.blocks" :key="b.block_id?.hash">
        <td>
          <RouterLink class="id" :to="`/${props.chain}/block/${b.block.header.height}`">{{
            number.format(Number(b.block.header.height))
          }}</RouterLink>
        </td>
        <td class="muted">{{ age(b.block.header.time) }}</td>
        <td><ValidatorWho :consensus="b.block.header.proposer_address" /></td>
        <td class="r num" :class="{ dim: !txs(b) }">{{ txs(b) }}</td>
        <td class="r num" :class="{ 't-warn': signed(b) < setActive(b) }">
          {{ signed(b) }} / {{ setActive(b) }}
        </td>
      </tr>
    </tbody>
  </table>
</template>
