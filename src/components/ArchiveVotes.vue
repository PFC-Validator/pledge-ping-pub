<script setup lang="ts">
import { computed, ref } from 'vue';
import { archiveAddress, archiveFor, type VoteSubmission } from '@/libs/archive';
import { edition } from '@/libs/edition';
import { clock, short, shortHash } from '@/libs/format';
import { useArchivePages } from '@/composables/useArchivePages';
import ArchiveCoverage from './ArchiveCoverage.vue';
import ArchivePageStatus from './ArchivePageStatus.vue';

const props = defineProps<{ chain: string; proposal: string }>();
const draft = ref('');
const voter = ref('');
const request = computed(() => {
  const client = archiveFor(edition.edition, props.chain);
  const id = props.proposal;
  const address = voter.value;
  if (client) return (before: string, signal: AbortSignal) => client.votes(id, address, before, signal);
});
const { rows, state, more, next, retry } = useArchivePages<VoteSubmission>(request);
const earlier = computed(() => {
  const byVoter = new Map<string, string>();
  const previous = new Map<string, string>();
  for (const vote of [...rows.value].reverse()) {
    const prior = byVoter.get(vote.voter);
    if (prior) previous.set(vote.key, prior);
    byVoter.set(vote.voter, vote.option);
  }
  return previous;
});
function filter(address: string) {
  draft.value = address;
  voter.value = address;
}
</script>

<template>
  <section class="panel">
    <div class="panel-h"><h2>Vote history</h2><span class="meta">Successful direct votes · newest first</span></div>
    <div class="panel-b">
      <ArchiveCoverage :chain="chain" />
      <form class="actions" @submit.prevent="(!draft.trim() || archiveAddress(draft.trim())) && filter(draft.trim())">
        <input v-model="draft" class="input input-bordered" aria-label="Filter by voter address" placeholder="Voter address" />
        <button class="btn btn-sm" :disabled="!!draft.trim() && !archiveAddress(draft.trim())">Filter</button>
        <button v-if="voter" class="btn btn-sm" type="button" @click="filter('')">All voters</button>
      </form>
    </div>
    <div v-if="rows.length" class="tscroll">
      <table class="tbl">
        <thead><tr><th>Time</th><th>Voter</th><th>Option</th><th>Earlier observed vote</th><th>Transaction</th></tr></thead>
        <tbody>
          <tr v-for="vote in rows" :key="vote.key">
            <td>{{ clock(vote.time) }}</td>
            <td><button type="button" class="id underline" :title="vote.voter" @click="filter(vote.voter)">{{ short(vote.voter) }}</button></td>
            <td>{{ vote.option }}</td><td>{{ earlier.get(vote.key) || '—' }}</td>
            <td><RouterLink class="id" :to="`/${chain}/tx/${vote.hash}`">{{ shortHash(vote.hash) }}</RouterLink></td>
          </tr>
        </tbody>
      </table>
      <p class="panel-f">Earlier votes are compared across the loaded submissions.</p>
    </div>
    <ArchivePageStatus :state="state" :more="next" :empty="!rows.length" empty-text="No matching direct votes in the loaded records."
      @more="more" @retry="retry" />
  </section>
</template>
