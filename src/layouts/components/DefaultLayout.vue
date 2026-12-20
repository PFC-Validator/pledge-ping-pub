<script lang="ts" setup>
import { Icon } from '@/plugins/icons';
import { computed, onMounted, onUnmounted, watch } from 'vue';
import dayjs from 'dayjs';

// Components
import newFooter from '@/layouts/components/NavFooter.vue';
import NavbarThemeSwitcher from '@/layouts/components/NavbarThemeSwitcher.vue';
import NavbarSearch from '@/layouts/components/NavbarSearch.vue';
import NavBarI18n from '@/layouts/components/NavBarI18n.vue';
import NavBarKeplr from '@/layouts/components/NavBarKeplr.vue';
import NavBarLaneSwitcher from '@/layouts/components/NavBarLaneSwitcher.vue';
import LaneRail from '@/layouts/components/LaneRail.vue';
import ModuleTabs from '@/layouts/components/ModuleTabs.vue';
import Notice from '@/layouts/components/Notice.vue';

import { useDashboard } from '@/stores/useDashboard';
import { useBaseStore, useBlockchain, useEndpoint, useWalletStore } from '@/stores';
import { useKeplr } from '@/stores/useKeplr';
import { useLanes } from '@/stores/useLanes';
import { useNotice } from '@/stores/useNotice';
import { useLaneContext } from '@/composables/useLaneContext';
import { laneName } from '@/libs/lanes';
import { edition, wordmark } from '@/libs/edition';
import BrandMark from '@/components/BrandMark.vue';

const dashboard = useDashboard();
dashboard.initial();
const blockchain = useBlockchain();
const wallet = useWalletStore();
const baseStore = useBaseStore();
const lanes = useLanes();
const keplr = useKeplr();
// What Keplr said before about its entry, for the chain-id the lanes share.
keplr.restore();
const notice = useNotice();
const { home, lane, tint } = useLaneContext();
const endpoint = useEndpoint();

// Opens a chain: picks an endpoint, then loads every store from it. Setting the endpoint notifies the store's
// subscribers at once, so the load is not hung on that event: it runs here, once the endpoint has been set.
// Opening a chain while another is still being opened abandons the earlier one.
let opening = 0;
async function openChain() {
  const run = ++opening;
  await blockchain.randomSetupEndpoint();
  if (run !== opening) return;
  // The lane counts as being asked from here, and not as having stayed silent for as long as the last one did.
  endpoint.opened();
  await blockchain.initial();
}

// A page belongs to a lane as one endpoint of it serves it. Another lane, or another endpoint, opens the page
// again: whatever it read for itself is read again, and nothing of what it read before stays on show.
const pageKey = computed(() => `${blockchain.chainName}/${blockchain.endpoint?.address || ''}`);

// The comparison page owns a single poll per lane. Opening the default
// chain here would also start every module, even when its node is down.
watch([home, () => blockchain.chainName], ([overview, name]) => {
  lanes.overview = overview;
  if (overview || !name) {
    opening++;
    endpoint.stop();
    return;
  }
  endpoint.start();
  void openChain();
}, { immediate: true });

watch(
  () => !!baseStore.latest?.block?.header?.height,
  (ready) => { if (ready && !home.value && !blockchain.awaitingLaunch) void blockchain.loadModules(); },
);

// A staged lane may start producing blocks while its overview is open.
watch(() => blockchain.awaitingLaunch, (waiting, wasWaiting) => {
  if (wasWaiting && !waiting && lane.value?.staged) void blockchain.initial();
});

// A lane's tint goes on the root element, where the tokens for the whole page follow it.
watch(
  tint,
  (value) => {
    if (value) document.documentElement.dataset.lane = value;
    else delete document.documentElement.dataset.lane;
  },
  { immediate: true },
);

const blocktime = computed(() => {
  return dayjs(baseStore.latest?.block?.header?.time);
});

const behind = computed(() => {
  const current = dayjs().subtract(10, 'minute');
  return blocktime.value.isBefore(current);
});

// The lane of the page, by its whole name.
const laneTitle = computed(() =>
  lane.value ? laneName(lane.value) : blockchain.current?.prettyName || blockchain.chainName,
);

// Which lane Keplr holds is asked only when the user has dealt with Keplr, or asks: Keplr would otherwise ask to
// be unlocked on every visit. What it said before stands until then (see useKeplr).
const walletConnected = computed(() => !!wallet.currentAddress);
async function addKeplr() {
  const outcome = await keplr.addLane(blockchain.current);
  if (!outcome.ok) {
    if (outcome.message) notice.show(outcome.message, 'warn');
    return;
  }
  notice.show(`Keplr now holds ${laneTitle.value}.`);
}
async function checkKeplr() {
  const outcome = await keplr.checkLane();
  if (outcome.ok && keplr.heldTitle) notice.show(`${keplr.walletName} is on ${keplr.heldTitle}.`);
  if (!outcome.ok && outcome.message) notice.show(outcome.message, 'warn');
}

onMounted(() => {
  lanes.start();
});

onUnmounted(() => {
  lanes.stop();
  endpoint.stop();
});

// A lane that has gone a few seconds without a block from its node or an answer from its API. The endpoint store
// counts that time, and says what it is doing about it.
const quiet = computed(() => !home.value && endpoint.silent && !(baseStore.connected && !endpoint.apiOut));
</script>

<template>
  <div class="shell" :class="{ journal: edition.lineage }">
    <a class="skip" href="#main">Skip to content</a>

    <header class="topbar">
      <div class="topbar-in">
        <RouterLink to="/" class="brand" :aria-label="`${wordmark} home`">
          <BrandMark />
          <span class="name">{{ edition.name }}</span>
          <span class="lite">Explorer</span>
        </RouterLink>

        <NavBarLaneSwitcher v-if="edition.edition !== 'verona'" />

        <nav class="topnav" :aria-label="`${edition.brand} sites`">
          <a
            v-for="site in edition.sites"
            :key="site.href"
            :href="site.href"
            target="_blank"
            rel="noopener noreferrer"
          >
            {{ site.label }}<Icon icon="mdi:open-in-new" class="text-sm" />
          </a>
          <a href="https://github.com/PFC-Validator/pledge-ping-pub" target="_blank" rel="noopener noreferrer">
            Source<Icon icon="mdi:open-in-new" class="text-sm" />
          </a>
        </nav>

        <div class="topbar-ctl">
          <NavbarSearch />
          <NavBarI18n />
          <NavBarKeplr v-if="edition.edition !== 'verona'" />
          <NavbarThemeSwitcher />
        </div>
      </div>
    </header>

    <LaneRail v-if="!home || !edition.lineage" />

    <ModuleTabs v-if="!home && blockchain.current" :chain="blockchain.chainName" />

    <!-- 👉 Pages -->
    <main id="main" class="page" tabindex="-1">
      <div v-if="quiet && lane?.staged" class="banner banner--info" role="status">
        <span class="led led--idle"></span>
        <span><strong>Public launch pending.</strong> {{ laneTitle }} has yet to report a block.</span>
      </div>
      <div v-else-if="quiet && endpoint.status === 'exhausted'" class="banner" role="alert">
        <span class="led led--danger"></span>
        <span v-if="endpoint.apiOut"
          >None of this {{ edition.noun }}’s API endpoints is answering from here. Figures on this page may be stale
          or missing.
        </span>
        <span v-else
          >This {{ edition.noun }}’s node is not answering from here, so no block is being read. Figures on this page
          may be stale.
        </span>
      </div>
      <div v-else-if="quiet && endpoint.status === 'trying'" class="banner" role="alert">
        <span class="led led--warn"></span>
        <span>This endpoint is not answering. The explorer is trying the {{ edition.noun }}’s next one.</span>
      </div>
      <div v-else-if="quiet" class="banner" role="alert">
        <span class="led led--warn"></span>
        <span v-if="endpoint.apiOut"
          >This {{ edition.noun }}’s API is not answering from here. Figures on this page may be stale or missing.
          Another endpoint can be chosen from the rail above.
        </span>
        <span v-else
          >This {{ edition.noun }}’s node is not answering from here, so no block is being read. It is being asked
          again.</span
        >
      </div>
      <div v-else-if="behind && baseStore.connected" class="banner" role="alert">
        <span class="led led--warn"></span>
        <span
          >{{ $t('pages.out_of_sync') }} {{ blocktime.format() }} ({{ blocktime.fromNow() }})</span
        >
      </div>
      <!-- Keplr holds one entry for every lane, since they share a chain-id. When that entry is another lane's,
           the wallet looks at another network than the page does. -->
      <div v-if="edition.sharedChainId && !home && keplr.holdsThisLane === 'no'" class="banner" role="status">
        <span class="led led--warn"></span>
        <span class="banner-body">
          <strong v-if="keplr.heldLane || keplr.pledgeConnected">{{ keplr.walletName }} is on {{ keplr.heldTitle }}.</strong>
          <strong v-else>Keplr holds this chain-id under another name, {{ keplr.heldTitle }}.</strong>
          This page is {{ laneTitle }}. Figures here are read from this {{ edition.noun }}, so they can differ from
          what {{ keplr.walletName }} shows.
          <p v-if="quiet && !keplr.pledgeConnected">{{ laneTitle }} is not answering from here, so Keplr would not reach it either.</p>
          <!-- Keplr keeps an entry it holds, so the lane takes only once the other one has been removed there. -->
          <p v-if="!keplr.pledgeConnected">
            Keplr does not let a page replace an entry. To use this lane there, remove the chain in Keplr, then add
            it again here.
          </p>
        </span>
        <button v-if="!keplr.pledgeConnected" type="button" class="btn" :disabled="keplr.busy" @click="addKeplr">Add this lane to Keplr</button>
      </div>
      <!-- A wallet connected before Keplr was ever asked which lane its entry came from is invited to ask. -->
      <div
        v-else-if="edition.sharedChainId && !home && walletConnected && keplr.canCheckLane && !keplr.asked"
        class="banner banner--info"
        role="status"
      >
        <span class="led led--idle"></span>
        <span v-if="keplr.pledgeConnected" class="banner-body">Pledge Wallet may use a different lane from this page.</span>
        <span v-else class="banner-body">
          <strong>Keplr holds one entry for every lane, since they share a chain-id.</strong>
          Which lane that entry came from has not been read in this browser. Keplr may ask you to unlock it.
        </span>
        <button type="button" class="btn" :disabled="keplr.busy" @click="checkKeplr">
          Check which lane {{ keplr.walletName }} is on
        </button>
      </div>
      <RouterView v-slot="{ Component }">
        <Transition mode="out-in">
          <Component :is="Component" :key="pageKey" />
        </Transition>
      </RouterView>
    </main>

    <newFooter />
    <Notice />
  </div>
</template>
