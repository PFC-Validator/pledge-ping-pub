<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Icon } from '@/plugins/icons';
import { decodeTxRaw } from '@cosmjs/proto-signing';
import { fromBase64 } from '@cosmjs/encoding';
import { useBaseStore, useBlockchain } from '@/stores';
import { hashTx, isCommit } from '@/libs/misc';
import type { Results as BlockResults } from '@/libs/archive';
import { readBlock } from '@/libs/node';
import { rowOfDecoded } from '@/libs/tx';
import { duration } from '@/libs/lanes';
import { consensusAddress } from '@/libs/validators';
import { readEvents } from '@/libs/rpc';
import { useActiveSet } from '@/composables/useActiveSet';
import { useCopy } from '@/composables/useCopy';
import { ago, clock, int } from '@/libs/format';
import ValidatorWho from '@/components/ValidatorWho.vue';
import EventLog from '@/components/EventLog.vue';
import type { Event } from '@/components/EventLog.vue';
import type { Block } from '@/types';
import { archiveSource, selectedArchive } from '@/composables/useArchive';
import ArchiveCoverage from '@/components/ArchiveCoverage.vue';
import PageHead from '@/components/PageHead.vue';
import Empty from '@/components/Empty.vue';
import TxTable from '@/components/TxTable.vue';
import { edition, emptyBlocks } from '@/libs/edition';

const props = defineProps(['height', 'chain']);

const store = useBaseStore();
const blockchain = useBlockchain();
const copy = useCopy();
const { active } = useActiveSet();

const current = ref<Block | null>(null);
// A block is being read, has been read, is still to come, or was not returned by the lane.
const state = ref<'loading' | 'ready' | 'future' | 'missing'>('loading');
const jump = ref('');
const target = computed(() => Number(props.height || 0));
const head = computed(() => Number(store.latest?.block?.header?.height || 0));

const archived = ref(false);
const results = ref<Results | null>(null);
const outcomes = ref<BlockResults['txs_results']>();
async function load(signal: AbortSignal) {
  archived.value = false;
  results.value = null;
  outcomes.value = undefined;
  const height = target.value;
  const chain = props.chain;
  current.value = null;
  jump.value = '';
  if (!Number.isSafeInteger(height) || height <= 0) {
    state.value = 'missing';
    return;
  }
  state.value = 'loading';
  const api = selectedArchive(chain);
  if (api) {
    try {
      const data = await api.block(height, signal);
      if (signal.aborted) return;
      current.value = readBlock(data.raw);
      archived.value = true;
      state.value = 'ready';
      readResults(signal, height, data.results);
      return;
    } catch {
      // Fall back to the live node outside coverage or on an incomplete response.
    }
  }
  if (signal.aborted) return;
  if (!head.value) await store.fetchLatest();
  // Another height, or another lane, was opened while this one was being read.
  if (signal.aborted) return;
  // A block above the lane's head has not been produced yet.
  if (head.value && height > head.value) {
    state.value = 'future';
    return;
  }
  const block = await store.fetchBlock(height);
  if (signal.aborted) return;
  if (block?.block?.header?.height) {
    current.value = block;
    state.value = 'ready';
    readResults(signal, height);
  } else {
    state.value = 'missing';
  }
}
// The same height on another lane is another page: the block is read again for it.
watch(() => [props.height, props.chain, archiveSource.value], (_, __, cleanup) => {
  const controller = new AbortController();
  cleanup(() => controller.abort());
  load(controller.signal);
}, { immediate: true });

/* ---------- what the node says of the block ---------- */

// What its API does not carry: the gas the block's transactions used, and the events the chain recorded as it made
// the block. Null until the node has answered, or where it did not.
interface Results {
  round: number;
  gasUsed: number;
  gasWanted: number;
  // The events of the block's start and of its end.
  begin: Event[];
  end: Event[];
  // Whether the node keeps the two in one list, as one has since the consensus of 0.38: it is read as the start's,
  // and shown as the block's own events rather than as the start's alone.
  together: boolean;
}
async function readResults(signal: AbortSignal, height: number, stored?: BlockResults) {
  try {
    const outcome = stored ?? await blockchain.node?.call<BlockResults>('block_results', { height: String(height) });
    // Another block, or another chain, was opened while this one's results were being read.
    if (signal.aborted) return;
    outcomes.value = outcome?.txs_results;
    // A round left out of the header is the first.
    const round = (current.value?.block?.header as (Block['block']['header'] & { round?: number }) | undefined)?.round;
    results.value = {
      round: Number(round || 0),
      gasUsed: (outcome?.txs_results || []).reduce((sum, one) => sum + Number(one.gas_used || 0), 0),
      gasWanted: (outcome?.txs_results || []).reduce((sum, one) => sum + Number(one.gas_wanted || 0), 0),
      together: !outcome?.begin_block_events?.length && !!outcome?.finalize_block_events?.length,
      begin: readEvents(outcome?.begin_block_events?.length ? outcome.begin_block_events : outcome?.finalize_block_events),
      end: readEvents(outcome?.end_block_events),
    };
  } catch (error) {
    // The node did not say. The block is shown without these.
  }
}

/* ---------- the block ---------- */

const header = computed(() => current.value?.block?.header);
const proposer = computed(() =>
  active.value.find((v) => consensusAddress(v) === header.value?.proposer_address),
);
const signatures = computed(() => current.value?.block?.last_commit?.signatures || []);
const signed = computed(() => signatures.value.filter((s) => isCommit(s.block_id_flag)).length);

// A current validator absent from a historical commit may not have been in the set.
// Use current names only when an archived entry actually identifies the validator.
const set = computed(() => {
  const list = signatures.value;
  return active.value.map((v) => {
    const signature = list.find((s) => s.validator_address === consensusAddress(v));
    return { validator: v, identified: !!signature, signed: !!signature && isCommit(signature.block_id_flag) };
  }).filter((entry) => !archived.value || entry.identified);
});

const hashes = computed(() => [
  { label: 'Block ID', value: current.value?.block_id?.hash || '' },
  { label: 'App hash', value: header.value?.app_hash || '' },
  { label: 'Data hash', value: header.value?.data_hash || '' },
  { label: 'Evidence hash', value: header.value?.evidence_hash || '' },
  { label: 'Last commit', value: header.value?.last_commit_hash || '' },
  { label: 'Previous block', value: header.value?.last_block_id?.hash || '' },
]);

// The transactions the block carries, decoded out of it. A transaction's time is the block's that carries it.
const txRows = computed(() =>
  (current.value?.block?.data?.txs || [])
    .map((tx, index) => {
      const outcome = outcomes.value?.[index];
      const ok = outcome ? Number(outcome.code ?? 0) === 0 : null;
      const height = String(header.value?.height);
      const time = header.value?.time;
      let hash = '';
      try {
        const raw = fromBase64(tx);
        hash = hashTx(raw);
        return { ...rowOfDecoded(height, hash, decodeTxRaw(raw)), ok, time };
      } catch {
        return hash ? { height, hash, messages: 'Undecoded', fee: '—', ok, time } : null;
      }
    })
    .filter((row): row is NonNullable<typeof row> => !!row),
);

/* ---------- a block still to come ---------- */

const remaining = computed(() => Math.max(target.value - head.value, 0));
// The mean time between blocks, once the app has seen two of them.
const seconds = computed(() =>
  Number(store.earliest?.block?.header?.height) !== head.value ? store.blocktime / 1000 : 0,
);
const eta = computed(() => (seconds.value ? duration(remaining.value * seconds.value * 1000) : ''));
const etaClock = computed(() => (seconds.value ? clock(Date.now() + remaining.value * seconds.value * 1000) : ''));

function goTo() {
  const height = Number(jump.value);
  if (Number.isInteger(height) && height > 0) window.location.assign(`/${props.chain}/block/${height}`);
}
</script>

<template>
  <div>
    <PageHead>
      <template #default>Block <span class="mono">#{{ int(target) }}</span></template>
      <template #sub>
        <template v-if="state === 'ready'">{{ String(target) === String(head) ? 'The latest block' : 'A block' }} on this {{ edition.noun }}.</template>
        <template v-else-if="state === 'future'">This block has not been produced yet.</template>
      </template>
      <template #actions>
        <RouterLink class="btn" :to="`/${chain}/block`"><Icon icon="mdi:arrow-left" class="text-base" />All blocks</RouterLink>
        <RouterLink v-if="state === 'ready' && target > 1" class="btn btn-circle" :to="`/${chain}/block/${target - 1}`" title="Previous block" aria-label="Previous block">
          <Icon icon="mdi:chevron-left" class="text-lg" />
        </RouterLink>
        <RouterLink v-if="state === 'ready' && target < head" class="btn btn-circle" :to="`/${chain}/block/${target + 1}`" title="Next block" aria-label="Next block">
          <Icon icon="mdi:chevron-right" class="text-lg" />
        </RouterLink>
      </template>
    </PageHead>
    <ArchiveCoverage :chain="chain" :source="state === 'ready' ? (archived ? 'Archive' : 'Live node') : undefined" />

    <div v-if="state === 'loading'" class="cols">
      <section class="panel"><Empty icon="mdi:cube-outline" title="Reading the block…" /></section>
    </div>

    <template v-else-if="state === 'ready' && header">
      <dl class="readout">
        <div>
          <dt>Time</dt>
          <dd>{{ ago(header.time) }}</dd>
        </div>
        <div>
          <dt>Proposer</dt>
          <dd>
            <RouterLink v-if="proposer" :to="`/${chain}/staking/${proposer.operator_address}`">{{ proposer.description?.moniker }}</RouterLink>
            <span v-else class="mono">{{ header.proposer_address }}</span>
          </dd>
        </div>
        <div>
          <dt>Transactions</dt>
          <dd>{{ int(txRows.length) }}</dd>
        </div>
        <div>
          <dt>Round</dt>
          <dd>{{ results ? int(results.round) : '—' }}</dd>
        </div>
        <!-- What the block's transactions used, out of what they offered. -->
        <div>
          <dt>Gas used</dt>
          <dd v-if="results">{{ int(results.gasUsed) }}<small v-if="results.gasWanted"> of {{ int(results.gasWanted) }}</small></dd>
          <dd v-else>{{ txRows.length ? '…' : '—' }}</dd>
        </div>
        <div>
          <dt>Signatures</dt>
          <dd>{{ signed }}<small> of {{ signatures.length || '—' }}</small></dd>
        </div>
        <div>
          <dt>Chain ID</dt>
          <dd>{{ header.chain_id }}</dd>
        </div>
      </dl>

      <div class="cols cols-2">
        <section class="panel">
          <div class="panel-h"><h2>Hashes</h2><span class="meta">{{ clock(header.time) }}</span></div>
          <dl class="kv panel-b">
            <template v-for="item in hashes" :key="item.label">
              <dt>{{ item.label }}</dt>
              <dd class="hash">
                <span class="mono">{{ item.value || '—' }}</span>
                <button v-if="item.value" type="button" class="copy" :title="`Copy ${item.label.toLowerCase()}`" :aria-label="`Copy ${item.label.toLowerCase()}`" @click="copy(item.value)">
                  <Icon icon="mdi:content-copy" class="text-sm" />
                </button>
              </dd>
            </template>
            <dt>Commit</dt>
            <dd>round {{ int(current?.block?.last_commit?.round ?? 0) }} · for block {{ int(current?.block?.last_commit?.height) }}</dd>
          </dl>
        </section>

        <section class="panel">
          <div class="panel-h">
            <h2>{{ archived ? 'Last commit' : 'Signatures' }}</h2>
            <span class="meta">{{ signed }} of {{ signatures.length }} signed</span>
          </div>
          <p v-if="archived" class="panel-b muted">The count covers the previous block’s commit. Only signers matched to current validators are listed.</p>
          <ul v-if="set.length" class="list">
            <li v-for="item in set" :key="item.validator.operator_address" class="li">
              <ValidatorWho :validator="item.validator" :sub="item.validator.operator_address === proposer?.operator_address ? 'Proposer' : ''" />
              <span class="li-side">
                <span v-if="item.signed" class="status t-live"><span class="led"></span>Signed</span>
                <span v-else class="status status--danger"><span class="led led--danger"></span>Missed</span>
              </span>
            </li>
          </ul>
          <Empty v-else-if="!archived" icon="mdi:check-decagram-outline" title="Validator set not returned">
            {{ signed }} of {{ signatures.length }} signatures are on this block. The {{ edition.noun }}’s nodes and its API have not
            returned which validator each belongs to.
          </Empty>
        </section>
      </div>

      <div class="cols">
        <section class="panel">
          <div class="panel-h"><h2>Transactions</h2><span class="meta">{{ txRows.length }} in this block</span></div>
          <Empty v-if="!txRows.length" icon="mdi:swap-horizontal" title="No transactions in this block">
            {{ emptyBlocks }}
          </Empty>
          <div v-else class="tscroll"><TxTable :rows="txRows" :chain="chain" /></div>
        </section>
      </div>

      <!-- What the chain recorded as the block started and as it ended. A block that carries none of its own shows
           nothing here. -->
      <div
        v-if="results && (results.begin.length || results.end.length)"
        class="cols"
        :class="{ 'cols-2': results.begin.length && results.end.length }"
      >
        <section v-if="results.begin.length" class="panel">
          <div class="panel-h"><h2>{{ results.together ? 'As the block was made' : 'At the start of the block' }}</h2><span class="meta">{{ int(results.begin.length) }} events</span></div>
          <EventLog :events="results.begin" />
        </section>
        <section v-if="results.end.length" class="panel">
          <div class="panel-h"><h2>At the end of the block</h2><span class="meta">{{ int(results.end.length) }} events</span></div>
          <EventLog :events="results.end" />
        </section>
      </div>
    </template>

    <div v-else-if="state === 'future'" class="cols">
      <section class="panel">
        <Empty icon="mdi:cube-outline" :title="`Block #${int(target)} has not been produced yet`">
          <template v-if="seconds">
            At {{ seconds.toFixed(1) }} seconds per block it is about {{ eta || 'now' }} away, around {{ etaClock }}. This {{ edition.noun }} is at
            <RouterLink class="id" :to="`/${chain}/block/${head}`">#{{ int(head) }}</RouterLink
            >, {{ int(remaining) }} blocks behind.
          </template>
          <template v-else>This {{ edition.noun }} is at #{{ int(head) }}, {{ int(remaining) }} blocks behind.</template>
          <template #action>
            <RouterLink class="btn btn-primary" :to="`/${chain}/block/${head}`">Open the latest block</RouterLink>
          </template>
        </Empty>
      </section>
    </div>

    <div v-else class="cols">
      <section class="panel">
        <Empty icon="mdi:cube-off-outline" :title="`Block #${int(target)} not returned`">
          This {{ edition.noun }}’s node did not return this block. It may no longer hold blocks this old, or the height may be
          mistyped.
          <template #action>
            <form class="jump" @submit.prevent="goTo">
              <input v-model="jump" class="input" type="number" min="1" inputmode="numeric" placeholder="Block height" aria-label="Block height" />
              <button type="submit" class="btn">Open block</button>
            </form>
          </template>
        </Empty>
      </section>
    </div>
  </div>
</template>
