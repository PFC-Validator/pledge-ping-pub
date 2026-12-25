<script lang="ts" setup>
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { Icon } from '@/plugins/icons';

import { useLanes, type LaneView } from '@/stores/useLanes';
import { useKeplr } from '@/stores/useKeplr';
import { useNotice } from '@/stores/useNotice';
import { useSearch } from '@/stores/useSearch';
import { useWalletStore } from '@/stores/useWalletStore';
import { LINEAGE } from '@/libs/lanes';
import LaneActivity from '@/components/charts/LaneActivity.vue';
import LineageChart from '@/components/charts/LineageChart.vue';
import type { Endpoint } from '@/types/chaindata';

const router = useRouter();
const platform = navigator.userAgent;
const lanes = useLanes();
const keplrStore = useKeplr();
const notice = useNotice();
const search = useSearch();
const wallet = useWalletStore();

const number = new Intl.NumberFormat('en-US');

const host = (address?: string) => {
  if (!address) return '';
  try {
    return new URL(address).host;
  } catch (error) {
    return address;
  }
};
const hosts = (endpoints?: Endpoint[]) => (endpoints || []).map((x) => host(x.address)).join(', ');

const lane = (version: string) => lanes.lanes.find((item) => item.version === version);
// Every lane shares one chain-id, so Keplr holds a single entry, on whichever lane added it. It is shown in
// that lane's own colour wherever a lane is named on this page.
const held = computed(() => keplrStore.heldLane);
const heldVersion = computed(() => held.value?.version || '');
const heldView = computed(() => lane(heldVersion.value));
const ink = (version: string) => ({ '--sw': `var(--lane-ink-${version})` });
// A wallet that was connected before Keplr was ever asked which lane its entry came from can ask here.
const walletConnected = computed(() => !!wallet.currentAddress);
const head = (item?: LaneView) =>
  item?.live ? { name: `Pledge ${item.version}`, height: Number(item.reading?.height || 0), version: item.version } : null;
const first = computed(() => lane('v1'));
const second = computed(() => lane('v2'));
const third = computed(() => lane('v3'));

const gap = computed(() => {
  const a = head(first.value);
  const b = head(second.value);
  return a && b ? a.height - b.height : null;
});
const chainId = computed(() => lanes.lanes.find((item) => item.live)?.reading?.chainId || '');
const timeGap = computed(() => {
  const a = Date.parse(first.value?.reading?.time || '');
  const b = Date.parse(second.value?.reading?.time || '');
  return Number.isFinite(a - b) ? (Math.abs(a - b) / 1000).toFixed(2) + ' s' : '—';
});

const links = [
  ['What’s new in v2.23', 'Terra’s next release in plain words, and what is live on Pledge v2', '/pledge-2/release'],
  ['Join a network', 'Node setup, genesis, peers and snapshots', 'https://join.pledge.pfc.zone/'],
  ['Pledge Wallet', 'Sign and export a Pledge-3 test transaction offline', 'https://wallet.pledge.pfc.zone/'],
  ['Pledge Streamer', 'Run a block reader, generate signals and archive history', 'https://streamer.pledge.pfc.zone/'],
  ['xLUNA guide', 'How native liquid staking works on Pledge v2', 'https://join.pledge.pfc.zone/liquid-staking/'],
  ['Network manifest', 'Image digests, endpoints and checksums', 'https://join.pledge.pfc.zone/network.json'],
  ['Chain source', 'Pledge branches v2.22.1, v2.23 and v3', 'https://github.com/PFC-Validator/pledge'],
  ['Explorer source', 'Pledgeway’s version of ping.pub', 'https://github.com/PFC-Validator/pledge-ping-pub'],
];

const comparison = computed(() => [
  ['Chain ID', chainId.value || '—'],
  ['Phoenix state', number.format(LINEAGE.phoenixState)],
  ['v2 snapshot', number.format(LINEAGE.v2Cut)],
  ['v2.23-rc5 upgrade', number.format(LINEAGE.v2Upgrade)],
  ['Height gap', gap.value === null ? '—' : number.format(Math.abs(gap.value)) + ' blocks'],
  ['Timestamp gap', timeGap.value],
]);

const release = (item: LaneView) => item.release?.version || (item.staged ? 'Not published' : '—');

function open(item: LaneView, connect: boolean) {
  // The lane's overview page connects once it is open and reading, because connecting reads its endpoints.
  if (connect) keplrStore.requestConnect(item.chainName);
  router.push(`/${item.chainName}`);
}

// Asks Keplr which lane its entry came from, because the user asked. Keplr may ask the user to unlock it first.
async function check() {
  const outcome = await keplrStore.checkLane();
  if (outcome.ok && keplrStore.heldTitle) notice.show(`${keplrStore.walletName} is on ${keplrStore.heldTitle}.`);
  if (!outcome.ok && outcome.message) notice.show(outcome.message, 'warn');
}
</script>

<template>
  <div class="overview">
    <div class="pagehead">
      <div class="pagehead-main">
        <div class="testnet-title">
          <img src="/luna.svg" width="80" height="80" alt="" />
          <div>
            <div class="lineage-label">Terra Phoenix <span></span> Testnets</div>
            <h1 class="display">Pledge Explorer</h1>
          </div>
        </div>
        <p class="sub">Compare block production across the three Pledge test networks.</p>
        <p v-if="keplrStore.canCheckLane && keplrStore.heldName" class="sub keplr-line">
          <span class="keplr-dot" :style="held ? ink(heldVersion) : undefined"></span>
          <span
            >{{ keplrStore.walletName }} is on <strong>{{ keplrStore.heldTitle }}</strong
            ><template v-if="heldView && !heldView.live"
              >, which is {{ heldView.staged ? 'pending its launch' : 'not answering' }}</template
            ></span
          >
        </p>
        <p v-else-if="walletConnected && keplrStore.canCheckLane" class="sub keplr-line">
          <span class="keplr-dot"></span>
          <span>
            {{ keplrStore.walletName }} is connected.
            <button type="button" class="linklike" :disabled="keplrStore.busy" @click="check">
              Check which lane {{ keplrStore.walletName }} is on
            </button>
          </span>
        </p>
      </div>
      <button type="button" class="lookup" aria-haspopup="dialog" @click="search.show()">
        <Icon icon="mdi:magnify" class="text-xl" />
        Search height, hash or address
        <span class="keycap">{{ /Mac/.test(platform) ? '⌘ K' : 'Ctrl K' }}</span>
      </button>
    </div>

    <LaneActivity />

    <div class="cols cols-split">
      <section class="panel">
        <div class="panel-h">
          <h2><Icon icon="mdi:source-branch" class="text-base dim" />Testnet history</h2>
          <span class="meta">Block height</span>
        </div>
        <div v-if="lanes.liveCount" class="panel-b lineage-scroll">
          <LineageChart
            :v1="head(first)"
            :v2="head(second)"
            :v3="head(third)"
            :pending-name="third ? `Pledge ${third.version}` : ''"
            :wallet="heldVersion"
          />
        </div>
        <div v-else class="no-heads">
          <svg viewBox="0 0 400 90" aria-hidden="true">
            <path v-for="i in 17" :key="i"
              :d="`M0 ${25+i*2} C120 ${25+i*2} 116 ${86-i*3} 190 45 S286 ${5+i*4} 400 ${23+i*2}`"
              stroke="currentColor" fill="none" stroke-width=".85" />
            <circle cx="190" cy="45" r="10" fill="hsl(var(--panel))" stroke="currentColor" />
            <circle cx="190" cy="45" r="5" fill="hsl(var(--warn))" />
          </svg>
          <h3>{{ lanes.lanes.some(item => item.reading?.failed && !item.staged) ? 'No current block heights' : 'Reading the testnets…' }}</h3>
          <p>The chart appears when a node answers. The explorer retries automatically.</p>
        </div>
        <div v-if="lanes.liveCount" class="panel-f">
          <span>Pledge v1 started with Phoenix state from block {{ number.format(LINEAGE.phoenixState) }}. A filled dot marks the latest block on each testnet. A dashed line marks a planned testnet.</span>
        </div>
      </section>

      <section class="panel">
        <div class="panel-h">
          <h2><Icon icon="mdi:chart-bell-curve" class="text-base dim" />Pledge v1 and v2</h2>
        </div>
        <dl class="kv panel-b">
          <template v-for="row in comparison" :key="row[0]">
            <dt>{{ row[0] }}</dt>
            <dd><span class="mono">{{ row[1] }}</span></dd>
          </template>
        </dl>
        <p class="note px-4">
          {{ gap === null ? 'Both testnets must answer before their heights and times can be compared.' : 'The testnets produce blocks independently. The time gap compares their latest blocks.' }}
        </p>
      </section>
    </div>

    <section class="panel mt-3">
      <div class="panel-h">
        <h2><Icon icon="mdi:tune-variant" class="text-base dim" />Testnet details</h2>
      </div>
      <div class="tscroll" tabindex="0" role="region" aria-label="Compare testnet details">
        <table class="cmp">
          <thead>
            <tr>
              <th scope="col"><span class="sr-only">Field</span></th>
              <th v-for="item in lanes.lanes" :key="item.chainName" scope="col">
                <RouterLink :to="`/${item.chainName}`">Pledge {{ item.version }}</RouterLink>
              </th>
            </tr>
          </thead>
          <tbody>
            <!-- Every lane shares one chain-id, so Keplr holds one entry. The lane it is on is marked here. -->
            <tr v-if="keplrStore.canCheckLane && keplrStore.heldName">
              <th scope="row">{{ keplrStore.walletName }}</th>
              <td v-for="item in lanes.lanes" :key="item.chainName">
                <span v-if="heldVersion === item.version" class="keplr-tag" :style="ink(item.version)">
                  <Icon icon="mdi:wallet-outline" class="text-sm" />{{ keplrStore.walletName }} is here
                </span>
                <span v-else class="dim">—</span>
              </td>
            </tr>
            <tr>
              <th scope="row">Rehearsal</th>
              <td v-for="item in lanes.lanes" :key="item.chainName">{{ item.rehearsal }}</td>
            </tr>
            <tr>
              <th scope="row">Release</th>
              <td v-for="item in lanes.lanes" :key="item.chainName"><span class="mono">{{ release(item) }}</span></td>
            </tr>
            <tr>
              <th scope="row">Consensus</th>
              <td v-for="item in lanes.lanes" :key="item.chainName">{{ item.consensus }}</td>
            </tr>
            <tr>
              <th scope="row">App hash</th>
              <td v-for="item in lanes.lanes" :key="item.chainName" class="mono" :title="item.reading?.appHash">
                {{ item.reading?.appHash ? item.reading.appHash.slice(0, 12) + '…' : '—' }}
              </td>
            </tr>
            <tr>
              <th scope="row">API</th>
              <td v-for="item in lanes.lanes" :key="item.chainName">
                <span class="mono">{{ hosts(item.chain?.endpoints?.rest) || '—' }}</span>
              </td>
            </tr>
            <tr>
              <th scope="row">RPC</th>
              <td v-for="item in lanes.lanes" :key="item.chainName">
                <span class="mono">{{ hosts(item.chain?.endpoints?.rpc) || '—' }}</span>
              </td>
            </tr>
            <tr>
              <th scope="row">Access</th>
              <td v-for="item in lanes.lanes" :key="item.chainName">
                <div class="actions">
                  <RouterLink class="btn" :to="'/' + item.chainName">Open testnet</RouterLink>
                  <RouterLink v-if="item.chain?.features?.includes('liquid-staking')" class="btn" :to="'/' + item.chainName + '/liquid-staking'">Liquid staking</RouterLink>
                  <button v-if="item.live && heldVersion !== item.version" type="button" class="btn" @click="open(item, true)">
                    <Icon icon="mdi:wallet-outline" class="text-base" />Connect wallet
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="!keplrStore.pledgeConnected && keplrStore.canCheckLane && keplrStore.heldName" class="note px-4">
        Keplr keeps one entry for this chain-id, and does not let a page replace it. To put it on another lane,
        remove the chain in Keplr and connect from that lane’s page.
      </p>
    </section>

    <section class="panel resources">
      <div class="panel-h"><h2>Beyond the explorer</h2></div>
        <ul class="list panel-b panel-b--flush">
          <li v-for="link in links" :key="link[2]" class="li">
            <RouterLink v-if="link[2].startsWith('/')" class="li-main" :to="link[2]">
              <span class="li-title">{{ link[0] }}</span>
              <span class="li-sub">{{ link[1] }}</span>
            </RouterLink>
            <a v-else class="li-main" :href="link[2]" target="_blank" rel="noopener noreferrer">
              <span class="li-title">{{ link[0] }}</span>
              <span class="li-sub">{{ link[1] }}</span>
            </a>
            <Icon :icon="link[2].startsWith('/') ? 'mdi:arrow-right' : 'mdi:open-in-new'" class="text-base dim" />
          </li>
        </ul>
    </section>
  </div>
</template>
