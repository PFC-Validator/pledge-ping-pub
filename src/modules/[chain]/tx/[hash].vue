<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Icon } from '@/plugins/icons';
import { useBlockchain, useFormatter } from '@/stores';
import { readTxDetail, type TransactionDetail } from '@/libs/transaction';
import { useCopy } from '@/composables/useCopy';
import { ago, clock, int, pct } from '@/libs/format';
import JsonTree from '@/components/JsonTree.vue';
import { archiveSource, selectedArchive } from '@/composables/useArchive';
import ArchiveCoverage from '@/components/ArchiveCoverage.vue';
import PageHead from '@/components/PageHead.vue';
import Empty from '@/components/Empty.vue';
import MessageList from '@/components/MessageList.vue';
import EventLog from '@/components/EventLog.vue';
import type { Event } from '@/components/EventLog.vue';
import { edition } from '@/libs/edition';

const props = defineProps(['hash', 'chain']);

const blockchain = useBlockchain();
const format = useFormatter();
const copy = useCopy();

const tx = ref<TransactionDetail | null>(null);
const state = ref<'loading' | 'ready' | 'missing'>('loading');

const archived = ref(false);
watch(() => [props.chain, props.hash, archiveSource.value], async ([chain, hash], _, cleanup) => {
  const controller = new AbortController();
  const { signal } = controller;
  cleanup(() => controller.abort());
  archived.value = false;
  tx.value = null;
  state.value = 'loading';
  if (!/^[0-9a-fA-F]{64}$/.test(hash)) {
    state.value = 'missing';
    return;
  }
  const api = selectedArchive(chain);
  if (api) {
    try {
      const { item, time } = await api.transaction(hash, signal);
      if (signal.aborted) return;
      const read = readTxDetail(item, time, hash);
      if (read) {
        tx.value = read;
        archived.value = true;
        state.value = 'ready';
        return;
      }
    } catch {
      // An unindexed height or a reader outage falls through to the node.
    }
  }
  if (signal.aborted) return;
  try {
    const res = await blockchain.rpc.getTx(hash);
    if (signal.aborted) return;
    if (res?.tx_response) {
      tx.value = res;
      archived.value = false;
    }
  } catch {
    // The node did not return usable transaction bytes.
  }
  if (!signal.aborted) state.value = tx.value ? 'ready' : 'missing';
}, { immediate: true });

/* ---------- what is derived from the transaction ---------- */

const response = computed(() => tx.value?.tx_response);
const ok = computed(() => Number(response.value?.code) === 0);
const gasUsed = computed(() => Number(response.value?.gas_used || 0));
const gasWanted = computed(() => Number(response.value?.gas_wanted || 0));
const gasShare = computed(() => (gasWanted.value ? (gasUsed.value / gasWanted.value) * 100 : null));
const fee = computed(() => format.formatTokens(tx.value?.tx?.auth_info?.fee?.amount, true, '0,0.[00]'));

// An IBC packet's data comes in base64; it is decoded for the list.
const messages = computed(() =>
  (tx.value?.tx?.body?.messages || []).map((message) => {
    const packet = (message as { packet?: { data?: string } }).packet;
    return packet?.data ? { ...message, message: format.base64ToString(packet.data) } : message;
  }) as Record<string, unknown>[],
);

const facts = computed(() => {
  const r = response.value;
  if (!r) return [];
  const rows: { label: string; value: string; mono?: boolean }[] = [
    { label: 'Hash', value: r.txhash, mono: true },
    { label: 'Block', value: r.height, mono: true },
    { label: 'Time', value: `${clock(r.timestamp)} · ${ago(r.timestamp)}` },
    { label: 'Fee', value: fee.value || '—' },
    { label: 'Gas wanted', value: int(gasWanted.value), mono: true },
    { label: 'Gas used', value: int(gasUsed.value), mono: true },
    { label: 'Memo', value: tx.value?.tx?.body?.memo || 'None' },
  ];
  if (!ok.value) rows.push({ label: 'Code', value: `${r.code}${r.codespace ? ` · ${r.codespace}` : ''}`, mono: true });
  return rows;
});

// What the transaction ended with, as the chain recorded it. A transaction that failed carries none.
const events = computed<Event[]>(() =>
  (response.value?.events || []).map((event) => ({
    type: event.type,
    attributes: (event.attributes || []).map((attribute) => ({ key: attribute.key, value: attribute.value || '' })),
  })),
);
</script>

<template>
  <div>
    <PageHead>
      <template #default>
        <span v-if="state === 'ready'" class="status" :class="{ 'status--danger': !ok }">
          <span class="led" :class="{ 'led--danger': !ok }"></span>{{ ok ? 'Success' : 'Failed' }}
        </span>
        <span>Transaction</span>
      </template>
      <template #sub>
        <span v-if="hash" class="hash">
          <span class="mono">{{ hash }}</span>
          <button type="button" class="copy" title="Copy transaction hash" aria-label="Copy transaction hash" @click="copy(hash)">
            <Icon icon="mdi:content-copy" class="text-sm" />
          </button>
        </span>
      </template>
      <template #actions>
        <RouterLink class="btn" :to="`/${chain}/tx`"><Icon icon="mdi:arrow-left" class="text-base" />All transactions</RouterLink>
        <button type="button" class="btn" @click="copy(hash)"><Icon icon="mdi:content-copy" class="text-base" />Copy hash</button>
      </template>
    </PageHead>
    <ArchiveCoverage :chain="chain" :source="state === 'ready' ? (archived ? 'Archive' : 'Live node') : undefined" />

    <div v-if="state === 'loading'" class="cols">
      <section class="panel"><Empty icon="mdi:swap-horizontal" title="Reading the transaction…" /></section>
    </div>

    <template v-else-if="state === 'ready' && response">
      <dl class="readout">
        <div>
          <dt>Block</dt>
          <dd><RouterLink :to="`/${chain}/block/${response.height}`">{{ int(response.height) }}</RouterLink></dd>
        </div>
        <div>
          <dt>Time</dt>
          <dd>{{ ago(response.timestamp) }}</dd>
        </div>
        <div>
          <dt>Fee</dt>
          <dd>{{ fee || '—' }}</dd>
        </div>
        <div>
          <dt>Gas</dt>
          <dd>{{ int(gasUsed) }}<small> of {{ int(gasWanted) }}</small></dd>
        </div>
        <div>
          <dt>Messages</dt>
          <dd>{{ int(messages.length) }}</dd>
        </div>
      </dl>

      <div v-if="!ok" class="banner" role="alert">
        <span class="led led--danger"></span>
        <div class="banner-body">
          <strong>The transaction failed.</strong>
          <p class="mono raw">{{ response.raw_log || `The ${edition.noun} carried no reason for it.` }}</p>
        </div>
      </div>

      <div class="cols cols-2">
        <section class="panel">
          <div class="panel-h"><h2>Messages</h2><span class="meta">{{ messages.length }}</span></div>
          <p v-if="!tx?.whole" class="panel-b muted" role="status">Some messages show only their type because this explorer cannot decode their fields.</p>
          <MessageList v-if="messages.length" :messages="messages" />
          <Empty v-else icon="mdi:swap-horizontal" title="No messages carried" />
          <div v-if="gasShare !== null" class="panel-b" style="border-top: 1px solid var(--hairline)">
            <dl class="kv">
              <dt>Gas</dt>
              <dd>{{ int(gasUsed) }} of {{ int(gasWanted) }} offered · {{ pct(gasShare, 1) }}</dd>
            </dl>
            <div class="scale" role="img" :aria-label="`Gas used ${pct(gasShare, 1)} of the amount offered`" style="margin-top: 10px">
              <i :style="{ width: `${Math.min(gasShare, 100)}%` }"></i>
            </div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-h"><h2>Transaction</h2></div>
          <dl class="kv panel-b">
            <template v-for="row in facts" :key="row.label">
              <dt>{{ row.label }}</dt>
              <dd class="wrap" :class="{ mono: row.mono }">{{ row.value }}</dd>
            </template>
          </dl>
        </section>
      </div>

      <!-- What the chain recorded of the transaction as it ran: the events each message and module emitted. -->
      <div class="cols">
        <section class="panel">
          <div class="panel-h"><h2>Events</h2><span class="meta">{{ int(events.length) }} recorded</span></div>
          <EventLog v-if="events.length" :events="events" />
          <Empty v-else icon="mdi:timeline-text-outline" title="No events recorded">
            <template v-if="!ok">A transaction that failed carries none. What it said as it failed is above.</template>
            <template v-else>This {{ edition.noun }} recorded no event for the transaction.</template>
          </Empty>
        </section>
      </div>

      <div class="cols">
        <section class="panel">
          <div class="panel-h"><h2>Raw</h2></div>
          <div class="panel-b"><JsonTree :data="{ tx: tx?.tx, tx_response: response }" :deep="2" /></div>
        </section>
      </div>
    </template>

    <div v-else class="cols">
      <section class="panel">
        <Empty icon="mdi:swap-horizontal" title="Transaction details unavailable">
          We could not read transaction bytes matching this hash on this {{ edition.noun }}. Check the hash and selected {{ edition.noun }}, or try again later.
          <template #action><RouterLink class="btn btn-primary" :to="`/${chain}/tx`">All transactions</RouterLink></template>
        </Empty>
      </section>
    </div>
  </div>
</template>
