<script lang="ts" setup>
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { Icon } from '@/plugins/icons';

import { useLanes, type LaneView } from '@/stores/useLanes';
import { useKeplr } from '@/stores/useKeplr';
import { useNotice } from '@/stores/useNotice';
import { useSearch } from '@/stores/useSearch';
import { useWalletStore } from '@/stores/useWalletStore';
import { LINEAGE, duration } from '@/libs/lanes';
import LineageChart from '@/components/charts/LineageChart.vue';
import type { Endpoint } from '@/types/chaindata';

const router = useRouter();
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

// The first live lane gives the block time for the drift label.
const blockMs = computed(() => lanes.lanes.find((item) => item.live)?.reading?.blockMs || 0);

const gap = computed(() => {
  const a = head(first.value);
  const b = head(second.value);
  return a && b ? a.height - b.height : null;
});
const chainId = computed(() => lanes.lanes.find((item) => item.live)?.reading?.chainId || '');
const activeSets = computed(() => [
  ...new Set(lanes.lanes.filter((item) => item.live).map((item) => item.reading?.activeSet || 0).filter(Boolean)),
]);

const links = [
  ['Join a network', 'Node setup, genesis, peers and snapshots', 'https://join.pledge.pfc.zone/'],
  ['Liquid staking', 'How xLUNA works, and what is still open', 'https://join.pledge.pfc.zone/liquid-staking/'],
  ['Network manifest', 'Image digests, endpoints and checksums', 'https://join.pledge.pfc.zone/network.json'],
  ['Chain source', 'Pledge branches v2.22.1, v2.23 and v3', 'https://github.com/PFC-Validator/pledge'],
  ['Explorer source', 'This explorer, as a Pledgeway fork of ping.pub', 'https://github.com/PFC-Validator/pledge-ping-pub'],
];

const drift = computed(() => [
  ['Head gap', gap.value === null ? '—' : `${number.format(Math.abs(gap.value))} blocks`],
  ['Time gap', gap.value ? `about ${duration(Math.abs(gap.value) * blockMs.value)}` : '—'],
  ['Chain ID', chainId.value],
  ['Genesis', 'Shared by every lane'],
  ['App hash', lanes.lanes.filter((item) => item.live).map((item) => `${item.reading?.appHash.slice(0, 8)}…`).join(' · ') || '—'],
  ['Active set', activeSets.value.length ? `${activeSets.value.join(' and ')} validators on each live lane` : '—'],
]);

// The row each lane shows for a field, or what stands in for it when the lane is not answering.
const release = (item: LaneView) => item.release?.version || (item.live ? '—' : 'Not published');
const height = (item: LaneView) => (item.live ? number.format(Number(item.reading?.height)) : 'No blocks yet');

function open(item: LaneView, connect: boolean) {
  // The lane's overview page connects once it is open and reading, because connecting reads its endpoints.
  if (connect) keplrStore.requestConnect(item.chainName);
  router.push(`/${item.chainName}`);
}

// Asks Keplr which lane its entry came from, because the user asked. Keplr may ask the user to unlock it first.
async function check() {
  const outcome = await keplrStore.checkLane();
  if (!outcome.ok && outcome.message) notice.show(outcome.message, 'warn');
}
</script>

<template>
  <div>
    <div class="pagehead">
      <div class="pagehead-main">
        <h1 class="display">Pledge Explorer</h1>
        <p class="sub">
          Live state of the three Pledge lanes, each read from its own node. One Phoenix lineage, three upgrade
          rehearsals.
        </p>
        <p v-if="keplrStore.heldName" class="sub keplr-line">
          <span class="keplr-dot" :style="held ? ink(heldVersion) : undefined"></span>
          <span
            >Keplr is on <strong>{{ keplrStore.heldTitle }}</strong
            ><template v-if="heldView && !heldView.live"
              >, which is {{ heldView.staged ? 'pending its launch' : 'not answering' }}</template
            ></span
          >
        </p>
        <p v-else-if="walletConnected" class="sub keplr-line">
          <span class="keplr-dot"></span>
          <span>
            Keplr is connected.
            <button type="button" class="linklike" :disabled="keplrStore.busy" @click="check">
              Check which lane Keplr is on
            </button>
          </span>
        </p>
      </div>
      <div class="actions">
        <button type="button" class="btn" @click="search.show()">
          <Icon icon="mdi:magnify" class="text-base" />Search
        </button>
        <button
          v-if="first?.live"
          type="button"
          class="btn btn-primary"
          @click="open(first, false)"
        >
          <Icon icon="mdi:arrow-right" class="text-base" />Open Pledge {{ first.version }}
        </button>
      </div>
    </div>

    <div class="cols cols-split">
      <section class="panel">
        <div class="panel-h">
          <h2><Icon icon="mdi:source-branch" class="text-base dim" />Phoenix lineage</h2>
          <span class="meta">Block height</span>
        </div>
        <div class="panel-b lineage-scroll">
          <LineageChart
            :v1="head(first)"
            :v2="head(second)"
            :v3="head(third)"
            :pending-name="third ? `Pledge ${third.version}` : ''"
            :block-ms="blockMs"
            :wallet="heldVersion"
          />
        </div>
        <div class="panel-f">
          <span>Pledge v1 and v2 share one chain-id and one genesis. Each dot is a lane’s latest block.</span>
        </div>
      </section>

      <section class="panel">
        <div class="panel-h">
          <h2><Icon icon="mdi:chart-bell-curve" class="text-base dim" />Lane drift</h2>
        </div>
        <dl class="kv panel-b">
          <template v-for="row in drift" :key="row[0]">
            <dt>{{ row[0] }}</dt>
            <dd><span class="mono">{{ row[1] }}</span></dd>
          </template>
        </dl>
        <p class="note px-4">
          Both live lanes carry Phoenix application state forward from height
          <span class="mono">{{ number.format(LINEAGE.phoenixFork) }}</span
          >. Pledge v2 runs on Pledge v1’s line until <span class="mono">{{ number.format(LINEAGE.v2Cut) }}</span
          >, then follows its own.
        </p>
      </section>
    </div>

    <section class="panel mt-3">
      <div class="panel-h">
        <h2><Icon icon="mdi:tune-variant" class="text-base dim" />Compare lanes</h2>
      </div>
      <div class="tscroll">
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
            <tr>
              <th scope="row">Status</th>
              <td v-for="item in lanes.lanes" :key="item.chainName">
                <span class="status" :class="{ 'status--idle': !item.live }">
                  <span class="led" :class="item.live ? '' : item.staged ? 'led--idle' : 'led--danger'"></span>{{
                    item.live ? 'Live' : item.staged ? 'Launch pending' : 'Unreachable'
                  }}
                </span>
              </td>
            </tr>
            <!-- Every lane shares one chain-id, so Keplr holds one entry. The lane it is on is marked here. -->
            <tr v-if="keplrStore.heldName">
              <th scope="row">Keplr</th>
              <td v-for="item in lanes.lanes" :key="item.chainName">
                <span v-if="heldVersion === item.version" class="keplr-tag" :style="ink(item.version)">
                  <Icon icon="mdi:wallet-outline" class="text-sm" />Keplr is here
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
              <th scope="row">Height</th>
              <td v-for="item in lanes.lanes" :key="item.chainName">
                <span :class="item.live ? 'mono' : 'dim'">{{ height(item) }}</span>
              </td>
            </tr>
            <tr>
              <th scope="row">API</th>
              <td v-for="item in lanes.lanes" :key="item.chainName">
                <span class="mono">{{ hosts(item.chain?.endpoints?.rest) }}</span>
              </td>
            </tr>
            <tr>
              <th scope="row">RPC</th>
              <td v-for="item in lanes.lanes" :key="item.chainName">
                <span class="mono">{{ hosts(item.chain?.endpoints?.rpc) }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="keplrStore.heldName" class="note px-4">
        Keplr keeps one entry for this chain-id, and does not let a page replace it. To put it on another lane,
        remove the chain in Keplr and connect from that lane’s page.
      </p>
    </section>

    <div class="cols cols-3">
      <section
        v-for="item in lanes.lanes"
        :key="item.chainName"
        class="panel"
        :class="{ 'panel--keplr': heldVersion === item.version }"
        :style="heldVersion === item.version ? ink(item.version) : undefined"
      >
        <div class="panel-h">
          <h2>Pledge {{ item.version }} · {{ item.tag }}</h2>
          <span class="status" :class="{ 'status--idle': !item.live }">
            <span class="led" :class="item.live ? '' : item.staged ? 'led--idle' : 'led--danger'"></span>{{
              item.live ? 'Live' : item.staged ? 'Launch pending' : 'Unreachable'
            }}
          </span>
        </div>
        <div v-if="heldVersion === item.version" class="keplr-strip" :style="ink(item.version)">
          <Icon icon="mdi:wallet-outline" class="text-base" />
          <span>Keplr is on this lane<template v-if="!item.live">, which is {{ item.staged ? 'pending its launch' : 'not answering' }}</template></span>
        </div>
        <div class="panel-b">
          <p class="muted">{{ item.role }}</p>
          <div class="gap"></div>
          <dl class="kv">
            <dt>Release</dt>
            <dd><span class="mono">{{ release(item) }}</span></dd>
            <dt>Consensus</dt>
            <dd>{{ item.consensus }}</dd>
            <dt>Height</dt>
            <dd>
              <span :class="item.live ? 'mono' : 'dim'">{{ height(item) }}</span>
            </dd>
            <dt>Public RPC</dt>
            <dd>
              <span class="mono">{{ host(item.chain?.endpoints?.rpc?.[0]?.address) || '—' }}</span>
            </dd>
          </dl>
        </div>
        <div class="panel-f">
          <div class="actions">
            <button
              v-if="item.live"
              type="button"
              class="btn btn-primary"
              @click="open(item, false)"
            >
              <Icon icon="mdi:arrow-right" class="text-base" />Open lane
            </button>
            <button v-else type="button" class="btn" disabled title="Public launch pending">Open lane</button>
            <!-- Connecting reads an address and leaves Keplr's entry as it is: a page cannot replace one. -->
            <button
              v-if="heldVersion === item.version"
              type="button"
              class="btn"
              disabled
              title="Keplr already holds this lane"
            >
              <Icon icon="mdi:wallet-check-outline" class="text-base" />In Keplr
            </button>
            <button v-else-if="item.live" type="button" class="btn" @click="open(item, true)">
              <Icon icon="mdi:wallet-outline" class="text-base" />Connect Keplr
            </button>
          </div>
          <span>{{
            item.live
              ? `Block time ${((item.reading?.blockMs || 0) / 1000).toFixed(1)} s`
              : 'Endpoints, peers and snapshot are published when the lane opens'
          }}</span>
        </div>
      </section>
    </div>

    <div class="cols cols-split">
      <section class="panel">
        <div class="panel-h"><h2><Icon icon="mdi:magnify" class="text-base dim" />Search</h2></div>
        <div class="panel-b">
          <button type="button" class="input input--btn" @click="search.show()">
            Search a block height, transaction hash or address
          </button>
          <p class="note">Search covers the lane you have open. Press <span class="keycap">⌘ K</span> anywhere.</p>
        </div>
      </section>

      <section class="panel">
        <div class="panel-h"><h2><Icon icon="mdi:book-open-outline" class="text-base dim" />Beyond the explorer</h2></div>
        <ul class="list panel-b panel-b--flush">
          <li v-for="link in links" :key="link[2]" class="li">
            <a class="li-main" :href="link[2]" target="_blank" rel="noopener noreferrer">
              <span class="li-title">{{ link[0] }}</span>
              <span class="li-sub">{{ link[1] }}</span>
            </a>
            <Icon icon="mdi:open-in-new" class="text-base dim" />
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
