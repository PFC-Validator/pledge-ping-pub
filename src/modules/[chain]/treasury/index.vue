<script lang="ts" setup>
import ArchiveCashFlow from '@/components/ArchiveCashFlow.vue';
import { archiveAddress, archiveFor } from '@/libs/archive';
import { edition } from '@/libs/edition';
import { computed, ref, watch } from 'vue';
import { Icon } from '@/plugins/icons';
import { useBlockchain } from '@/stores';
import { int, pct } from '@/libs/format';
import { tintOf, worth } from '@/libs/tokens';
import { useCopy } from '@/composables/useCopy';
import { useHoldings, type Holding } from '@/composables/useHoldings';
import PageHead from '@/components/PageHead.vue';
import Empty from '@/components/Empty.vue';
import HoldingsTable from '@/components/HoldingsTable.vue';
import CompositionDonut from '@/components/charts/CompositionDonut.vue';
import type { Delegation, DelegatorRewards, UnbondingResponses } from '@/types';

const props = defineProps(['chain']);

const blockchain = useBlockchain();
const copy = useCopy();

// The treasury of the lane is an address in the lane's configuration. What it holds is read as for any address.
const treasury = computed(() => blockchain.current?.treasury);
const address = computed(() => treasury.value?.address || '');
const portfolio = useHoldings(() => address.value);
const { state, quiet, groups, bondToken, inPools, composition, allocation, total, unvalued, outweighed, stakes, rewards } =
  portfolio;
const unit = computed(() => bondToken.value?.symbol || 'LUNA');

// What the treasury has staked, as lines of the same table.
watch(
  state,
  async (now) => {
    stakes.value = [];
    rewards.value = [];
    if (now !== 'ready') return;
    const target = address.value;
    const lane = blockchain.chainName;
    const rpc = blockchain.rpc;
    // A reading the lane refused is left out; the others still fill the page.
    const attempt = <T,>(request: Promise<T>, fallback: T) => request.catch(() => fallback);
    const [delegated, rewarded, releasing] = await Promise.all([
      attempt(rpc.getStakingDelegations(target).then((x) => x.delegation_responses || []), [] as Delegation[]),
      attempt(rpc.getDistributionDelegatorRewards(target), null as DelegatorRewards | null),
      attempt(rpc.getStakingDelegatorUnbonding(target).then((x) => x.unbonding_responses || []), [] as UnbondingResponses[]),
    ]);
    if (target !== address.value || lane !== blockchain.chainName || state.value !== 'ready') return;
    rewards.value = rewarded?.total || [];
    const bond = portfolio.bond.value;
    const scale = 10 ** (bondToken.value?.decimals || 0);
    const counted = (coins?: { denom: string; amount: string }[]) =>
      Number(coins?.find((coin) => coin.denom === bond)?.amount || 0) / scale;
    const bonded = delegated.reduce((sum, x) => sum + counted([x.balance]), 0);
    const unbonding = releasing.reduce((sum, x) => sum + x.entries.reduce((all, entry) => all + Number(entry.balance || 0), 0), 0);
    const line = (title: string, value: number, note?: string): Holding[] =>
      value > 0 && bondToken.value
        ? [
            {
              ref: title.toLowerCase(),
              kind: 'stake',
              title,
              faces: [bondToken.value],
              tags: [],
              unit: '',
              amount: value,
              underlying: [{ token: bondToken.value, amount: value }],
              value,
              note,
              protocol: 'Staking',
            },
          ]
        : [];
    stakes.value = [
      ...line('Staked', bonded, delegated.length ? `With ${delegated.length} validator${delegated.length === 1 ? '' : 's'}` : undefined),
      ...line('Unbonding', unbonding),
      ...line('Rewards', counted(rewarded?.total)),
    ];
  },
  { immediate: true },
);

// What is not in a pool.
const onHand = computed(() => groups.value.find((group) => group.key === 'token')?.value || 0);
const share = (value: number) => (total.value > 0 ? (value / total.value) * 100 : 0);
</script>

<template>
  <div>
    <PageHead :page="treasury?.label || 'Treasury'">
      <template #sub>
        <span class="mono">{{ address }}</span>
        <template v-if="state === 'ready'"> · what it holds on this lane, in its pools and on hand</template>
      </template>
      <template #actions>
        <button type="button" class="btn" @click="copy(address)"><Icon icon="mdi:content-copy" class="text-base" />Copy address</button>
        <RouterLink class="btn" :to="`/${chain}/account/${address}`"><Icon icon="mdi:account-outline" class="text-base" />Open as account</RouterLink>
      </template>
    </PageHead>
    <div v-if="archiveFor(edition.edition, chain) && archiveAddress(address)" class="cols">
      <ArchiveCashFlow :key="chain + address" :chain="chain" :address="address" />
    </div>

    <div v-if="!treasury" class="cols">
      <section class="panel">
        <Empty icon="mdi:bank-off-outline" title="No treasury is named for this lane">
          The lane's configuration names no treasury address. Nothing can be opened here until it names one.
        </Empty>
      </section>
    </div>

    <!-- A lane that has stayed silent says nothing of the address, so that is said first. -->
    <div v-else-if="quiet && state !== 'ready'" class="cols">
      <section class="panel">
        <Empty icon="mdi:bank-off-outline" title="This lane is not answering">
          Its API has stayed silent, so nothing can be read of the treasury until it answers, from this endpoint
          or the lane's next one.
          <template #action>
            <button type="button" class="btn" @click="portfolio.reload()"><Icon icon="mdi:refresh" class="text-base" />Read again</button>
          </template>
        </Empty>
      </section>
    </div>

    <div v-else-if="state === 'incomplete'" class="cols">
      <section class="panel">
        <Empty icon="mdi:alert-outline" title="Balances are incomplete">
          The full balance list could not be read. Totals are unavailable until every page loads.
          <template #action>
            <button type="button" class="btn" @click="portfolio.reload()">Read again</button>
          </template>
        </Empty>
      </section>
    </div>

    <div v-else-if="state !== 'ready'" class="cols">
      <section class="panel">
        <Empty v-if="state === 'unknown'" icon="mdi:bank-off-outline" title="The lane did not answer for this address">
          Its API returned no account for the treasury. The address may belong to another network.
          <template #action>
            <button type="button" class="btn" @click="portfolio.reload()"><Icon icon="mdi:refresh" class="text-base" />Read again</button>
          </template>
        </Empty>
        <Empty v-else icon="mdi:bank-outline" title="Reading the treasury…">The balances are read first; each pool follows as it is described.</Empty>
      </section>
    </div>

    <template v-else>
      <dl class="readout">
        <div>
          <dt>Value</dt>
          <dd class="lead">
            {{ worth(total) }} <small>{{ unit }}</small>
            <Icon
              v-if="outweighed"
              icon="mdi:alert-outline"
              class="hold-warn"
              :title="`${outweighed} ${outweighed === 1 ? 'line is' : 'lines are'} worth more than the pools that price ${outweighed === 1 ? 'it' : 'them'} hold`"
            />
          </dd>
        </div>
        <div>
          <dt>In pools</dt>
          <dd>
            {{ int(inPools.count) }}<small> pool{{ inPools.count === 1 ? '' : 's' }}</small>
            <small v-if="inPools.value"> · ≈ {{ worth(inPools.value) }} {{ unit }}</small>
          </dd>
        </div>
        <div>
          <dt>On hand</dt>
          <dd>≈ {{ worth(onHand) }} <small>{{ unit }}</small></dd>
        </div>
        <div>
          <dt>Not valued</dt>
          <dd>{{ int(unvalued) }}<small v-if="unvalued">{{ unvalued === 1 ? 'line' : 'lines' }}</small></dd>
        </div>
      </dl>

      <div class="cols cols-2">
        <section class="panel">
          <div class="panel-h">
            <h2><Icon icon="mdi:chart-donut" class="text-base dim" />Composition</h2>
            <span class="meta">By token, in {{ unit }}</span>
          </div>
          <div class="panel-b"><CompositionDonut :slices="composition" :unit="unit" /></div>
          <div class="panel-f">
            <span>A pool token is counted as the two tokens behind it, each at its pool's own rate.</span>
          </div>
        </section>

        <section class="panel">
          <div class="panel-h">
            <h2><Icon icon="mdi:chart-bar" class="text-base dim" />Allocation</h2>
            <span class="meta">By where it is kept</span>
          </div>
          <div class="panel-b">
            <ul v-if="allocation.length" class="alloc">
              <li v-for="place in allocation" :key="place.protocol" :title="`${worth(place.value)} ${unit} in ${place.protocol}`">
                <span class="alloc-name">
                  <span class="mg" :style="{ '--tint': tintOf(place.protocol) }" aria-hidden="true">{{ place.protocol.slice(0, 2).toUpperCase() }}</span>
                  <span class="alloc-title">{{ place.protocol }}</span>
                </span>
                <span class="alloc-bar" aria-hidden="true">
                  <i :style="{ width: `${Math.max(share(place.value), 1.5)}%`, '--tint': tintOf(place.protocol) }"></i>
                </span>
                <span class="num alloc-share">{{ pct(share(place.value)) }}</span>
              </li>
            </ul>
            <Empty v-else icon="mdi:chart-bar" title="Nothing to share out" />
          </div>
          <div class="panel-f">
            <span>Pool tokens belong to the exchange that runs their pool; everything else is on hand.</span>
          </div>
        </section>
      </div>

      <HoldingsTable class="treasury-lines" :groups="groups" :unit="unit" />

      <p class="note">
        A pool token is shown as its share of what its pool holds, and valued at that pool's own rate on this lane,
        in {{ unit }}. Every other token is valued the same way, through the pools that trade it, whatever they
        hold<template v-if="outweighed">: <Icon icon="mdi:alert-outline" class="hold-warn" /> {{ outweighed }}
          {{ outweighed === 1 ? 'line is' : 'lines are' }} worth more than the pools behind {{ outweighed === 1 ? 'it' : 'them' }} hold, so
          {{ outweighed === 1 ? 'its' : 'their' }} figure is a rate, not an amount a pool could pay</template
        >. There is no price oracle on the lane: a token that no pool trades for {{ unit }}, or only through a pool
        holding less than one {{ unit }}, is listed and counted, but not valued, unless another of its name has a
        rate, which it then takes and says so. IBC tokens are named from the path the lane recorded when they arrived.
      </p>
    </template>
  </div>
</template>

<route>
  {
    meta: {
      i18n: 'treasury',
      order: 2
    }
  }
</route>
