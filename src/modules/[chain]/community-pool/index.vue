<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { useBlockchain, useDistributionStore, useMarket } from '@/stores';
import { int, percent } from '@/libs/format';
import { dollars } from '@/libs/tokens';
import type { Coin } from '@/types';
import { useWorth } from '@/composables/useWorth';
import PageHead from '@/components/PageHead.vue';
import Empty from '@/components/Empty.vue';
import CoinLines from '@/components/CoinLines.vue';
import { edition } from '@/libs/edition';

const props = defineProps(['chain']);

const blockchain = useBlockchain();
const distribution = useDistributionStore();
const market = useMarket();
const worth = useWorth();

// What the distribution module holds for governance to spend, or null until it has answered.
const pool = ref<Coin[] | null>(null);
const failed = ref(false);
let run = 0;

async function load() {
  const mine = ++run;
  pool.value = null;
  failed.value = false;
  const rpc = blockchain.rpc;
  if (!rpc) return;
  const held = await rpc.getDistributionCommunityPool().catch(() => null);
  if (mine !== run) return;
  if (held?.pool) pool.value = held.pool;
  else failed.value = true;
}

// The distribution module names coins it holds nothing of; they are left out.
const coins = computed(() => (pool.value || []).filter((coin) => Number(coin.amount) > 0));
const poolWorth = computed(() => worth.of(coins.value));
worth.track(() => coins.value);
watch(() => [props.chain, blockchain.rpc], load, { immediate: true });
// The share of every fee and reward the chain distributes that is paid into the pool.
const tax = computed(() => Number(distribution.params?.community_tax));
</script>

<route>
  {
    meta: {
      i18n: 'community-pool',
      order: 4
    }
  }
</route>

<template>
  <div>
    <PageHead
      page="Community pool"
      :sub="`What the distribution module of this ${edition.noun} holds for governance to spend.`"
    />

    <dl class="readout pool-readout">
      <div>
        <dt>Coins</dt>
        <dd class="lead">{{ pool ? int(coins.length) : failed ? '—' : '…' }}</dd>
      </div>
      <div>
        <dt>Community tax</dt>
        <dd>{{ Number.isFinite(tax) ? percent(tax) : '—' }}<small v-if="Number.isFinite(tax)"> of what is distributed</small></dd>
      </div>
      <div>
        <dt>Spent by</dt>
        <dd><RouterLink :to="`/${chain}/gov`">A governance proposal</RouterLink></dd>
      </div>
      <!-- The chain's own count comes first; what the market makes of it follows. -->
      <div v-if="market.priced && poolWorth">
        <dt>Priced holdings</dt>
        <dd class="lead">
          <template v-if="poolWorth.usd">≈ {{ dollars(poolWorth.usd) }}</template>
          <span v-else class="dim">—</span>
          <small v-if="poolWorth.unpriced" class="pricing-coverage">{{ poolWorth.unpriced }} unpriced</small>
        </dd>
      </div>
    </dl>

    <div class="cols">
      <section class="panel">
        <div class="panel-h">
          <h2>Holdings</h2>
          <span class="meta">{{ pool ? `${int(coins.length)} coin${coins.length === 1 ? '' : 's'}` : failed ? 'Unavailable' : 'Reading…' }}</span>
        </div>
        <Empty v-if="failed" icon="mdi:hand-coin-outline" title="Community pool unavailable">
          The endpoint did not return holdings.
          <template #action><button class="btn" type="button" @click="load">Try again</button></template>
        </Empty>
        <Empty v-else-if="pool !== null && !coins.length" icon="mdi:hand-coin-outline" title="Nothing is held">
          The distribution module of this {{ edition.noun }} holds nothing in its community pool.
        </Empty>
        <template v-else-if="coins.length">
          <p v-if="poolWorth?.usd" class="holdings-scale">
            <span class="num">0–100%</span> of priced holdings in USD. Balances are shown in their own tokens.
          </p>
          <CoinLines
            :coins="coins"
            :total="poolWorth"
            :to="(denom: string) => `/${chain}/assets/${encodeURIComponent(denom)}`"
            compare-value
          />
        </template>
        <div v-else class="panel-b"><p class="muted">Reading the community pool…</p></div>
        <div class="panel-f">
          <span>
            Every fee and reward the {{ edition.noun }} distributes pays the community tax into this pool. A governance proposal that spends
            from it moves some out.
          </span>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.pricing-coverage {
  display: block;
  margin-left: 0;
}
@media (max-width: 640px) {
  .pool-readout > :nth-child(3):last-child {
    grid-column: 1 / -1;
  }
}
.holdings-scale {
  margin: 0;
  padding: 8px 14px;
  border-bottom: 1px solid var(--hairline);
  color: hsl(var(--text-2));
  font-size: var(--fs-12);
}
</style>
