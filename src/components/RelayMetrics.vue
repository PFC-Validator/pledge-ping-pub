<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue';
type Path = {
  source: string;
  destination: string;
  source_channel: string;
  destination_channel: string;
  coverage: string;
  observed_on?: string[];
  roundtrip?: { samples: number; p50_ms: number; p95_ms: number };
  sent: number;
  timeouts: number;
};
const props = defineProps<{ chain: string }>();
const paths = ref<Path[]>([]);
const stamp = ref('');
const warning = ref('');
const failed = ref(false);
const controller = new AbortController();
onUnmounted(() => controller.abort());
onMounted(async () => {
  try {
    const r = await fetch('/ibc/stats', {
      credentials: 'omit',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
    });
    if (!r.ok) throw Error();
    const data = await r.json();
    if (data.storage_error || data.window_ms !== 86400000) throw Error();
    paths.value = [...(data.paths || []), ...(data.discovered || [])]
      .filter((p) => p.source === props.chain || p.destination === props.chain)
      .sort(
        (a, b) => (b.roundtrip?.samples || 0) - (a.roundtrip?.samples || 0)
      );
    stamp.value = new Date(data.generated_ms)
      .toISOString()
      .slice(0, 16)
      .replace('T', ' ');
    warning.value = [
      data.truncated || data.discovery_truncated ? 'Some paths were omitted from this report.' : '',
      Date.now() - data.generated_ms > 600000 ? 'These metrics are over ten minutes old.' : '',
    ].filter(Boolean).join(' ');
  } catch {
    failed.value = true;
  }
});
const seconds = (ms: number) =>
  Number.isFinite(ms) ? (ms / 1000).toFixed(2) + ' s' : '—';
</script>
<template>
  <section class="panel">
    <div class="panel-h">
      <h2>Packet round trips · 24h</h2>
      <a href="https://ibc.pfc.zone/">PFC IBC ↗</a>
    </div>
    <div class="panel-b">
      <p v-if="failed">IBC metrics unavailable.</p>
      <p v-else-if="!stamp">Reading relay observations…</p>
      <template v-else>
        <p class="muted">
          Through {{ stamp }} UTC · Partial paths show only what the listed
          chains observed.
        </p>
        <p v-if="warning" class="t-warn">{{ warning }}</p>
        <p v-if="!paths.length">No paths reported for {{ chain }}.</p>
        <div v-else class="overflow-x-auto">
          <table class="w-full text-left">
            <thead>
              <tr>
                <th>Route</th>
                <th>Coverage</th>
                <th>Samples</th>
                <th>Median</th>
                <th>95th percentile</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(p, i) in paths" :key="i">
                <td>
                  {{ p.source }} · {{ p.source_channel }} →
                  {{ p.destination }} · {{ p.destination_channel }}
                </td>
                <td>{{ p.coverage }} {{ p.observed_on?.join(', ') }}</td>
                <td>{{ p.roundtrip?.samples || '—' }}</td>
                <td>
                  {{ p.roundtrip?.samples ? seconds(p.roundtrip.p50_ms) : '—' }}
                </td>
                <td>
                  {{ p.roundtrip?.samples ? seconds(p.roundtrip.p95_ms) : '—' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </div>
  </section>
</template>
<style scoped>
th,
td {
  padding: 0.7rem 0.75rem 0.7rem 0;
  border-bottom: 1px solid hsl(var(--line));
  white-space: nowrap;
}
</style>
