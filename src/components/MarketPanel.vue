<script setup lang="ts">
import { computed, watch } from 'vue';
import { Icon } from '@/plugins/icons';
import { useBankStore, useBlockchain, useMarket, useStakingStore, useTokens } from '@/stores';
import { dollars, exponentOf, figure, price } from '@/libs/tokens';

// What the market says of a token, by default the chain's staking token. It sits below the chain's own figures and
// never leads a page: the explorer is of the chain, and the market is one more thing read about its token.
const props = defineProps<{
  denom?: string;
  // How many of the token the chain says there are, where the caller knows it.
  whole?: number;
}>();
const market = useMarket();
const staking = useStakingStore();
const bank = useBankStore();
const blockchain = useBlockchain();
const catalog = useTokens();

const bond = computed(() => props.denom || staking.params?.bond_denom || '');
const own = computed(() => blockchain.current?.assets?.find((x) => x.base === bond.value));
const symbol = computed(
  () => own.value?.symbol || catalog.tokens[catalog.key(bond.value)]?.symbol || bond.value.replace(/^u/, '').toUpperCase(),
);
// The coin the token is listed under: the one the chain's file names for it, or the one it is known by from where
// it arrived. Nothing where the market is not known to list it.
const id = computed(() => market.coinOf(bond.value)?.id || catalog.tokens[catalog.key(bond.value)]?.coin || '');
const coin = computed(() => market.of(id.value));

// The market is asked for the coin, and for its price over the last week, once the token is named.
watch(
  id,
  (listed) => {
    if (!listed) return;
    void market.load([listed]);
    void market.history(listed);
  },
  { immediate: true },
);
// Whether the market has answered and listed nothing under the token.
const unlisted = computed(() => !!id.value && market.status === 'ready' && market.asked.includes(id.value) && !coin.value);

const week = computed(() => market.chart[id.value] || []);
// The week's lowest and highest, before the line is drawn.
const low = computed(() => (week.value.length ? week.value.reduce((a, b) => Math.min(a, b)) : undefined));
const high = computed(() => (week.value.length ? week.value.reduce((a, b) => Math.max(a, b)) : undefined));
// The week as a line across the panel: each price its height between the week's lowest and highest.
const path = computed(() => {
  const points = week.value;
  if (points.length < 2) return '';
  const least = low.value || 0;
  const span = (high.value || 0) - least || 1;
  return points
    .map((value, at) => `${at ? 'L' : 'M'}${((at / (points.length - 1)) * 100).toFixed(2)},${(30 - ((value - least) / span) * 28 + 1).toFixed(2)}`)
    .join(' ');
});
// The line takes the colour of the week's change.
const rising = computed(() => (week.value.length > 1 ? week.value[week.value.length - 1] >= week.value[0] : true));

const change = computed(() => (coin.value ? `${coin.value.change >= 0 ? '+' : ''}${coin.value.change.toFixed(2)}%` : '—'));
// How much of the token is in circulation, out of how much the chain says there is.
const whole = computed(
  () => props.whole ?? (own.value ? Number(bank.supply?.amount || 0) / 10 ** exponentOf(own.value) : 0),
);
</script>

<template>
  <section class="panel">
    <div class="panel-h">
      <h2><Icon icon="mdi:chart-line" class="text-base dim" />Market</h2>
      <span class="meta">{{ symbol || 'Staking token' }} · CoinGecko</span>
    </div>
    <div v-if="coin" class="panel-b">
      <div class="market">
        <span class="market-price num">{{ price(coin.price) }}</span>
        <span class="num" :class="coin.change >= 0 ? 't-live' : 't-danger'">{{ change }} <small class="dim">24h</small></span>
      </div>
      <svg
        v-if="path"
        class="spark market-line"
        :class="{ 'is-down': !rising }"
        viewBox="0 0 100 32"
        preserveAspectRatio="none"
        role="img"
        :aria-label="`The price over the last seven days, from ${price(week[0])} to ${price(week[week.length - 1])}`"
      >
        <path :d="path" fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke" />
      </svg>
      <dl class="kv" style="margin-top: 12px">
        <dt>Market cap</dt>
        <dd class="num">{{ dollars(coin.marketCap) }}</dd>
        <dt>Traded, 24h</dt>
        <dd class="num">{{ dollars(coin.volume) }}</dd>
        <dt>Circulating</dt>
        <dd class="mono">
          {{ figure(coin.circulating) }} {{ symbol }}<span v-if="whole" class="dim"> · of {{ figure(whole) }} on chain</span>
        </dd>
        <dt>Week’s range</dt>
        <dd class="num">
          <template v-if="low !== undefined && high !== undefined">{{ price(low) }} – {{ price(high) }}</template>
          <span v-else class="dim">—</span>
        </dd>
      </dl>
    </div>
    <div v-else class="panel-b">
      <p class="muted">
        {{
          unlisted
            ? 'The market lists nothing under this token, so it has no price here.'
            : market.status === 'failed'
              ? 'The market did not answer. Its figures are left out until it does.'
              : 'Reading the market…'
        }}
        <!-- The market limits how often it is asked, so a reader who was refused can ask again. -->
        <button v-if="market.status === 'failed'" type="button" class="linklike" @click="market.retry()">Try again</button>
      </p>
    </div>
    <div class="panel-f">
      <span>The market’s figures for {{ symbol }}, from CoinGecko. They are not read from the chain.</span>
    </div>
  </section>
</template>
