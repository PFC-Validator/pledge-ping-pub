<script lang="ts" setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useFormatter, useGovStore } from '@/stores';
import { idOf, typeOf } from '@/libs/gov';
import { ago, clock, int, percent, span } from '@/libs/format';
import { PageRequest } from '@/types';
import PageHead from '@/components/PageHead.vue';
import Empty from '@/components/Empty.vue';
import PaginationBar from '@/components/PaginationBar.vue';
import TallyBar from '@/components/TallyBar.vue';
import { edition } from '@/libs/edition';

const props = defineProps(['chain']);

const gov = useGovStore();
const format = useFormatter();

// The API numbers the statuses: 2 is voting, 3 passed, 4 rejected.
type Status = '2' | '3' | '4';
const LABEL: Record<Status, string> = { '2': 'Voting', '3': 'Passed', '4': 'Rejected' };
const STATUSES: Status[] = ['2', '3', '4'];
const tab = ref<Status>('2');
const pageRequest = new PageRequest();

const params = computed(() => gov.params);
const list = computed(() => gov.proposals[tab.value]);
const rows = computed(() => list.value?.proposals || []);
const total = (status: Status) => gov.proposals[status]?.pagination?.total;

// Each status is a list of its own, fetched separately; the pages of the list shown are fetched as they are needed.
async function fetch(status: Status, fresh = false) {
  if (fresh) pageRequest.setPage(1);
  await gov.fetchProposals(status, pageRequest).catch(() => undefined);
}

async function load() {
  tab.value = '2';
  pageRequest.setPage(1);
  await Promise.all(STATUSES.map((status) => gov.fetchProposals(status).catch(() => undefined)));
}
onMounted(load);
watch(() => props.chain, load);

function turn(status: Status) {
  tab.value = status;
  void fetch(status, true);
}
const page = (p: number) => {
  pageRequest.setPage(p);
  return fetch(tab.value);
};

const deposit = computed(() =>
  params.value.deposit?.min_deposit ? format.formatTokens(params.value.deposit.min_deposit, true, '0,0') : '',
);
const votingPeriod = computed(() => span(params.value.voting?.voting_period));
const expedited = computed(() => span(params.value.voting?.expedited_voting_period));

// The module's rules in a line, from what the lane carries.
const sub = computed(() => {
  if (!votingPeriod.value.value || !deposit.value) return `Proposals as this ${edition.noun} carries them, in vote and finished.`;
  const text = `A regular vote lasts ${votingPeriod.value.value} ${votingPeriod.value.unit} and needs ${deposit.value} to reach the ballot.`;
  return expedited.value.value ? `${text} An expedited vote lasts ${expedited.value.value} ${expedited.value.unit}.` : text;
});

const titleOf = (p: (typeof rows.value)[number]) => p.title || p.content?.title || '(untitled)';
const option = (p: (typeof rows.value)[number]) => LABEL[tab.value];
</script>

<route>
  {
    meta: {
      i18n: 'governance',
      order: 2
    }
  }
</route>

<template>
  <div>
    <PageHead page="Governance" :sub="sub" />

    <dl class="readout">
      <div>
        <dt>Voting period</dt>
        <dd>{{ votingPeriod.value }}<small v-if="votingPeriod.unit"> {{ votingPeriod.unit }}</small></dd>
      </div>
      <div>
        <dt>Expedited vote</dt>
        <dd>{{ expedited.value }}<small v-if="expedited.unit"> {{ expedited.unit }}</small></dd>
      </div>
      <div>
        <dt>Min deposit</dt>
        <dd>{{ deposit || '—' }}</dd>
      </div>
      <div>
        <dt>Quorum</dt>
        <dd>{{ percent(params.tally?.quorum) }}</dd>
      </div>
      <div>
        <dt>Threshold</dt>
        <dd>{{ percent(params.tally?.threshold) }}</dd>
      </div>
      <div>
        <dt>Veto threshold</dt>
        <dd>{{ percent(params.tally?.veto_threshold) }}</dd>
      </div>
    </dl>

    <div class="cols">
      <section class="panel">
        <div class="panel-h">
          <h2>Proposals</h2>
          <div class="seg" role="group" aria-label="Proposal status">
            <button v-for="status in STATUSES" :key="status" type="button" :aria-pressed="tab === status" @click="turn(status)">
              {{ LABEL[status] }}<span class="count">{{ int(total(status)) }}</span>
            </button>
          </div>
        </div>

        <Empty v-if="!rows.length" icon="mdi:vote-outline" :title="list ? `No ${LABEL[tab].toLowerCase()} proposals` : 'Proposals not returned'">
          <template v-if="list">No proposal on this {{ edition.noun }} is in that state.</template>
          <template v-else>This {{ edition.noun }}’s nodes and its API have not returned the proposals. Its figures may be stale or missing until one of them does.</template>
        </Empty>

        <div v-else class="tscroll">
          <table class="tbl">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Title</th>
                <th scope="col" class="th-wide">Tally</th>
                <th scope="col">Status</th>
                <th scope="col">Time</th>
                <th scope="col" class="r">Action</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="p in rows" :key="idOf(p)">
                <td>
                  <RouterLink class="id" :to="`/${chain}/gov/${idOf(p)}`">#{{ int(idOf(p)) }}</RouterLink>
                </td>
                <td>
                  <RouterLink :to="`/${chain}/gov/${idOf(p)}`" class="li-title">{{ titleOf(p) }}</RouterLink>
                  <div class="dim">{{ typeOf(p) || 'Proposal' }}</div>
                </td>
                <td>
                  <TallyBar v-if="p.final_tally_result" :tally="p.final_tally_result" />
                  <span v-else class="dim">—</span>
                </td>
                <td>
                  <span class="status" :class="tab === '3' ? 't-live' : tab === '4' ? 'status--danger' : ''">
                    <span class="led" :class="{ 'led--danger': tab === '4' }"></span>{{ option(p) }}
                  </span>
                </td>
                <td class="muted">
                  <template v-if="tab === '2'">ends {{ ago(p.voting_end_time) }}</template>
                  <template v-else>ended {{ clock(p.voting_end_time).slice(0, 11) }}</template>
                </td>
                <td class="r">
                  <RouterLink class="btn btn-sm" :to="`/${chain}/gov/${idOf(p)}`">Open</RouterLink>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="rows.length" class="panel-f">
          <span>Showing {{ rows.length }} of {{ int(list?.pagination?.total) }} {{ LABEL[tab].toLowerCase() }} proposals</span>
          <PaginationBar :total="list?.pagination?.total" :limit="pageRequest.limit" :callback="page" />
        </div>
      </section>
    </div>
  </div>
</template>
