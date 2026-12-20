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
const feed = ref('');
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
    const local = data.feeds?.find(
      (f: { chain: string }) => f.chain === props.chain
    );
    if (local)
      feed.value = [
        local.name,
        local.status,
        local.height && '#' + local.height.toLocaleString('en-US'),
        local.gaps && local.gaps + ' gaps',
      ]
        .filter(Boolean)
        .join(' · ');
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
      data.truncated || data.discovery_truncated
        ? 'Some paths were omitted from this report.'
        : '',
      Date.now() - data.generated_ms > 600000
        ? 'These metrics are over ten minutes old.'
        : '',
    ]
      .filter(Boolean)
      .join(' ');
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
      <span v-if="feed" class="meta">{{ feed }}</span>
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
        <div v-else class="tscroll">
          <table class="tbl">
            <thead>
              <tr>
                <th>Route</th>
                <th>Coverage</th>
                <th class="r">Sent</th>
                <th class="r">Timeouts</th>
                <th class="r">Samples</th>
                <th>Median</th>
                <th>95th percentile</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(p, i) in paths" :key="i">
                <td data-label="Route">
                  {{ p.source }} · {{ p.source_channel }} →
                  {{ p.destination }} · {{ p.destination_channel }}
                </td>
                <td data-label="Coverage">
                  {{ p.coverage }}
                  {{
                    p.coverage === 'partial' ? p.observed_on?.join(', ') : ''
                  }}
                </td>
                <td data-label="Sent" class="r">
                  {{ p.coverage === 'full' || p.sent ? (p.sent ?? '—') : '—' }}
                </td>
                <td data-label="Timeouts" class="r">
                  {{
                    p.coverage === 'full' || p.timeouts
                      ? (p.timeouts ?? '—')
                      : '—'
                  }}
                </td>
                <td data-label="Samples" class="r">
                  {{ p.roundtrip?.samples || '—' }}
                </td>
                <td data-label="Median">
                  {{ p.roundtrip?.samples ? seconds(p.roundtrip.p50_ms) : '—' }}
                </td>
                <td data-label="95th percentile">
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
@media (max-width: 700px) {
  .tbl thead {
    position: absolute;
    clip-path: inset(50%);
  }
  .tbl,
  .tbl tbody {
    display: block;
  }
  .tbl tbody tr {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    padding: 14px 0;
    border-bottom: 1px solid hsl(var(--line));
  }
  .tbl tbody td {
    padding: 0;
    border: 0;
    text-align: left;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .tbl tbody td:first-child {
    grid-column: 1 / -1;
    font-weight: 600;
  }
  .tbl tbody td:not(:first-child)::before {
    display: block;
    content: attr(data-label);
    color: hsl(var(--text-3));
    font-size: var(--fs-11);
  }
}
</style>
