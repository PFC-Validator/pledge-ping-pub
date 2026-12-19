<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { Icon } from '@/plugins/icons';
import { useBlockchain, useWalletStore } from '@/stores';
import { useKeplr } from '@/stores/useKeplr';
import { useLanes } from '@/stores/useLanes';
import { useNotice } from '@/stores/useNotice';
import { useLaneContext } from '@/composables/useLaneContext';
import { usePopover } from '@/composables/usePopover';
import { laneName } from '@/libs/lanes';
import { edition } from '@/libs/edition';

const blockchain = useBlockchain();
const walletStore = useWalletStore();
const keplrStore = useKeplr();
const notice = useNotice();
const { home, lane } = useLaneContext();
const lanes = useLanes();

const anchor = ref<HTMLElement | null>(null);
const { open, panel, place, close, toggle } = usePopover(anchor);

const address = computed(() => walletStore.currentAddress || '');
const short = computed(() => (address.value ? `${address.value.slice(0, 9)}…${address.value.slice(-4)}` : ''));
// A staged lane has no network to offer yet.
const staged = computed(() => !!lane.value?.staged && lanes.readings[blockchain.chainName]?.failed !== false);
// Below the width at which the bar has no room for it, the address gives way to the wallet icon; the bar can be
// resized across that line, so it is read again when the window changes.
const narrowQuery = window.matchMedia('(max-width: 800px)');
const narrow = ref(narrowQuery.matches);
function readNarrow(event: MediaQueryListEvent) {
  narrow.value = event.matches;
}
onMounted(() => narrowQuery.addEventListener('change', readNarrow));
onUnmounted(() => narrowQuery.removeEventListener('change', readNarrow));

// The chain of the page, by its whole name.
const pageLane = computed(() =>
  lane.value ? laneName(lane.value) : blockchain.current?.prettyName || `this ${edition.noun}`,
);
// Keplr's entry is another lane's than the page. It is said here too, because the bar stays while the banner
// that says it scrolls away. It can only be so where the chains share one chain-id.
const offLane = computed(() => edition.sharedChainId && !home.value && keplrStore.holdsThisLane === 'no');
const offLaneTitle = computed(() => (keplrStore.heldLane ? `Pledge ${keplrStore.heldLane.version}` : 'another entry'));

const picker = ref<HTMLDialogElement>();
watch(() => keplrStore.choosing, (show) => {
  if (show) picker.value?.showModal();
  else picker.value?.close();
});
watch(() => blockchain.chainName, () => { keplrStore.choosing = false; });

async function connect(provider?: 'keplr' | 'pledge') {
  keplrStore.choosing = false;
  close();
  // The lanes share one chain-id, so Keplr connects to one of them at a time.
  if (home.value) {
    notice.show(`Open a ${edition.noun} first to connect your wallet.`, 'info');
    return;
  }
  const outcome = await keplrStore.connect(provider);
  if (!outcome.ok && outcome.message) notice.show(outcome.message, 'warn');
}

// Offers the lane of the page to Keplr, because the user asked. It becomes Keplr's entry only if Keplr holds none:
// Keplr keeps an entry it has, whichever lane added it, and asks the user before adding one.
async function add() {
  close();
  const outcome = await keplrStore.addLane(blockchain.current);
  if (!outcome.ok) {
    if (outcome.message) notice.show(outcome.message, 'warn');
    return;
  }
  notice.show(`Keplr now holds ${pageLane.value}.`);
}

// Asks Keplr which lane its entry came from, because the user asked. Keplr may ask the user to unlock it first.
async function check() {
  close();
  const outcome = await keplrStore.checkLane();
  if (outcome.ok && keplrStore.heldTitle) notice.show(`${keplrStore.walletName} is on ${keplrStore.heldTitle}.`);
  if (!outcome.ok && outcome.message) notice.show(outcome.message, 'warn');
}

function disconnect() {
  close();
  walletStore.disconnect();
}

async function copy() {
  try {
    await navigator.clipboard.writeText(address.value);
    notice.show('Address copied.');
  } catch (error) {
    notice.show('The browser did not allow the address to be copied.', 'warn');
  }
}
</script>

<template>
  <Teleport to="body">
    <dialog ref="picker" class="dialog wallet-picker" aria-labelledby="choose-provider" @close="keplrStore.choosing = false">
      <div class="dialog-h"><h2 id="choose-provider">Connect wallet</h2></div>
      <div class="dialog-b">
        <p>Choose which wallet shares your address for {{ pageLane }}. No signature is requested.</p>
        <button class="btn btn-primary" type="button" @click="connect('pledge')">Pledge Wallet</button>
        <button class="btn" type="button" @click="connect('keplr')">Keplr</button>
        <button class="btn" type="button" @click="keplrStore.choosing = false">Cancel</button>
      </div>
    </dialog>
  </Teleport>
  <span
    v-if="offLane"
    class="oceanbtn oceanbtn--off"
    :title="`${keplrStore.walletName} is on ${keplrStore.heldTitle}. This page is ${pageLane}.`"
  >
    <Icon icon="mdi:wallet-outline" class="text-base" />
    <span class="bt">{{ keplrStore.walletName }} on {{ offLaneTitle }}</span>
  </span>

  <button
    v-if="!address"
    type="button"
    class="oceanbtn oceanbtn--sea"
    :disabled="keplrStore.busy || staged"
    :title="staged ? 'Public launch pending' : undefined"
    @click="connect()"
  >
    <Icon icon="mdi:wallet-outline" class="text-base" />
    <span class="bt">{{ staged ? 'Launch pending' : keplrStore.label }}</span>
  </button>

  <template v-else>
    <button
      ref="anchor"
      type="button"
      class="oceanbtn oceanbtn--account"
      :class="{ 'oceanbtn--icon': narrow, 'oceanbtn--offlane': offLane }"
      :aria-label="narrow ? short : keplrStore.pledgeConnected ? 'Pledge Wallet account' : 'Keplr account'"
      :aria-expanded="open"
      @click="toggle"
    >
      <Icon v-if="narrow" icon="mdi:wallet-outline" class="text-base" />
      <span
        class="led"
        :class="keplrStore.holdsThisLane === 'no' ? 'led--warn' : 'led--live'"
      ></span>
      <span v-if="!narrow" class="mono">{{ short }}</span>
    </button>

    <div v-if="open" ref="panel" class="pop" :style="place">
      <div class="pop-h">
        <div class="pop-title">{{ keplrStore.walletName }}</div>
        <div class="pop-sub mono break-all">{{ address }}</div>
      </div>

      <!-- The lineage page has no lane of its own: its lane cards say where Keplr is. -->
      <div v-if="keplrStore.pledgeConnected" class="pop-note pop-note--info">
        <span v-if="keplrStore.heldTitle">
          Pledge Wallet is on {{ keplrStore.heldTitle }}.
          <template v-if="offLane">This page shows balances on {{ pageLane }}.</template>
        </span>
        <span v-else>Check which lane Pledge Wallet uses for balances.</span>
      </div>
      <div v-else-if="offLane" class="pop-note">
        <span class="n">!</span>
        <span>
          Keplr is on {{ keplrStore.heldTitle }}; this page is {{ pageLane }}. Balances here are read from this
          {{ edition.noun }} either way, so they can differ from what Keplr shows.
        </span>
      </div>
      <div v-else-if="home && keplrStore.holdsThisLane === 'no'" class="pop-note">
        <span class="n">!</span>
        <span v-if="keplrStore.heldLane">
          Keplr is on {{ keplrStore.heldTitle }}. This page marks that lane, and says how to change it.
        </span>
        <span v-else>
          Keplr’s entry is named {{ keplrStore.heldTitle }}, which is not a lane name. No lane is marked for it.
        </span>
      </div>
      <div v-else-if="keplrStore.canCheckLane && keplrStore.heldName === ''" class="pop-note pop-note--info">
        <span class="n">i</span>
        <span>Keplr holds no entry for this chain-id. Connecting adds the {{ edition.noun }} of this page.</span>
      </div>
      <div v-else-if="edition.sharedChainId && keplrStore.canCheckLane && !keplrStore.asked" class="pop-note pop-note--info">
        <span class="n">i</span>
        <span>Keplr has not been asked which lane its entry came from in this browser.</span>
      </div>

      <div class="pop-list">
        <button type="button" class="pop-row" @click="copy">
          <Icon icon="mdi:content-copy" class="text-base dim" />
          <span>Copy address</span>
        </button>
        <RouterLink
          class="pop-row"
          :to="`/${blockchain.chainName}/account/${address}`"
          @click="close"
        >
          <Icon icon="mdi:account-outline" class="text-base dim" />
          <span>Account</span>
        </RouterLink>
      </div>
      <div class="pop-list pop-list--div">
        <!-- Keplr is asked only because the user asked: it may ask to be unlocked. -->
        <button
          v-if="edition.sharedChainId && keplrStore.canCheckLane && (keplrStore.pledgeConnected || !keplrStore.asked)"
          type="button"
          class="pop-row"
          :disabled="keplrStore.busy"
          @click="check"
        >
          <Icon icon="mdi:refresh" class="text-base dim" />
          <span>{{ keplrStore.busy ? keplrStore.label : `Check which lane ${keplrStore.walletName} is on` }}</span>
        </button>
        <!-- A lane is offered, and becomes Keplr's entry only when Keplr holds none for the chain-id. -->
        <button
          v-if="edition.sharedChainId && !keplrStore.pledgeConnected && keplrStore.canCheckLane && (offLane || keplrStore.heldName === '')"
          type="button"
          class="pop-row"
          :disabled="keplrStore.busy"
          @click="add"
        >
          <Icon icon="mdi:plus-circle-outline" class="text-base dim" />
          <span>{{ keplrStore.busy ? 'Waiting for Keplr' : 'Add this lane to Keplr' }}</span>
        </button>
        <button v-else-if="!edition.sharedChainId || keplrStore.pledgeConnected || keplrStore.asked" type="button" class="pop-row" :disabled="keplrStore.busy" @click="connect()">
          <Icon icon="mdi:refresh" class="text-base dim" />
          <span>{{ keplrStore.busy ? keplrStore.label : 'Read the address again' }}</span>
        </button>
        <button type="button" class="pop-row" @click="disconnect">
          <Icon icon="mdi:logout" class="text-base dim" />
          <span>Disconnect</span>
        </button>
      </div>
    </div>
  </template>
</template>

<style scoped>
.wallet-picker { margin: auto; padding: 0; color: hsl(var(--text)); max-width: min(380px, 92vw); }
.wallet-picker::backdrop { background: rgb(0 0 0 / 50%); }
</style>
