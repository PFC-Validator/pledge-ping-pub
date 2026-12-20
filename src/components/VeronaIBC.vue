<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useBlockchain } from '@/stores';
import { peers, type Packet, type summarize } from '@/libs/veronaActivity';
import { lcd, short, units } from '@/libs/veronaReader';
const props = defineProps<{
  packets: Packet[];
  ready: boolean;
  relayers: ReturnType<typeof summarize>['relayers'];
}>();
const chain = useBlockchain();
const commitments = ref<
  Record<string, { count: number; more: boolean; height: string; sequences: string[] } | null>
>({});
const filter = ref('');
const channels = computed(() => [...new Set([...Object.keys(peers), ...props.packets.map((p) => p.channel)])]);
watch(
  () => chain.endpoint?.address,
  async (api, _, cleanup) => {
    if (!api) return;
    const c = new AbortController();
    cleanup(() => c.abort());
    commitments.value = {};
    for (const ch of Object.keys(peers)) {
      if (c.signal.aborted) return;
      try {
        const data = await lcd(
          api,
          '/ibc/core/channel/v1/channels/' + ch + '/ports/transfer/packet_commitments?pagination.limit=100',
          c.signal
        );
        if (!c.signal.aborted)
          commitments.value[ch] = {
            count: data.commitments.length,
            more: !!data.pagination.next_key,
            height: data.height.revision_height,
            sequences: data.commitments.map((p: { sequence: string }) => p.sequence),
          };
      } catch {
        if (!c.signal.aborted) commitments.value[ch] = null;
      }
    }
  },
  { immediate: true }
);
const label = (kind: string) =>
  ({
    send_packet: 'Sent',
    recv_packet: 'Received',
    acknowledge_packet: 'Acknowledged',
    timeout_packet: 'Timed out',
  })[kind] || kind;
function volume(events: Packet[], kind: string) {
  const amounts = new Map<string, bigint>();
  for (const p of events)
    if (p.kind === kind && p.amount) amounts.set(p.denom, (amounts.get(p.denom) || 0n) + BigInt(p.amount));
  return (
    [...amounts]
      .map(([denom, n]) => (denom === 'uxion' ? units(n) + ' VERONA' : n.toString() + ' ' + denom))
      .join(' · ') || '—'
  );
}
const routes = computed(() =>
  channels.value.map((channel) => {
    const list = props.packets.filter((p) => p.channel === channel);
    const elapsed = list.flatMap((p) => (p.seconds === undefined ? [] : [p.seconds]));
    const peer = peers[channel];
    return {
      channel,
      name: peer && list.every((p) => p.remote === peer[1]) ? peer[0] : 'Unmapped',
      sent: list.filter((p) => p.kind === 'send_packet').length,
      received: list.filter((p) => p.kind === 'recv_packet').length,
      out: volume(list, 'send_packet'),
      incoming: volume(list, 'recv_packet'),
      acks: elapsed.length,
      average: elapsed.length ? (elapsed.reduce((a, b) => a + b, 0) / elapsed.length).toFixed(1) + 's' : '—',
    };
  })
);
const shown = computed(() => props.packets.filter((p) => !filter.value || p.channel === filter.value));
</script>
<template>
  <div class="cols">
    <section class="panel">
      <div class="panel-h">
        <h2>Transfer channels</h2>
        <RouterLink to="/verona/ibc/connection?view=connections">All connections</RouterLink>
      </div>
      <div class="tscroll">
        <table class="tbl">
          <thead>
            <tr>
              <th>Counterparty</th>
              <th>Local channel</th>
              <th>Outstanding now</th>
              <th>Sent</th>
              <th>Received</th>
              <th>Mean ack time</th>
              <th>Outbound amount</th>
              <th>Inbound amount</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in routes" :key="r.channel">
              <td>{{ r.name }}</td>
              <td>
                <button
                  class="underline"
                  :aria-pressed="filter === r.channel"
                  @click="filter = filter === r.channel ? '' : r.channel"
                >
                  {{ r.channel }}
                </button>
              </td>
              <td>
                <template v-if="commitments[r.channel]"
                  ><details v-if="commitments[r.channel]?.count">
                    <summary>
                      {{ commitments[r.channel]?.count }}{{ commitments[r.channel]?.more ? '+' : '' }}
                    </summary>
                    Sequences {{ commitments[r.channel]?.sequences.join(', ') }}
                  </details>
                  <span v-else>0</span><span class="dim"> · #{{ commitments[r.channel]?.height }}</span></template
                ><template v-else>{{
                  commitments[r.channel] === null ? 'Unavailable' : peers[r.channel] ? 'Reading…' : '—'
                }}</template>
              </td>
              <td>{{ ready ? r.sent : '—' }}</td>
              <td>{{ ready ? r.received : '—' }}</td>
              <td>
                {{ r.average }}
                <span v-if="r.acks" class="dim">({{ r.acks }} {{ r.acks === 1 ? 'pair' : 'pairs' }})</span>
              </td>
              <td>{{ r.out }}</td>
              <td>{{ r.incoming }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="panel-b muted">
        Outstanding packets come from live transfer commitments. Other columns use archived events. Latency pairs
        local sends with acknowledgements by channel and sequence. Amounts use packet denominations and omit
        unreadable amounts.
      </p>
    </section>
    <template v-if="ready">
      <section class="panel">
        <div class="panel-h">
          <h2>Relayers</h2>
          <span class="meta">Successful packet messages · all channels</span>
        </div>
        <div v-if="relayers.length" class="tscroll">
          <table class="tbl">
            <thead>
              <tr>
                <th>Relayer</th>
                <th>Receives</th>
                <th>Acknowledgements</th>
                <th>Timeouts submitted</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="[addr, r] in relayers" :key="addr">
                <td>
                  <RouterLink :to="'/verona/account/' + addr" :title="addr">{{ short(addr) }}</RouterLink>
                </td>
                <td>{{ r.received }}</td>
                <td>{{ r.acks }}</td>
                <td>{{ r.timeouts }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="panel-b">No relayer could be matched to a packet message.</p>
      </section>
      <section class="panel">
        <div class="panel-h">
          <h2>Packet history · {{ filter || 'All channels' }}</h2>
          <button v-if="filter" class="underline" @click="filter = ''">Clear filter</button>
        </div>
        <div v-if="shown.length" class="tscroll scroll-y">
          <table class="tbl">
            <thead>
              <tr>
                <th>Event</th>
                <th>Local / remote</th>
                <th>Sequence</th>
                <th>Relayer</th>
                <th>Ack time</th>
                <th>Transaction</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(p, i) in shown" :key="i">
                <td>{{ label(p.kind) }}</td>
                <td>{{ p.channel }} / {{ p.remote }}</td>
                <td>{{ p.seq }}</td>
                <td>{{ short(p.relayer) }}</td>
                <td>{{ p.seconds == null ? '—' : p.seconds.toFixed(1) + 's' }}</td>
                <td>
                  <RouterLink :to="'/verona/tx/' + p.hash">{{ short(p.hash) }}</RouterLink>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="panel-b">No packet events in this selection.</p>
      </section>
    </template>
  </div>
</template>
