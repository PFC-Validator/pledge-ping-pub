<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { Icon } from '@/plugins/icons';
import { useBlockchain, useMarket, useStakingStore, useTokens } from '@/stores';
import { dollars, figure, pairOf, pricesIn, price, shortName, tagsOf, type Pool, type Token, type TokenKind } from '@/libs/tokens';
import { useCopy } from '@/composables/useCopy';
import PageHead from '@/components/PageHead.vue';
import Empty from '@/components/Empty.vue';
import TokenFace from '@/components/TokenFace.vue';
import MarketPanel from '@/components/MarketPanel.vue';
import { edition } from '@/libs/edition';

const props = defineProps(['denom', 'chain']);

const blockchain = useBlockchain();
const catalog = useTokens();
const staking = useStakingStore();
const market = useMarket();
const copy = useCopy();

const denom = computed(() => String(props.denom || ''));
const bond = computed(() => staking.params?.bond_denom || '');
const bondSymbol = computed(() => catalog.tokens[catalog.key(bond.value)]?.symbol || bond.value.replace(/^u/, '').toUpperCase());
// The asset is itself a pool's token when its denomination names the pair contract behind one.
const lp = computed(() => pairOf(denom.value));
const KIND: Record<TokenKind, string> = {
  native: 'Native',
  ibc: 'Over IBC',
  issued: 'Token factory',
  contract: 'Token contract',
  pool: 'Pool token',
};

/* ---------- what the chain says of it ---------- */

// What the denomination is. Null until the chain has said.
const token = ref<Token | null>(null);
// How much of it there is, in base units. Null until the chain has said, or where it did not.
const supply = ref<bigint | null>(null);
// What the bank calls it, where it says more than a name.
const description = ref('');
// The pools that trade it, each read in full: null until they are read.
const pools = ref<Pool[] | null>(null);

async function load() {
  const target = denom.value;
  const chain = props.chain;
  token.value = null;
  supply.value = null;
  description.value = '';
  pools.value = null;
  if (!target || !blockchain.rpc) return;
  // Another asset, or another chain, was opened while this one was being read.
  const stale = () => target !== denom.value || chain !== props.chain;
  const [described, howMuch, said] = await Promise.all([
    catalog.describe(target).catch(() => null),
    catalog.supplyOf(target).catch(() => null),
    /^(ibc|factory)\//.test(target) ? catalog.readMetadata(target).catch(() => null) : null,
  ]);
  if (stale()) return;
  token.value = described;
  if (described?.kind === 'ibc' && !described.path && said?.display) {
    token.value = { ...described, path: said.display, channel: /channel-(\d+)/.exec(said.display)?.[1] };
  }
  supply.value = howMuch;
  description.value = said?.description || '';

  // The pool behind a pool token, or the pools that trade the token. A pool is found by its description, which
  // names a bank denomination as one of its sides, and is then read in full for what it holds.
  (async () => {
    const found: Pool[] = [];
    if (lp.value) {
      const pool = await catalog.pool(target).catch(() => null);
      if (pool) found.push(pool);
    } else {
      const every = await catalog.poolsOnLane().catch(() => [] as string[]);
      await Promise.all(every.map((one) => catalog.describePair(one).catch(() => null)));
      for (const one of every) {
        const trades = catalog.pairs[catalog.key(one)]?.asset_infos?.some((side) => side.native_token?.denom === target);
        if (!trades) continue;
        const pool = await catalog.pool(one).catch(() => null);
        if (pool) found.push(pool);
      }
    }
    if (!stale()) pools.value = found;
  })().catch(() => {
    if (!stale()) pools.value = [];
  });
}
watch(() => [props.denom, props.chain, blockchain.rpc], load, { immediate: true });

/* ---------- what it goes for ---------- */

// What one of the token goes for in dollars, where the market lists it.
const unit = computed(() => {
  const described = token.value;
  if (!described) return undefined;
  return market.usd(market.coinOf(denom.value)?.id, 1) ?? market.usd(described.coin, 1);
});
// The market is asked for the token's coin, and for the staking token's, where a pool gives a rate in it.
watch(
  () => [market.coinOf(denom.value)?.id, token.value?.coin, market.coinOf(bond.value)?.id],
  (ids) => void market.load(ids.filter((id): id is string => !!id)),
  { immediate: true },
);

// How many of the asset there are, in its own unit.
const quantity = computed(() =>
  supply.value === null || supply.value === undefined || !token.value ? undefined : Number(supply.value) / 10 ** token.value.decimals,
);
// What one of the token trades for in the staking token, through the pools that were read.
const rate = computed(() => pricesIn(bond.value, pools.value || [])[denom.value]?.price);
// The staking token's own price in dollars, where the market gives it one.
const bondUsd = computed(() => market.usd(market.coinOf(bond.value)?.id, 1));
const rateUsd = computed(() => (rate.value === undefined || bondUsd.value === undefined ? undefined : rate.value * bondUsd.value));
// The market panel is shown only where the market lists the token.
const showMarket = computed(() => market.priced && unit.value !== undefined);

/* ---------- what it is ---------- */

const kind = computed(() => KIND[token.value?.kind || 'native']);
const symbol = computed(() => token.value?.symbol || shortName(denom.value));
// The contract that issued a token-factory token.
const issuer = computed(() => (denom.value.startsWith('factory/') ? denom.value.split('/')[1] : ''));
// What the bank says of the token, where that is more than where it came from.
const said = computed(() => (/^IBC token from/i.test(description.value) ? '' : description.value.trim()));
// A name beyond the symbol, where the token or the bank gives one.
const name = computed(() => token.value?.name || said.value);
// A pool's holdings, as a line: how much of each side.
const holds = (pool: Pool) =>
  pool.assets
    .map((asset) => `${asset.reserve === undefined ? '—' : figure(Number(asset.reserve) / 10 ** asset.decimals)} ${asset.token.symbol}`)
    .join(' · ');
</script>

<template>
  <div>
    <PageHead>
      <template #default>
        <span class="who">
          <TokenFace v-if="token" :token="token" />
          <span class="who-name">{{ symbol }}</span>
        </span>
        <span v-if="token" class="chip">{{ kind }}</span>
      </template>
      <template #sub>
        <span v-if="name" class="measure">{{ name }} </span>
        <span class="hash">
          <span class="mono">{{ denom }}</span>
          <button type="button" class="copy" title="Copy denomination" aria-label="Copy denomination" @click="copy(denom)">
            <Icon icon="mdi:content-copy" class="text-sm" />
          </button>
        </span>
      </template>
      <template #actions>
        <RouterLink class="btn" :to="`/${chain}/assets`"><Icon icon="mdi:arrow-left" class="text-base" />All assets</RouterLink>
      </template>
    </PageHead>

    <dl class="readout">
      <div>
        <dt>Price</dt>
        <dd class="lead num">{{ unit !== undefined ? price(unit) : rate !== undefined ? `≈ ${figure(rate)} ${bondSymbol}` : '—' }}</dd>
      </div>
      <!-- The staking token is what the pools price in, so it has no rate of its own in them. -->
      <div v-if="!lp && denom !== bond">
        <dt>In the pools</dt>
        <dd class="num">
          <template v-if="rate !== undefined">1 {{ symbol }} ≈ {{ figure(rate) }} {{ bondSymbol }}</template>
          <span v-else class="dim">{{ pools === null ? '…' : 'Not in any pool' }}</span>
        </dd>
      </div>
      <div>
        <dt>Supply</dt>
        <dd class="num">
          <template v-if="quantity !== undefined">{{ figure(quantity) }} <small>{{ symbol }}</small></template>
          <span v-else class="dim">{{ supply === null ? '…' : 'Not returned' }}</span>
        </dd>
      </div>
      <!-- The chain's own count comes first; what the market makes of it follows. -->
      <div v-if="market.priced">
        <dt>Value</dt>
        <dd class="num">
          <template v-if="quantity !== undefined && unit !== undefined">{{ dollars(quantity * unit) }}</template>
          <template v-else-if="quantity !== undefined && rateUsd !== undefined">≈ {{ dollars(quantity * rateUsd) }}</template>
          <span v-else class="dim">—</span>
        </dd>
      </div>
      <div>
        <dt>Type</dt>
        <dd>{{ token ? kind : '…' }}</dd>
      </div>
    </dl>

    <div class="cols" :class="{ 'cols-split': showMarket }">
      <section class="panel">
        <div class="panel-h"><h2>About</h2><span v-if="token" class="meta">{{ tagsOf(token).join(' · ') || kind }}</span></div>
        <dl class="kv panel-b">
          <dt>Name</dt>
          <dd>{{ name || symbol }}</dd>
          <dt>Denomination</dt>
          <dd class="hash wrap">
            <span class="mono">{{ denom }}</span>
            <button type="button" class="copy" title="Copy denomination" aria-label="Copy denomination" @click="copy(denom)">
              <Icon icon="mdi:content-copy" class="text-sm" />
            </button>
          </dd>
          <template v-if="token?.kind === 'ibc'">
            <dt>Came through</dt>
            <dd>
              <template v-if="token.path">{{ token.path }}</template>
              <span v-else class="dim">The bank does not say where this token came from.</span>
            </dd>
            <dt>Channel</dt>
            <dd>
              <RouterLink v-if="token.channel" :to="edition.edition === 'verona' ? '/verona/ibc/connection?view=connections' : `/${chain}/ibc/connection`">channel-{{ token.channel }}</RouterLink>
              <span v-else class="dim">Not in the path the bank gives</span>
            </dd>
          </template>
          <template v-if="issuer">
            <dt>Issued by</dt>
            <dd><RouterLink class="hash" :to="`/${chain}/account/${issuer}`"><span>{{ issuer }}</span></RouterLink></dd>
          </template>
          <template v-if="token && !token.exact">
            <dt>Counted as</dt>
            <dd><span class="dim">Base units. The chain did not say how this token counts.</span></dd>
          </template>
          <template v-if="said && said !== name">
            <dt>Said of it</dt>
            <dd>{{ said }}</dd>
          </template>
        </dl>
      </section>

      <MarketPanel v-if="showMarket" :denom="denom" :whole="quantity" />
    </div>

    <!-- A pool's token stands for a share of what the pool holds. -->
    <div v-if="lp" class="cols">
      <section class="panel">
        <div class="panel-h"><h2>Pool</h2><span class="meta">{{ pools === null ? 'Reading…' : pools.length ? pools[0].protocol : 'Not read' }}</span></div>
        <Empty v-if="pools !== null && !pools.length" icon="mdi:waves" title="Pool not returned">
          This {{ edition.noun }}’s API did not describe the pool behind this token.
        </Empty>
        <dl v-if="pools?.length" class="kv panel-b">
          <dt>Pair</dt>
          <dd>
            <span class="asset">
              <span class="faces">
                <TokenFace
                  v-for="(asset, at) in pools[0].assets"
                  :key="asset.token.ref"
                  :token="asset.token"
                  :class="{ 'face--back': at === 0 && pools[0].assets.length > 1 }"
                />
              </span>
              <span class="asset-text"><span class="asset-name">{{ pools[0].assets.map((asset) => asset.token.symbol).join(' · ') }}</span></span>
            </span>
          </dd>
          <dt>How it trades</dt>
          <dd>{{ pools[0].kind }}</dd>
          <dt>Holds</dt>
          <dd class="num">{{ holds(pools[0]) }}</dd>
          <dt>Contract</dt>
          <dd><RouterLink class="hash" :to="`/${chain}/account/${pools[0].address}`"><span>{{ pools[0].address }}</span></RouterLink></dd>
        </dl>
      </section>
    </div>

    <!-- What trades the token for the staking token, and at what rate. -->
    <div v-else class="cols">
      <section class="panel">
        <div class="panel-h">
          <h2>Pools trading {{ symbol }}</h2>
          <span class="meta">{{ pools === null ? 'Reading…' : `${pools.length} on this ${edition.noun}` }}</span>
        </div>
        <Empty v-if="pools !== null && !pools.length" icon="mdi:waves" title="No pool trades it">
          No pool on this {{ edition.noun }} names {{ symbol }} among what it trades.
        </Empty>
        <ul v-else-if="pools?.length" class="list">
          <li v-for="pool in pools" :key="pool.address" class="li">
            <span class="li-main">
              <span class="li-title">
                <RouterLink :to="`/${chain}/account/${pool.address}`">{{ pool.protocol }}</RouterLink>
                <span class="dim"> · {{ pool.kind }}</span>
              </span>
              <span class="li-sub li-sub--wrap num">{{ holds(pool) }}</span>
            </span>
            <span class="li-side num">{{ pool.assets.map((asset) => asset.token.symbol).join(' · ') }}</span>
          </li>
        </ul>
        <div v-if="pools?.length" class="panel-f">
          <span>
            The rate above is what these pools give for the token in {{ bondSymbol }}. A pool with next to nothing in it does not set it: the
            best backed one that trades the token does.
          </span>
        </div>
      </section>
    </div>
  </div>
</template>
