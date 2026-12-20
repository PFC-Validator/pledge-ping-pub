<script lang="ts" setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useBlockchain } from '@/stores';
import { int } from '@/libs/format';
import { PageRequest, type Channel, type Connection, type Pagination } from '@/types';
import PageHead from '@/components/PageHead.vue';
import RelayMetrics from '@/components/RelayMetrics.vue';
import Empty from '@/components/Empty.vue';
import PaginationBar from '@/components/PaginationBar.vue';
import { edition } from '@/libs/edition';

const VeronaRoutes = import.meta.env.VITE_EDITION === 'verona'
  ? defineAsyncComponent(() => import('@/components/VeronaRoutes.vue'))
  : undefined;
const props = defineProps(['chain']);

const chainStore = useBlockchain();
const route = useRoute();

// A connection opened from here has a page of its own, shown in place of the lists.
const detail = computed(() => !!route.params.connection_id);

// The two lists the lane keeps of its IBC traffic: its connections, and the channels that run over them.
const dashboard = computed(() => edition.edition === 'verona' && route.query.view !== 'connections');
const sub = edition.rehearsal
  ? 'This testnet’s initial snapshot included IBC connections and channels.'
  : 'Connections and channels as the chain keeps them, and what has passed over each.';
type View = 'connections' | 'channels';
const view = ref<View>('connections');
const reading = ref(true);
const connections = ref<Connection[]>([]);
const channels = ref<Channel[]>([]);
const page = ref<Pagination | undefined>();
const pageRequest = new PageRequest();

const rows = computed(() => (view.value === 'connections' ? connections.value : channels.value));

async function pageload(p: number) {
  const which = view.value;
  const chain = props.chain;
  pageRequest.setPage(p);
  reading.value = true;
  // Another list, or another lane, opened while this one was being read, leaves it unread.
  const gone = () => chain !== props.chain || which !== view.value;
  try {
    if (which === 'connections') {
      const res = await chainStore.rpc.getIBCConnections(pageRequest);
      if (gone()) return;
      connections.value = res.connections || [];
      page.value = res.pagination;
    } else {
      const res = await chainStore.rpc.getIBCChannels(pageRequest);
      if (gone()) return;
      channels.value = res.channels || [];
      page.value = res.pagination;
    }
  } catch (error) {
    if (!gone()) {
      if (which === 'connections') connections.value = [];
      else channels.value = [];
    }
  } finally {
    if (chain === props.chain && which === view.value) reading.value = false;
  }
}
watch(
  [() => props.chain, detail, dashboard],
  () => {
    connections.value = [];
    channels.value = [];
    page.value = undefined;
    if (!detail.value && !dashboard.value) pageload(1);
  },
  { immediate: true },
);

const show = (which: View) => {
  if (which === view.value) return;
  view.value = which;
  pageload(1);
};

// A state as a chip: open, being opened, or closed.
const kind = (state?: string) => (state?.includes('OPEN') && !state?.includes('TRY') ? '' : state?.includes('CLOSED') ? 'chip--danger' : 'chip--warn');
const plain = (state?: string) => state?.replace('STATE_', '') || '—';
const connectionOf = (channel: Channel) => channel.connection_hops?.[0] || '';
</script>

<route>
  {
    meta: {
      i18n: 'ibc',
      order: 9
    }
  }
</route>

<template>
  <div>
    <PageHead
      v-if="!detail"
      page="IBC"
      :sub="dashboard ? 'Packet activity across Verona and its counterparties' : sub"
    >
      <template v-if="edition.edition === 'phoenix'" #actions>
        <RouterLink class="btn" :to="{ query: route.query.view === 'relays' ? {} : {view: 'relays'} }">
          {{ route.query.view === 'relays' ? 'Connections and channels' : 'Relay metrics · 24h' }}
        </RouterLink>
      </template>
      <template v-else-if="edition.edition === 'verona'" #actions>
        <RouterLink class="btn" :to="{ query: dashboard ? {view:'connections'} : {} }">
          {{ dashboard ? 'Connections and channels' : 'IBC dashboard' }}
        </RouterLink>
      </template>
    </PageHead>

    <VeronaRoutes v-if="!detail && dashboard" />
    <RelayMetrics v-else-if="!detail && edition.edition === 'phoenix' && route.query.view === 'relays'" chain="phoenix-1" />
    <div v-else-if="!detail" class="cols">
      <section class="panel">
        <div class="panel-h">
          <h2>{{ view === 'connections' ? 'Connections' : 'Channels' }}</h2>
          <div class="seg" role="group" aria-label="IBC lists">
            <button type="button" :aria-pressed="view === 'connections'" @click="show('connections')">Connections</button>
            <button type="button" :aria-pressed="view === 'channels'" @click="show('channels')">Channels</button>
          </div>
        </div>

        <Empty
          v-if="!reading && !rows.length"
          icon="mdi:link-variant"
          :title="view === 'connections' ? 'Connections not returned' : 'Channels not returned'"
        >
          This {{ edition.noun }}’s nodes and its API have not returned its {{ view }}. Nothing here is live until one of them does.
        </Empty>

        <div v-else-if="rows.length && view === 'connections'" class="tscroll">
          <table class="tbl">
            <thead>
              <tr>
                <th scope="col">Connection</th>
                <th scope="col">Client</th>
                <th scope="col">State</th>
                <th scope="col">Counterparty</th>
                <th scope="col" class="r">Delay</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="connection in connections" :key="connection.id">
                <td>
                  <RouterLink class="id" :to="`/${chain}/ibc/connection/${connection.id}`">{{ connection.id }}</RouterLink>
                </td>
                <td class="mono">{{ connection.client_id }}</td>
                <td><span class="chip" :class="kind(connection.state)">{{ plain(connection.state) }}</span></td>
                <td class="mono">
                  {{ connection.counterparty?.client_id }} · <span class="dim">{{ connection.counterparty?.connection_id || '—' }}</span>
                </td>
                <td class="r num">{{ int(connection.delay_period) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-else-if="rows.length" class="tscroll">
          <table class="tbl">
            <thead>
              <tr>
                <th scope="col">Channel</th>
                <th scope="col">State</th>
                <th scope="col">Connection</th>
                <th scope="col">Port</th>
                <th scope="col">Counterparty</th>
                <th scope="col">Ordering</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="channel in channels" :key="`${channel.port_id}/${channel.channel_id}`">
                <td><span class="id">{{ channel.channel_id }}</span></td>
                <td><span class="chip" :class="kind(channel.state)">{{ plain(channel.state) }}</span></td>
                <td>
                  <RouterLink v-if="connectionOf(channel)" class="id" :to="`/${chain}/ibc/connection/${connectionOf(channel)}`">{{ channel.connection_hops?.join(', ') }}</RouterLink>
                  <span v-else class="dim">—</span>
                </td>
                <td><span class="mono hash"><span>{{ channel.port_id }}</span></span></td>
                <td class="mono">{{ channel.counterparty?.port_id }} · {{ channel.counterparty?.channel_id || '—' }}</td>
                <td class="muted">{{ channel.ordering?.replace('ORDER_', '').toLowerCase() }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="page?.total && Number(page.total) > pageRequest.limit" class="panel-f">
          <span>
            Page {{ (pageRequest.offset || 0) / pageRequest.limit + 1 }}<span class="dim"> · {{ int(page.total) }} {{ view }} in all</span>
          </span>
          <PaginationBar :total="page.total" :limit="pageRequest.limit" :callback="pageload" />
        </div>
      </section>
    </div>

    <RouterView />
  </div>
</template>
