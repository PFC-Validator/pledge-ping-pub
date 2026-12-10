<script lang="ts" setup>
import { computed } from 'vue';
import { Icon } from '@iconify/vue';
import { useBaseStore } from '@/stores';
import { useSearch } from '@/stores/useSearch';
import { rowOfDecoded } from '@/libs/tx';
import { int } from '@/libs/format';
import PageHead from '@/components/PageHead.vue';
import TxTable from '@/components/TxTable.vue';
import Empty from '@/components/Empty.vue';

const props = defineProps(['chain']);

const base = useBaseStore();
const search = useSearch();

// The transactions of the latest blocks the app has seen, decoded out of the blocks themselves.
const rows = computed(() => [...base.txsInRecents].map((item) => rowOfDecoded(item.height, item.hash, item.tx)));
const seen = computed(() => base.recents.filter((b) => b.block?.header?.height).length);
</script>

<route>
    {
    meta: {
        i18n: 'tx',
        order: 5
    }
    }
  </route>

<template>
  <div>
    <PageHead
      page="Transactions"
      sub="The transactions of the latest blocks this explorer has seen on the lane, decoded in the browser. Open one by its hash through search."
    >
      <template #actions>
        <button type="button" class="btn" @click="search.show()">
          <Icon icon="mdi:magnify" class="text-base" />Search
        </button>
      </template>
    </PageHead>

    <div class="cols">
      <section class="panel">
        <div class="panel-h">
          <h2>Transactions</h2>
          <span class="meta">{{ rows.length }} in the latest {{ seen }} blocks</span>
        </div>
        <Empty v-if="!rows.length" icon="mdi:swap-horizontal" title="No transactions in the latest blocks">
          Nothing in the latest {{ seen }} blocks carries a transaction. Most blocks on a rehearsal lane are empty.
        </Empty>
        <div v-else class="tscroll"><TxTable :rows="rows" :chain="chain" /></div>
        <div class="panel-f">
          <span>
            This list holds what the latest {{ int(seen) }} blocks carry. Whether a transaction went through is on its own
            page.
          </span>
        </div>
      </section>
    </div>
  </div>
</template>
