<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useBlockchain, useDashboard } from '@/stores';
import PageHead from '@/components/PageHead.vue';
import Empty from '@/components/Empty.vue';
import { edition } from '@/libs/edition';

// An address that is no page. The first part of the path may still name a chain, and then that chain's shell is
// shown, with its tabs, so the way back is one click.
const route = useRoute();
const blockchain = useBlockchain();
const dashboard = useDashboard();
const first = computed(() => route.path.split('/').filter(Boolean)[0] || '');
const chain = computed(() =>
  Object.keys(dashboard.chains).find((name) => name.toLowerCase() === first.value.toLowerCase()),
);
if (chain.value && chain.value !== blockchain.chainName) void blockchain.setCurrent(chain.value);
</script>

<template>
  <div>
    <PageHead>
      <template #default>Not on this {{ edition.noun }}</template>
      <template #sub><span class="mono">{{ route.path }}</span></template>
    </PageHead>
    <div class="cols">
      <section class="panel">
        <Empty icon="mdi:magnify-remove-outline" title="Page not found">
          It may belong to another {{ edition.noun }}, or it may not exist yet.
          <template #action
            ><RouterLink class="btn btn-primary" to="/">{{
              edition.lineage ? 'Back to the lineage view' : 'Back to the overview'
            }}</RouterLink></template
          >
        </Empty>
      </section>
    </div>
  </div>
</template>

<route lang="yaml">
meta:
  action: read
  subject: Auth
</route>
