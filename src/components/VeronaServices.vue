<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { int } from '@/libs/format';
import { archiveRange, packets, rpcHead } from '@/libs/verona';

const archive = ref<Awaited<ReturnType<typeof archiveRange>> | null>();
const rpc = ref<Awaited<ReturnType<typeof rpcHead>> | null>();
const ibc = ref<Awaited<ReturnType<typeof packets>> | null>();
const controller = new AbortController();
const { signal } = controller;
let timer: ReturnType<typeof setInterval>;

function refresh() {
  archiveRange(signal).then(
    (value) => (archive.value = value),
    () => (archive.value = null)
  );
  rpcHead(signal).then(
    (value) => (rpc.value = value),
    () => (rpc.value = null)
  );
  packets(signal).then(
    (value) => (ibc.value = value),
    () => (ibc.value = null)
  );
}

onMounted(() => {
  refresh();
  timer = setInterval(refresh, 30000);
});
onUnmounted(() => {
  clearInterval(timer);
  controller.abort();
});
</script>

<template>
  <section class="panel">
    <div class="panel-h">
      <h2>Network services</h2>
      <RouterLink to="/verona/insights">Network insights →</RouterLink>
      <RouterLink to="/verona/ibc/connection">IBC connections</RouterLink>
    </div>
    <div class="services panel-b">
      <div>
        <a class="underline" href="/rpc/status">{{ rpc?.backup ? 'Burnt RPC · fallback' : 'PFC RPC' }}</a>
        <p v-if="rpc" class="num">
          {{ rpc.syncing ? 'Syncing' : 'Block' }} · #{{ int(rpc.height) }}
        </p>
        <p v-else>{{ rpc === null ? 'Unavailable' : 'Reading…' }}</p>
      </div>
      <div>
        <details>
          <summary class="underline">GraphQL archive</summary>
          <code>POST /graphql</code>
          <p class="mono">{archive{chainId firstHeight lastHeight}}</p>
        </details>
        <p v-if="archive" class="num">
          #{{ int(archive.first) }} – #{{ int(archive.last) }}
        </p>
        <p v-else>{{ archive === null ? 'Unavailable' : 'Reading…' }}</p>
      </div>
      <div>
        <a class="underline" href="/ibc/observations">Recent IBC events</a>
        <template v-if="ibc">
          <p v-if="!ibc.events.length">No events in the current window.</p>
          <p
            v-for="(event, index) in ibc.events.slice(-3).reverse()"
            :key="index"
          >
            {{ event.src.chain }} → {{ event.dst.chain }} ·
            {{ event.kind.replaceAll('_', ' ') }}
            <RouterLink class="num" :to="'/verona/block/' + event.height"
              >#{{ int(event.height) }}</RouterLink
            >
          </p>
          <p
            class="t-warn"
            v-if="
              ibc.missing_blocks || ibc.rejected_blocks || ibc.evicted_events
            "
          >
            Partial coverage · {{ int(ibc.missing_blocks) }} missing blocks ·
            {{ int(ibc.rejected_blocks) }} rejected ·
            {{ int(ibc.evicted_events) }} evicted events
          </p>
        </template>
        <p v-else>{{ ibc === null ? 'Unavailable' : 'Reading…' }}</p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.services {
  display: grid;
  grid-template-columns: 1fr 1.4fr 2.5fr;
  gap: 1rem;
  overflow-wrap: anywhere;
}
summary {
  cursor: pointer;
}
@media (max-width: 800px) {
  .services {
    grid-template-columns: 1fr;
  }
}
</style>
