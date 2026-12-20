<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { Icon } from '@/plugins/icons';
import { useBaseStore, useBlockchain } from '@/stores';
import { rowOfResponse, type TxRow } from '@/libs/tx';
import { formatSeconds } from '@/libs/utils';
import { clock, int } from '@/libs/format';
import { PageRequest, type Channel, type ClientState, type Connection, type Pagination } from '@/types';
import PageHead from '@/components/PageHead.vue';
import Empty from '@/components/Empty.vue';
import PaginationBar from '@/components/PaginationBar.vue';
import TxTable from '@/components/TxTable.vue';
import { edition } from '@/libs/edition';

const props = defineProps(['chain', 'connection_id']);

const chainStore = useBlockchain();
const base = useBaseStore();

const id = computed(() => props.connection_id || 'connection-0');
const conn = ref<Connection | null>(null);
const client = ref<{ client_id?: string; client_state?: ClientState } | null>(null);
const channels = ref<Channel[]>([]);
const reading = ref(true);

// Everything on this page is read for one connection. Opening another while this one is still loading abandons
// the earlier read.
let run = 0;
async function load() {
  const mine = ++run;
  conn.value = null;
  client.value = null;
  channels.value = [];
  packets.value = [];
  reading.value = true;
  const results = await Promise.allSettled([
    chainStore.rpc.getIBCConnectionsById(id.value),
    chainStore.rpc.getIBCConnectionsClientState(id.value),
    chainStore.rpc.getIBCChannelsOf(id.value),
  ]);
  if (mine !== run) return;
  conn.value = results[0].status === 'fulfilled' ? results[0].value.connection : null;
  client.value = results[1].status === 'fulfilled' ? results[1].value.identified_client_state : null;
  channels.value = results[2].status === 'fulfilled' ? results[2].value.channels || [] : [];
  reading.value = false;
}

const state = computed(() => client.value?.client_state);
const open = computed(() => !!conn.value?.state?.includes('OPEN'));
const chipOf = (value?: string) =>
  value === 'STATE_OPEN' ? '' : value === 'STATE_CLOSED' ? 'chip--danger' : 'chip--warn';

/* ---------- packets ---------- */

// The transactions that sent or received packets on one channel, a page at a time.
const direction = ref<'Out' | 'In'>('Out');
const active = ref({ channel: '', port: '' });
const packets = ref<TxRow[]>([]);
const packetPage = ref<Pagination | undefined>();
const packetRequest = new PageRequest();
packetRequest.setPageSize(10);
let packetRun = 0;

function loadPackets(channel: string, port: string, way: 'Out' | 'In', p = 1) {
  const mine = ++packetRun;
  direction.value = way;
  active.value = { channel, port };
  packetRequest.setPage(p);
  packets.value = [];
  packetPage.value = undefined;
  const query =
    way === 'Out'
      ? "?order_by=2&events=send_packet.packet_src_channel='{channel}'&events=send_packet.packet_src_port='{port}'"
      : "?order_by=2&events=recv_packet.packet_dst_channel='{channel}'&events=recv_packet.packet_dst_port='{port}'";
  chainStore.rpc
    .getTxs(query, { channel, port }, packetRequest)
    .then((res) => {
      if (mine !== packetRun) return;
      packets.value = (res.tx_responses || []).map(rowOfResponse);
      packetPage.value = res.pagination;
    })
    .catch(() => {
      // The lane's API does not answer this search; the panel says so.
    });
}
const pagePackets = (p: number) => loadPackets(active.value.channel, active.value.port, direction.value, p);

// Last, once everything the loader touches has been declared.
watch(() => props.connection_id, load, { immediate: true });
watch(
  () => [props.chain, chainStore.rpc],
  ([chain], before) => {
    if (!before || chain !== before[0]) load();
  },
);
</script>

<template>
  <div>
    <PageHead>
      <template #default>
        <span class="status" :class="{ 'status--danger': conn && !open }">
          <span class="led" :class="{ 'led--danger': conn && !open }"></span>{{ id }}
        </span>
      </template>
      <template #sub>Between this {{ edition.noun }} and {{ state?.chain_id || 'its counterparty' }}.</template>
      <template #actions>
        <RouterLink class="btn" :to="edition.edition === 'verona' ? '/verona/ibc/connection?view=connections' : `/${chain}/ibc/connection`"><Icon icon="mdi:arrow-left" class="text-base" />All connections</RouterLink>
      </template>
    </PageHead>

    <Empty v-if="!reading && !conn" icon="mdi:link-variant" title="Connection not returned">
      This {{ edition.noun }}’s API did not return {{ id }}. It may not exist on this {{ edition.noun }}, or the {{ edition.noun }} may not be answering.
    </Empty>

    <template v-else>
      <dl class="readout">
        <div>
          <dt>This {{ edition.noun }}</dt>
          <dd>{{ base.latest?.block?.header?.chain_id || '—' }}</dd>
        </div>
        <div>
          <dt>State</dt>
          <dd>{{ conn?.state?.replace('STATE_', '') || '—' }}</dd>
        </div>
        <div>
          <dt>Client</dt>
          <dd>{{ conn?.client_id || '—' }}</dd>
        </div>
        <div>
          <dt>Counterparty</dt>
          <dd>{{ state?.chain_id || '—' }}</dd>
        </div>
        <div>
          <dt>Counterparty connection</dt>
          <dd>{{ conn?.counterparty?.connection_id || '—' }}</dd>
        </div>
        <div>
          <dt>Delay</dt>
          <dd>{{ conn?.delay_period || '0' }}</dd>
        </div>
      </dl>

      <dl v-if="state" class="readout mt-3">
        <div>
          <dt>Client chain</dt>
          <dd>{{ state.chain_id || '—' }}</dd>
        </div>
        <div>
          <dt>Trust level</dt>
          <dd>{{ state.trust_level?.numerator || '—' }}<small v-if="state.trust_level"> of {{ state.trust_level.denominator }}</small></dd>
        </div>
        <div>
          <dt>Trusting period</dt>
          <dd>{{ formatSeconds(state.trusting_period) || '—' }}</dd>
        </div>
        <div>
          <dt>Unbonding period</dt>
          <dd>{{ formatSeconds(state.unbonding_period) || '—' }}</dd>
        </div>
        <div>
          <dt>Max clock drift</dt>
          <dd>{{ formatSeconds(state.max_clock_drift) || '—' }}</dd>
        </div>
      </dl>

      <!-- The client's state fills two even rows: what it trusts, then where it stands and what it allows. -->
      <dl v-if="state" class="readout mt-3">
        <div>
          <dt>Latest height</dt>
          <dd>{{ int(state.latest_height?.revision_height) }}<small v-if="state.latest_height?.revision_number"> rev {{ int(state.latest_height.revision_number) }}</small></dd>
        </div>
        <div>
          <dt>Frozen at</dt>
          <dd>{{ Number(state.frozen_height?.revision_height) ? int(state.frozen_height.revision_height) : 'Not frozen' }}</dd>
        </div>
        <div>
          <dt>Upgrade path</dt>
          <dd class="wrap">{{ state.upgrade_path?.join(', ') || '—' }}</dd>
        </div>
        <div>
          <dt>Expiry update</dt>
          <dd>{{ state.allow_update_after_expiry ? 'Allowed' : 'Not allowed' }}</dd>
        </div>
        <div>
          <dt>Misbehaviour update</dt>
          <dd>{{ state.allow_update_after_misbehaviour ? 'Allowed' : 'Not allowed' }}</dd>
        </div>
      </dl>
      <div v-else-if="!reading" class="cols">
        <section class="panel">
          <div class="panel-h"><h2>Client</h2><span class="meta">{{ client?.client_id || '' }}</span></div>
          <Empty icon="mdi:shield-key-outline" title="Client state not returned">
            This {{ edition.noun }}’s API did not return the state of {{ client?.client_id || 'the client' }} behind this connection.
          </Empty>
        </section>
      </div>

      <div class="cols">
        <section class="panel">
          <div class="panel-h">
            <h2>Channels</h2>
            <span class="meta">{{ reading ? 'Reading…' : `${channels.length} over this connection` }}</span>
          </div>
          <Empty v-if="!reading && !channels.length" icon="mdi:swap-horizontal" title="No channel on this connection" />
          <div v-else-if="channels.length" class="tscroll scroll-y">
            <table class="tbl">
              <thead>
                <tr>
                  <th scope="col">Channel</th>
                  <th scope="col">State</th>
                  <th scope="col">Port</th>
                  <th scope="col">Counterparty</th>
                  <th scope="col">Ordering</th>
                  <th scope="col" class="r">Packets</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="channel in channels" :key="`${channel.port_id}/${channel.channel_id}`">
                  <td><span class="id">{{ channel.channel_id }}</span></td>
                  <td><span class="chip" :class="chipOf(channel.state)">{{ channel.state?.replace('STATE_', '') }}</span></td>
                  <td><span class="mono hash"><span>{{ channel.port_id }}</span></span></td>
                  <td>
                    <span class="mono">{{ channel.counterparty?.port_id }}</span>
                    <span class="dim"> · {{ channel.counterparty?.channel_id || '—' }}</span>
                  </td>
                  <td class="muted">{{ channel.ordering?.replace('ORDER_', '').toLowerCase() }}</td>
                  <td class="r">
                    <span class="inline-flex gap-1">
                      <button type="button" class="btn btn-xs" @click="loadPackets(channel.channel_id, channel.port_id, 'Out')">Sent</button>
                      <button type="button" class="btn btn-xs" @click="loadPackets(channel.channel_id, channel.port_id, 'In')">Received</button>
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div class="cols">
        <section class="panel">
          <div class="panel-h">
            <h2>Packets</h2>
            <span class="meta">
              <template v-if="active.channel">{{ direction === 'Out' ? 'sent on' : 'received on' }} {{ active.channel }} · {{ active.port }}</template>
            </span>
          </div>
          <Empty v-if="!packets.length" icon="mdi:package-down" :title="active.channel ? 'No packets returned' : 'Choose a channel'">
            <template v-if="active.channel">This {{ edition.noun }}’s API has returned no packet for that channel and direction.</template>
            <template v-else>The packets a channel sent or received are listed when one of its channels is asked.</template>
          </Empty>
          <div v-else class="tscroll"><TxTable :rows="packets" :chain="chain" /></div>
          <PaginationBar
            v-if="packetPage?.total && Number(packetPage.total) > packetRequest.limit"
            :total="packetPage.total"
            :limit="packetRequest.limit"
            :callback="pagePackets"
          />
        </section>
      </div>
    </template>
  </div>
</template>
