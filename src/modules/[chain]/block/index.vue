<script lang="ts" setup>
import { computed } from 'vue';
import { Icon } from '@/plugins/icons';
import { useBaseStore } from '@/stores';
import { useSearch } from '@/stores/useSearch';
import { int } from '@/libs/format';
import ArchiveCoverage from '@/components/ArchiveCoverage.vue';
import PageHead from '@/components/PageHead.vue';
import BlocksTable from '@/components/BlocksTable.vue';
import Empty from '@/components/Empty.vue';
import { edition } from '@/libs/edition';

const props = defineProps(['chain']);

const base = useBaseStore();
const search = useSearch();

const head = computed(() => base.latest?.block?.header?.height || '');
// The latest blocks, newest first. The app keeps the most recent fifty.
const blocks = computed(() => [...base.recents].filter((b) => b.block?.header?.height).reverse());
const shown = computed(() => blocks.value.slice(0, 18));
const txs = (count: number) => blocks.value.slice(0, count).reduce((sum, b) => sum + (b.block?.data?.txs?.length || 0), 0);

// Transactions in each of the latest blocks, oldest first, for the chart.
const chart = computed(() => {
  const values = blocks.value.slice(0, 48).reverse().map((b) => b.block?.data?.txs?.length || 0);
  const max = Math.max(1, ...values);
  const slot = 480 / Math.max(values.length, 1);
  return {
    values,
    bars: values.map((value, i) => ({
      x: (i * slot).toFixed(1),
      y: (56 - (value ? 4 + (value / max) * 52 : 2)).toFixed(1),
      width: Math.max(2, Math.min(10, slot - 2)).toFixed(1),
      height: value ? (4 + (value / max) * 52).toFixed(1) : '2',
      value,
    })),
  };
});

// The mean time between blocks, once the app has seen two of them.
const seconds = computed(() =>
  base.earliest?.block?.header?.height && base.earliest.block.header.height !== head.value ? base.blocktime / 1000 : null,
);
const sub = computed(() =>
  seconds.value
    ? `Blocks arrive about every ${seconds.value.toFixed(1)} seconds on this ${edition.noun}. Open any block by its height through search.`
    : `The latest blocks on this ${edition.noun}. Open any block by its height through search.`,
);
</script>

<route>
    {
    meta: {
        i18n: 'blocks',
        order: 5
    }
    }
  </route>

<template>
  <div>
    <PageHead page="Blocks" :sub="sub">
      <template #actions>
        <button type="button" class="btn" @click="search.show()">
          <Icon icon="mdi:magnify" class="text-base" />Search
        </button>
      </template>
    </PageHead>
    <ArchiveCoverage :chain="chain" />

    <div class="cols">
      <section class="panel">
        <div class="panel-h">
          <h2>Latest blocks</h2>
          <RouterLink v-if="head" class="meta id" :to="`/${chain}/block/${head}`">#{{ int(head) }}</RouterLink>
        </div>

        <Empty v-if="!shown.length" icon="mdi:cube-outline" title="No block seen yet">
          This {{ edition.noun }}’s node has not returned a block. Nothing here is live until it answers.
        </Empty>

        <template v-else>
          <div class="pad-spark">
            <svg class="spark" viewBox="0 0 480 56" preserveAspectRatio="none" role="img" :aria-label="`Transactions in each of the latest ${chart.values.length} blocks: ${txs(chart.values.length)} in all`">
              <rect
                v-for="(bar, i) in chart.bars"
                :key="i"
                class="spark-bar"
                :class="{ 'spark-bar--none': !bar.value }"
                :x="bar.x"
                :y="bar.y"
                :width="bar.width"
                :height="bar.height"
              />
            </svg>
            <p class="hint hint--t">
              Transactions per block, last {{ chart.values.length }} blocks<template v-if="chart.values.length"> · {{ txs(chart.values.length) }} in all</template>
            </p>
          </div>
          <div class="tscroll" style="border-top: 1px solid var(--hairline)">
            <BlocksTable :blocks="shown" :chain="chain" />
          </div>
          <div class="panel-f">
            <span>Showing the latest {{ shown.length }} of {{ blocks.length }} blocks this explorer has seen</span>
          </div>
        </template>
      </section>
    </div>
  </div>
</template>
