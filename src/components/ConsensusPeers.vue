<script setup lang="ts">
import { computed } from 'vue';
import { comparePositions, stepName, type PeerPosition, type PeerSnapshot } from '@/libs/consensus';
import { ago, clock, int } from '@/libs/format';
import ThresholdBar from '@/components/ThresholdBar.vue';

const props = defineProps<{
  source: string;
  report: PeerSnapshot | null;
  names: Record<string, string>;
  updated: number;
  unavailable: boolean;
}>();

const groups = computed(() => {
  if (!props.report) return [];
  const groups = new Map<string, PeerPosition[]>();
  for (const peer of props.report.peers) {
    const key = peer.height + '/' + peer.round;
    const members = groups.get(key) || [];
    members.push(peer);
    groups.set(key, members);
  }
  return [...groups].map(([key, members]) => ({
    key,
    members: members.sort((a, b) => comparePositions(b, a) || label(a.id).localeCompare(label(b.id))),
    height: members[0].height,
    round: members[0].round,
  })).sort((a, b) => b.height - a.height || b.round - a.round);
});

const label = (id: string) => props.names[id] || id.slice(0, 12);
</script>

<template>
  <section class="panel">
    <div class="panel-h peer-heading">
      <h2>Peer positions</h2>
      <span v-if="updated" class="meta" :title="clock(updated)">{{ unavailable ? 'Last reading' : 'Read' }} {{ ago(updated) }}</span>
    </div>
    <template v-if="report">
      <p class="peer-caption">
        Observer <strong>{{ source }}</strong> · <span class="num">#{{ int(report.local.height) }} / {{ int(report.local.round) }}</span>
        · {{ stepName(report.local.step) }} · {{ int(report.peers.length) }} peers
      </p>
      <div v-if="groups.length" class="peer-groups">
        <details v-for="{ key, height, round, members } in groups" :key="key" class="peer-group" :open="groups.length === 1">
          <summary>
            <span class="peer-group-name">
              <span class="num">#{{ int(height) }}</span>
              <span>Round {{ int(round) }}</span>
              <span v-if="height === report.local.height && round === report.local.round" class="t-live">Local</span>
            </span>
            <span class="peer-distribution">
              <ThresholdBar :value="members.length / report.peers.length * 100" />
              <span class="num">{{ int(members.length) }}</span>
            </span>
            <span class="peer-preview">{{ members.slice(0, 3).map((peer) => label(peer.id)).join(' · ') }}<template v-if="members.length > 3"> +{{ members.length - 3 }}</template></span>
          </summary>
          <ul class="peer-list" aria-label="Nodes and observed steps">
            <li v-for="peer in members" :key="peer.id">
              <span :title="peer.id">{{ label(peer.id) }} <small v-if="names[peer.id]" class="mono dim">{{ peer.id.slice(0, 12) }}</small></span>
              <span class="num">{{ stepName(peer.step) }}</span>
            </li>
          </ul>
        </details>
      </div>
      <p v-else class="note panel-b">The observer returned no peer positions.</p>
    </template>
    <p v-else class="note panel-b">{{ unavailable ? 'The RPC did not return peer positions.' : 'Reading peer positions…' }}</p>
  </section>
</template>

<style scoped>
.peer-heading {
  flex-wrap: wrap;
}
.peer-caption {
  padding: 8px 14px;
  color: hsl(var(--text-2));
  overflow-wrap: anywhere;
}
.peer-groups { max-height: 17rem; overflow: auto; }
.peer-preview {
  font-size: var(--fs-12);
  color: hsl(var(--text-2));
  overflow-wrap: anywhere;
  padding: 4px 0 0 16px;
}
.peer-group[open] .peer-preview { display: none; }
.peer-group:not([open]) .peer-preview { display: block; }
.peer-group {
  border-top: 1px solid var(--hairline);
}
.peer-group summary {
  padding: 8px 14px;
  cursor: pointer;
}
.peer-group-name {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 3px 8px;
}
.peer-group-name .t-live {
  font-size: var(--fs-12);
}
.peer-distribution {
  display: inline-grid;
  grid-template-columns: minmax(0, 1fr) 3ch;
  gap: 8px;
  align-items: center;
  width: 28%;
  float: right;
}
.peer-list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0 18px;
  padding: 0 14px 8px;
}
.peer-list li {
  display: flex;
  justify-content: space-between;
  gap: 6px 12px;
  padding: 5px 0;
  border-top: 1px solid var(--hairline);
}
.peer-list li > :first-child {
  min-width: 0;
  overflow-wrap: anywhere;
}
.peer-list li > :last-child {
  text-align: right;
}
@media (max-width: 420px) {
  .peer-distribution {
    display: grid;
    float: none;
    width: auto;
    margin-top: 5px;
    padding-left: 14px;
  }
}
</style>
