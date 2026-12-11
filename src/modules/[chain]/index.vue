<script lang="ts" setup>
import { computed, onMounted, ref, watch } from 'vue';
import dayjs from 'dayjs';
import { Icon } from '@/plugins/icons';

import { useBankStore, useBaseStore, useBlockchain, useEndpoint, useFormatter, useGovStore, useMarket, useMintStore, useParamStore, useStakingStore, useWalletStore } from '@/stores';
import { useKeplr } from '@/stores/useKeplr';
import { useLanes } from '@/stores/useLanes';
import { useNotice } from '@/stores/useNotice';
import { laneOf } from '@/libs/lanes';
import { consensusAddress } from '@/libs/validators';
import { percent, span } from '@/libs/format';
import { exponentOf, figure as quantity } from '@/libs/tokens';
import { useActiveSet } from '@/composables/useActiveSet';
import { useWorth } from '@/composables/useWorth';
import BlockRelay from '@/components/charts/BlockRelay.vue';
import BlocksTable from '@/components/BlocksTable.vue';
import CoinLines from '@/components/CoinLines.vue';
import MarketPanel from '@/components/MarketPanel.vue';
import type { Endpoint } from '@/types/chaindata';
import type { Block, Coin, GovProposal, Validator } from '@/types';
import { isCommit } from '@/libs/misc';
import { edition } from '@/libs/edition';

const props = defineProps(['chain']);

const blockchain = useBlockchain();
const base = useBaseStore();
const endpoint = useEndpoint();
const staking = useStakingStore();
const gov = useGovStore();
const paramStore = useParamStore();
const wallet = useWalletStore();
const format = useFormatter();
const keplrStore = useKeplr();
const lanes = useLanes();
const notice = useNotice();
const mint = useMintStore();
const bank = useBankStore();
const market = useMarket();
const worth = useWorth();

const number = new Intl.NumberFormat('en-US');

const lane = computed(() => laneOf(blockchain.chainName));
const title = computed(() =>
  lane.value ? `Pledge ${lane.value.version}` : blockchain.current?.prettyName || blockchain.chainName,
);
const tag = computed(() => lane.value?.tag || '');
const role = computed(() => lane.value?.role || '');

// A staged lane shows what is known about it until its API answers with a block.
const live = computed(() => lanes.readings[blockchain.chainName]?.failed === false);
const pending = computed(() => !!lane.value?.staged && !live.value);
// The light of the lane's title, as on every page: out while it answers, idle while it is being asked or staged,
// red once it has stayed silent.
const headLed = computed(() => (base.connected ? '' : endpoint.silent && !lane.value?.staged ? 'led--danger' : 'led--idle'));

// The shell loads the chain's stores when it opens the lane. Two things shown here are not among them, the
// node's own information and the connected account, and both need the chain's client, which exists once an
// endpoint has been chosen.
async function load() {
  for (let i = 0; i < 50 && !base.hasRpc; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  wallet.loadMyAsset();
  paramStore.handleAbciInfo();
}

onMounted(load);

const currName = ref('');
blockchain.$subscribe((m, s) => {
  if (s.chainName !== currName.value) {
    currName.value = s.chainName;
    load();
  }
});

// A connect asked for from another page runs here, once this lane is open and its API answers.
watch(
  [() => keplrStore.pending, () => base.connected],
  ([pending, connected]) => {
    if (pending && pending === blockchain.chainName && connected) {
      keplrStore.pending = '';
      connect();
    }
  },
  { immediate: true },
);

/* ---------- the latest block ---------- */

const block = computed(() => base.latest?.block);
const height = computed(() => block.value?.header?.height || '');
const signatures = computed(() => block.value?.last_commit?.signatures || []);
// A signature is told from the other entries by its flag. See isCommit.
const committed = computed(() => signatures.value.filter((s) => isCommit(s.block_id_flag)).length);
const txCount = computed(() => block.value?.data?.txs?.length || 0);
// The mean time between blocks, once the app has seen two of them. Until then the store holds a placeholder.
const blockSeconds = computed(() => {
  const first = base.earliest?.block?.header;
  const last = block.value?.header;
  if (!first?.height || !last?.height || first.height === last.height) return null;
  return base.blocktime / 1000;
});
const blockTime = computed(() => (blockSeconds.value === null ? '—' : blockSeconds.value.toFixed(1)));
const blockAge = computed(() => (block.value?.header?.time ? dayjs(block.value.header.time).fromNow() : ''));
const blockClock = computed(() =>
  block.value?.header?.time
    ? `${new Date(block.value.header.time).toISOString().replace('T', ' ').slice(0, 19)} UTC`
    : '',
);
const blockId = computed(() => base.latest?.block_id?.hash || '');
const appHash = computed(() => block.value?.header?.app_hash || '');

const host = (address?: string) => {
  if (!address) return '';
  try {
    return new URL(address).host;
  } catch (error) {
    return address;
  }
};

const hosts = (endpoints?: Endpoint[]) => (endpoints || []).map((x) => host(x.address)).join(', ');
// A host that does not fit on one line breaks after a dot, rather than being cut short.
const dotted = (text: string) => text.replace(/\./g, '.\u200B');

/* ---------- validators ---------- */

const { active, power, share, rank } = useActiveSet();
const proposer = computed(() =>
  active.value.find((v) => consensusAddress(v) === block.value?.header?.proposer_address),
);
const monogram = (v: Validator) => (v.description?.moniker || '?').trim().slice(0, 2).toUpperCase();
// How much of the active set's voting power signed the latest block.
const signedPower = computed(() => {
  const names = new Set(signatures.value.filter((s) => isCommit(s.block_id_flag)).map((s) => s.validator_address));
  return active.value.filter((v) => names.has(consensusAddress(v))).reduce((sum, v) => sum + share(v), 0);
});

const recent = computed(() => [...base.recents].reverse().slice(0, 7));

// The validators the overview lists, the most powerful first. A chain with a large active set lists its first
// few; the rest are on the staking page.
const LISTED = 8;
const listed = computed(() => active.value.slice(0, LISTED));
const unlisted = computed(() => active.value.length - listed.value.length);

/* ---------- governance, node, stake ---------- */

// Whether the lane has answered with the proposals in vote: until it has, none being on show says nothing.
const votingRead = computed(() => !!gov.proposals['2']);
const voting = computed(() => gov.proposals['2']?.proposals || []);
const proposal = computed(() => voting.value[0]);
// The API names a proposal `id`; the type carries the older `proposal_id`.
const proposalId = computed(() =>
  String(
    (proposal.value as (GovProposal & { id?: string }) | undefined)?.id || proposal.value?.proposal_id || '',
  ),
);

function tallyOf(t: Record<string, string> | undefined) {
  const total = ['yes', 'no', 'abstain', 'no_with_veto'].reduce((sum, key) => sum + Number(t?.[key] || 0), 0);
  const pct = (key: string) => (total ? (Number(t?.[key] || 0) / total) * 100 : 0);
  return { yes: pct('yes'), no: pct('no'), abstain: pct('abstain'), veto: pct('no_with_veto') };
}
// A proposal in voting has no tally of its own in the list. Its running tally is a document of its own,
// read here whenever the proposal shown changes.
const tally = ref({ yes: 0, no: 0, abstain: 0, veto: 0 });
watch(
  proposalId,
  async (id) => {
    tally.value = { yes: 0, no: 0, abstain: 0, veto: 0 };
    if (!id) return;
    try {
      const result = await blockchain.rpc.getGovProposalTally(id);
      tally.value = tallyOf(result?.tally);
    } catch (error) {
      // The panel shows the proposal without its tally.
    }
  },
  { immediate: true },
);
const pct = (v: number) => `${v.toFixed(1)}%`;

/* ---------- staking, and the community pool ---------- */

// The staking token, as the chain's own file names and counts it.
const bond = computed(() => staking.params?.bond_denom || blockchain.current?.assets?.[0]?.base || '');
const own = computed(() => blockchain.current?.assets?.find((x) => x.base === bond.value));
const unit = computed(() => own.value?.symbol || bond.value.toUpperCase());
const scale = computed(() => 10 ** (own.value ? exponentOf(own.value) : 6));
const inTokens = (base: number) => quantity(base / scale.value);
const bonded = computed(() => Number(staking.pool?.bonded_tokens || 0));
const supply = computed(() => Number(bank.supply?.amount || 0));

// What the mint module provides for a year, read as the overview opens and again for another endpoint.
const provisions = ref(0);
// What governance may spend: the distribution module's community pool, or null until it has answered.
const pool = ref<Coin[] | null>(null);
watch(
  () => blockchain.rpc,
  async (rpc) => {
    provisions.value = 0;
    pool.value = null;
    if (!rpc) return;
    const mine = rpc;
    const [year, held] = await Promise.all([
      rpc.getMintAnnualProvisions().catch(() => null),
      rpc.getDistributionCommunityPool().catch(() => null),
    ]);
    // Another chain, or another endpoint, was opened while these were being read.
    if (mine !== blockchain.rpc) return;
    provisions.value = Number(year?.annual_provisions || 0);
    pool.value = held?.pool || [];
  },
  { immediate: true },
);
const poolWorth = computed(() => worth.of(pool.value || undefined));
worth.track(() => pool.value || undefined);

// What a year of rewards comes to on a stake, before commission: what the mint module provides in a year, over
// the tokens bonded. Where the provisions were not returned they are taken as the inflation over the supply.
const year = computed(() =>
  provisions.value > 0 ? provisions.value : supply.value > 0 && Number(mint.inflation) > 0 ? Number(mint.inflation) * supply.value : 0,
);
const apr = computed(() => (year.value > 0 && bonded.value > 0 ? (year.value / bonded.value) * 100 : null));
// How much of the token is bonded.
const bondedRate = computed(() => (supply.value > 0 && bonded.value > 0 ? Math.min((bonded.value / supply.value) * 100, 100) : null));
// The commission of the active set: its average, and the least any of its validators charges.
const commission = computed(() => {
  const rates = active.value
    .map((v) => Number(v.commission?.commission_rates?.rate))
    .filter((rate) => Number.isFinite(rate) && rate >= 0);
  if (!rates.length) return null;
  return { mean: (rates.reduce((sum, rate) => sum + rate, 0) / rates.length) * 100, least: Math.min(...rates) * 100 };
});
const unbonding = computed(() => span(staking.params?.unbonding_time));
// The most the overview lists of the community pool; the page lists it whole.
const POOL_SHOWN = 4;
const poolShown = computed(() => (pool.value || []).slice(0, POOL_SHOWN));

// The node info arrives as a list of name and value pairs.
function field(items: unknown, key: string) {
  const list = Array.isArray(items) ? (items as { subtitle: string; value: unknown }[]) : [];
  return String(list.find((x) => x.subtitle === key)?.value ?? '');
}
const release = computed(() => ({
  version: field(paramStore.appVersion.items, 'version'),
  commit: field(paramStore.appVersion.items, 'git_commit'),
  sdk: field(paramStore.appVersion.items, 'cosmos_sdk_version'),
  go: field(paramStore.appVersion.items, 'go_version').replace(/^go version /, ''),
  comet: field(paramStore.nodeVersion.items, 'version'),
}));

const needs = [
  ['Public API', 'An endpoint the browser may read, allowed for this site'],
  ['Public RPC', 'For wallets. The explorer hands it to Keplr'],
  ['Peers', 'Persistent peers for this lane’s own network'],
  ['Snapshot', 'A verified snapshot with a published receipt'],
];

// What connecting Keplr means on this page. That the lanes share one chain-id is said where they do.
const rules = [
  [
    'One signature',
    'Only a vote is signed, in Keplr, from a proposal’s page. The explorer sends it to the lane being viewed.',
  ],
  ...(edition.sharedChainId
    ? [['One lane at a time', 'The lanes share one chain-id, so Keplr keeps a single Pledge network.']]
    : []),
  ['Keys stay in Keplr', 'The explorer receives an address, and hands Keplr a vote to sign. The key never leaves it.'],
];
// Keplr holding an entry added from another lane can only come of chains sharing one chain-id.
const offLane = computed(() => edition.sharedChainId && keplrStore.holdsThisLane === 'no');

async function connect() {
  const outcome = await keplrStore.connect();
  if (!outcome.ok && outcome.message) notice.show(outcome.message, 'warn');
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    notice.show('Copied.');
  } catch (error) {
    notice.show('The browser did not allow the copy.', 'warn');
  }
}
</script>

<template>
  <div>
    <div class="pagehead">
      <div class="pagehead-main">
        <h1>
          <span class="status" :class="{ 'status--idle': headLed === 'led--idle', 'status--danger': headLed === 'led--danger' }">
            <span class="led" :class="headLed"></span>{{ title }}
          </span>
          <span v-if="tag" class="dim">· {{ tag }}</span>
        </h1>
        <p v-if="role" class="sub">{{ role }}</p>
      </div>
      <div v-if="!pending && (blockchain.current?.treasury || !wallet.currentAddress)" class="actions">
        <!-- The treasury is an address of the lane, with a page of its own. -->
        <RouterLink v-if="blockchain.current?.treasury" class="btn" :to="`/${chain}/treasury`">
          <Icon icon="mdi:bank-outline" class="text-base" />{{ blockchain.current.treasury.label }}
        </RouterLink>
        <button v-if="!wallet.currentAddress" type="button" class="btn btn-primary" :disabled="keplrStore.busy" @click="connect">
          <Icon icon="mdi:wallet-outline" class="text-base" />
          {{ keplrStore.busy ? 'Waiting for Keplr' : 'Connect Keplr' }}
        </button>
      </div>
    </div>

    <!-- A staged lane, before its API answers -->
    <!-- The shell carries the banner that says the lane is not answering. -->
    <template v-if="pending">
      <div class="cols cols-2">
        <section class="panel">
          <div class="panel-h"><h2>What is known</h2></div>
          <dl class="kv panel-b">
            <dt>Rehearsal</dt>
            <dd>{{ role }}</dd>
            <dt>Chain ID</dt>
            <dd><span class="mono">{{ blockchain.current?.chainId }}</span></dd>
            <dt>Release</dt>
            <dd>
              <span class="mono">{{ lanes.releases[blockchain.chainName]?.version || 'Not published' }}</span>
            </dd>
            <dt>API</dt>
            <dd class="mono">{{ hosts(blockchain.current?.endpoints?.rest) || '—' }}</dd>
            <dt>RPC</dt>
            <dd class="mono">{{ hosts(blockchain.current?.endpoints?.rpc) || '—' }}</dd>
          </dl>
        </section>
        <section class="panel">
          <div class="panel-h"><h2>What the explorer needs</h2></div>
          <ul class="list panel-b panel-b--flush">
            <li v-for="need in needs" :key="need[0]" class="li">
              <span class="li-main">
                <span class="li-title">{{ need[0] }}</span>
                <span class="li-sub li-sub--wrap">{{ need[1] }}</span>
              </span>
              <Icon icon="mdi:clock-outline" class="text-base dim" />
            </li>
          </ul>
        </section>
      </div>
      <div class="cols">
        <section class="panel">
          <div class="panel-b">
            <p class="muted">Compare the live lanes while {{ title }} is staged.</p>
            <div class="gap-s"></div>
            <RouterLink to="/" class="btn">
              <Icon icon="mdi:arrow-left" class="text-base" />Compare lanes
            </RouterLink>
          </div>
        </section>
      </div>
    </template>

    <template v-else>
      <dl class="readout">
        <div>
          <dt>Height</dt>
          <dd class="lead">
            <RouterLink v-if="height" :to="`/${chain}/block/${height}`">{{ number.format(Number(height)) }}</RouterLink>
            <span v-else class="dim">—</span>
          </dd>
        </div>
        <div>
          <dt>Block time</dt>
          <dd>{{ blockTime }} <small v-if="blockSeconds !== null">s</small></dd>
        </div>
        <div>
          <dt>Signatures</dt>
          <dd>{{ block ? committed : '—' }} <small v-if="block">of {{ signatures.length }}</small></dd>
        </div>
        <div>
          <dt>Last block</dt>
          <dd>{{ blockAge || '—' }}</dd>
        </div>
        <div>
          <dt>API endpoint</dt>
          <dd class="wrap" :title="'Switch from the rail above'">{{ dotted(host(blockchain.endpoint?.address)) }}</dd>
        </div>
        <div>
          <dt>Chain ID</dt>
          <dd>{{ block?.header?.chain_id || blockchain.current?.chainId }}</dd>
        </div>
      </dl>

      <div class="cols cols-split">
        <section class="panel">
          <div class="panel-h">
            <h2><Icon icon="mdi:lightning-bolt-outline" class="text-base dim" />Latest block</h2>
            <RouterLink v-if="height" class="meta" :to="`/${chain}/block/${height}`">#{{ number.format(Number(height)) }}</RouterLink>
          </div>
          <div class="panel-b two">
            <div><BlockRelay /></div>
            <dl class="kv">
              <dt>Proposer</dt>
              <dd>
                <span v-if="proposer" class="who">
                  <span class="mg">{{ monogram(proposer) }}</span>
                  <span class="who-text">
                    <RouterLink class="who-name" :to="`/${chain}/staking/${proposer.operator_address}`">{{
                      proposer.description?.moniker || proposer.operator_address
                    }}</RouterLink>
                    <span class="who-sub">Rank {{ rank(proposer) }} · {{ pct(share(proposer) * 100) }} of voting power</span>
                  </span>
                </span>
                <span v-else class="dim">—</span>
              </dd>
              <dt>Signatures</dt>
              <dd>
                <!-- Nothing can be said of the active set until it is read. -->
                <template v-if="block && active.length"
                  >{{ committed }} of {{ active.length }} validators<br />
                  <span class="dim">{{ pct(signedPower * 100) }} of voting power</span></template
                >
                <template v-else-if="block"
                  >{{ committed }} signature{{ committed === 1 ? '' : 's' }}<br />
                  <span class="dim">the active set is not read yet</span></template
                >
                <span v-else class="dim">—</span>
              </dd>
              <dt>Time</dt>
              <dd>
                <template v-if="block">{{ blockAge }}<br /><span class="dim">{{ blockClock }}</span></template>
                <span v-else class="dim">—</span>
              </dd>
              <dt>Transactions</dt>
              <dd>
                <RouterLink v-if="txCount" :to="`/${chain}/block/${height}`">{{ txCount }} in this block</RouterLink>
                <span v-else-if="block" class="dim">None in this block</span>
                <span v-else class="dim">—</span>
              </dd>
              <dt>Block ID</dt>
              <dd>
                <span v-if="blockId" class="hash">
                  <span class="mono">{{ blockId.slice(0, 14) }}…</span>
                  <button type="button" class="copy" title="Copy block ID" aria-label="Copy block ID" @click="copy(blockId)">
                    <Icon icon="mdi:content-copy" class="text-sm" />
                  </button>
                </span>
                <span v-else class="dim">—</span>
              </dd>
              <dt>App hash</dt>
              <dd>
                <span v-if="appHash" class="hash">
                  <span class="mono">{{ appHash.slice(0, 14) }}…</span>
                  <button type="button" class="copy" title="Copy app hash" aria-label="Copy app hash" @click="copy(appHash)">
                    <Icon icon="mdi:content-copy" class="text-sm" />
                  </button>
                </span>
                <span v-else class="dim">—</span>
              </dd>
            </dl>
          </div>
          <div class="panel-f">
            <span v-if="block"
              >Each tile is one of the latest blocks, carrying the mark of the validator that proposed it and tied
              down to it. A node is a validator, standing taller for more voting power. Filled nodes signed the
              latest block; a crossed-out one did not, and is named with a cross; ember proposed it.</span
            >
            <span v-else>Each tile is a block. No block has been read from this {{ edition.noun }} yet.</span>
          </div>
        </section>

        <div class="vstack">
          <section class="panel">
            <div class="panel-h"><h2><Icon icon="mdi:radio-tower" class="text-base dim" />API endpoint</h2></div>
            <ul class="list panel-b panel-b--flush">
              <li
                v-for="item in blockchain.current?.endpoints?.rest || []"
                :key="item.address"
                class="li"
              >
                <span class="li-main">
                  <span class="li-title">{{ item.provider }}</span>
                  <span class="li-sub mono">{{ host(item.address) }}</span>
                </span>
                <span class="li-side">
                  <span v-if="item.address === blockchain.endpoint?.address" class="status"
                    ><span class="led" :class="{ 'led--danger': endpoint.apiOut && endpoint.silent, 'led--idle': endpoint.apiOut }"></span>In use</span
                  >
                  <button v-else type="button" class="btn btn-sm" @click="endpoint.choose(item)">Use</button>
                </span>
              </li>
            </ul>
            <p class="note px-4">
              The explorer reads this {{ edition.noun }}’s state from the API in use, and its blocks from its RPC node,
              <span class="mono">{{ host(blockchain.current?.endpoints?.rpc?.[0]?.address) }}</span
              >. Keplr receives that address separately.
            </p>
          </section>

          <section class="panel">
            <div class="panel-h">
              <h2><Icon icon="mdi:vote-outline" class="text-base dim" />Governance</h2>
              <span class="meta">{{ proposal ? '1 proposal voting' : votingRead ? 'No vote open' : 'Not read yet' }}</span>
            </div>
            <template v-if="proposal">
              <div class="panel-b">
                <RouterLink class="li-title" :to="`/${chain}/gov/${proposalId}`">
                  #{{ proposalId }} · {{ proposal.title || proposal.content?.title || 'Untitled proposal' }}
                </RouterLink>
                <div class="gap-s"></div>
                <span class="tally" role="img" :aria-label="`Yes ${pct(tally.yes)}, no ${pct(tally.no)}, abstain ${pct(tally.abstain)}, veto ${pct(tally.veto)}`">
                  <i class="y" :style="{ width: `${tally.yes}%` }"></i>
                  <i class="n" :style="{ width: `${tally.no}%` }"></i>
                  <i class="a" :style="{ width: `${tally.abstain}%` }"></i>
                  <i class="v" :style="{ width: `${tally.veto}%` }"></i>
                </span>
                <div class="gap-s"></div>
                <div class="legend">
                  <span><i class="sw sw--y"></i>Yes {{ pct(tally.yes) }}</span>
                  <span><i class="sw sw--n"></i>No {{ pct(tally.no) }}</span>
                  <span><i class="sw sw--a"></i>Abstain {{ pct(tally.abstain) }}</span>
                  <span><i class="sw sw--v"></i>Veto {{ pct(tally.veto) }}</span>
                </div>
              </div>
              <div class="panel-f">
                <span>Voting ends {{ format.toDay(proposal.voting_end_time, 'from') }}</span>
                <RouterLink :to="`/${chain}/gov`">All proposals</RouterLink>
              </div>
            </template>
            <div v-else class="panel-b">
              <div class="empty">
                <Icon icon="mdi:vote-outline" class="text-xl dim" />
                <div class="empty-title">{{ votingRead ? 'No proposal is voting' : 'No proposal read yet' }}</div>
                <p v-if="votingRead">Open and finished proposals are listed together.</p>
                <p v-else>This {{ edition.noun }}’s API has not answered with the proposals in vote.</p>
                <RouterLink class="btn" :to="`/${chain}/gov`">All proposals</RouterLink>
              </div>
            </div>
          </section>
        </div>
      </div>

      <!-- What a stake earns, what governance may spend, and, where the token is traded, what the market says of
           it. The market's figures come after the chain's own, and never lead the page. -->
      <div class="cols" :class="market.priced ? 'cols-3' : 'cols-2'">
        <section class="panel">
          <div class="panel-h">
            <h2><Icon icon="mdi:lock-outline" class="text-base dim" />Staking</h2>
            <RouterLink class="meta" :to="`/${chain}/staking`">All validators</RouterLink>
          </div>
          <div class="panel-b">
            <dl class="mini">
              <div><dt>APR</dt><dd>{{ apr === null ? '—' : pct(apr) }}</dd></div>
              <div><dt>Inflation</dt><dd>{{ Number(mint.inflation) > 0 ? percent(mint.inflation) : '—' }}</dd></div>
              <div><dt>Commission</dt><dd>{{ commission ? pct(commission.mean) : '—' }}</dd></div>
              <div><dt>Unbonding</dt><dd>{{ unbonding.value }}<small v-if="unbonding.unit"> {{ unbonding.unit }}</small></dd></div>
            </dl>
            <div class="gap"></div>
            <div class="hint hint--row">
              <span>Bonded {{ inTokens(bonded) }} {{ unit }}</span>
              <span>{{ bondedRate === null ? '—' : `${pct(bondedRate)} of supply` }}</span>
            </div>
            <div class="gap-s"></div>
            <div
              class="bonded"
              role="img"
              :aria-label="bondedRate === null ? 'Bonded: not read yet' : `Bonded: ${pct(bondedRate)} of the supply`"
            >
              <i :style="{ width: `${bondedRate || 0}%` }"></i>
            </div>
          </div>
          <div class="panel-f">
            <span>
              APR is what a year of rewards comes to on a stake, before commission. Commission is the average over the
              {{ active.length }} validators of the active set, the least of which charges {{ commission ? pct(commission.least) : '—' }}.
            </span>
          </div>
        </section>

        <section class="panel">
          <div class="panel-h">
            <h2><Icon icon="mdi:hand-coin-outline" class="text-base dim" />Community pool</h2>
            <RouterLink class="meta" :to="`/${chain}/community-pool`">Open</RouterLink>
          </div>
          <CoinLines v-if="poolShown.length" class="list--bleed-c" :coins="poolShown" :total="poolWorth" :to="(denom) => `/${chain}/assets/${encodeURIComponent(denom)}`" />
          <div v-else class="panel-b">
            <p class="muted">
              {{ pool === null ? `Reading the ${edition.noun}’s community pool…` : 'Nothing is held in the community pool.' }}
            </p>
          </div>
          <div class="panel-f">
            <span>Held by the distribution module, for what governance votes to spend it on.</span>
            <RouterLink v-if="pool && pool.length > POOL_SHOWN" :to="`/${chain}/community-pool`">{{ pool.length }} coins</RouterLink>
          </div>
        </section>

        <!-- Only where the staking token is traded: nothing of a rehearsal network's token is. -->
        <MarketPanel v-if="market.priced" />
      </div>

      <div class="cols cols-split">
        <section class="panel">
          <div class="panel-h">
            <h2><Icon icon="mdi:cube-outline" class="text-base dim" />Recent blocks</h2>
            <RouterLink class="meta" :to="`/${chain}/block`">All blocks</RouterLink>
          </div>
          <div v-if="!recent.length" class="panel-b">
            <div class="empty">
              <Icon icon="mdi:cube-outline" class="text-xl dim" />
              <div class="empty-title">No block read yet</div>
              <p>This {{ edition.noun }}’s node has not returned a block. Nothing here is live until it answers.</p>
            </div>
          </div>
          <div v-else class="tscroll">
            <BlocksTable :blocks="recent" :chain="chain" />
          </div>
        </section>

        <section class="panel">
          <div class="panel-h">
            <h2><Icon icon="mdi:wallet-outline" class="text-base dim" />Your stake</h2>
            <span v-if="wallet.currentAddress" class="status" :class="{ 'status--warn': offLane }">
              <span class="led" :class="{ 'led--warn': offLane }"></span
              >{{ offLane ? `Keplr on ${keplrStore.heldTitle}` : 'Connected' }}
            </span>
          </div>
          <template v-if="wallet.currentAddress">
            <dl class="mini panel-b">
              <div><dt>Available</dt><dd>{{ format.formatToken(wallet.balanceOfStakingToken) }}</dd></div>
              <div><dt>Staked</dt><dd>{{ format.formatToken(wallet.stakingAmount) }}</dd></div>
              <div><dt>Rewards</dt><dd>{{ format.formatToken(wallet.rewardAmount) }}</dd></div>
              <div><dt>Unbonding</dt><dd>{{ format.formatToken(wallet.unbondingAmount) }}</dd></div>
            </dl>
            <ul v-if="wallet.delegations.length" class="list panel-b panel-b--flush">
              <li v-for="item in wallet.delegations" :key="item.delegation.validator_address" class="li">
                <span class="who">
                  <span class="mg">{{ (format.validatorFromBech32(item.delegation.validator_address) || '?').slice(0, 2).toUpperCase() }}</span>
                  <span class="who-text">
                    <RouterLink class="who-name" :to="`/${chain}/staking/${item.delegation.validator_address}`">{{
                      format.validatorFromBech32(item.delegation.validator_address) || item.delegation.validator_address
                    }}</RouterLink>
                    <span class="who-sub">Delegation</span>
                  </span>
                </span>
                <span class="li-side num">{{ format.formatToken(item.balance) }}</span>
              </li>
            </ul>
            <div class="panel-f">
              <RouterLink :to="`/${chain}/account/${wallet.currentAddress}`">View account</RouterLink>
            </div>
          </template>
          <template v-else>
            <div class="panel-b">
              <p class="muted">Connect Keplr to see your balance, delegations and rewards on {{ title }}.</p>
              <div class="gap"></div>
              <button type="button" class="btn btn-primary" :disabled="keplrStore.busy" @click="connect">
                <Icon icon="mdi:wallet-outline" class="text-base" />
                {{ keplrStore.busy ? 'Waiting for Keplr' : 'Connect Keplr' }}
              </button>
            </div>
            <ul class="list panel-b panel-b--flush list--bleed-b">
              <li v-for="rule in rules" :key="rule[0]" class="li">
                <span class="li-main">
                  <span class="li-title">{{ rule[0] }}</span>
                  <span class="li-sub li-sub--wrap">{{ rule[1] }}</span>
                </span>
              </li>
            </ul>
          </template>
        </section>
      </div>

      <div class="cols cols-2">
        <section class="panel">
          <div class="panel-h">
            <h2><Icon icon="mdi:account-group-outline" class="text-base dim" />Validators</h2>
            <span class="meta">{{ active.length ? `${signatures.length || active.length} of ${active.length} in the active set` : 'Not read yet' }}</span>
          </div>
          <ul v-if="active.length" class="list panel-b panel-b--flush">
            <li v-for="v in listed" :key="v.operator_address" class="li">
              <span class="who">
                <span class="mg">{{ monogram(v) }}</span>
                <span class="who-text">
                  <RouterLink class="who-name" :to="`/${chain}/staking/${v.operator_address}`">{{
                    v.description?.moniker || v.operator_address
                  }}</RouterLink>
                  <span class="who-sub">{{ v.description?.website || `Commission ${format.formatCommissionRate(v.commission?.commission_rates?.rate)}` }}</span>
                </span>
              </span>
              <span class="cellbar">
                <span class="bar" aria-hidden="true"><i :style="{ width: `${Math.max(1.5, share(v) * 100)}%` }"></i></span>
                <span class="num li-side">{{ pct(share(v) * 100) }}</span>
              </span>
            </li>
          </ul>
          <div v-else class="panel-b">
            <div class="empty">
              <Icon icon="mdi:account-group-outline" class="text-xl dim" />
              <div class="empty-title">No validator read yet</div>
              <p>This {{ edition.noun }}’s API has not answered with its bonded validators.</p>
            </div>
          </div>
          <div class="panel-f">
            <RouterLink :to="`/${chain}/staking`"
              >Open staking<template v-if="unlisted"> · {{ number.format(unlisted) }} more</template></RouterLink
            >
            <span v-if="staking.pool?.bonded_tokens">Bonded {{ format.formatToken({ denom: staking.params.bond_denom, amount: staking.pool.bonded_tokens }) }}</span>
          </div>
        </section>

        <section class="panel">
          <div class="panel-h"><h2><Icon icon="mdi:information-outline" class="text-base dim" />Node</h2></div>
          <dl class="kv panel-b">
            <dt>Application</dt>
            <dd><span class="mono">{{ release.version || '—' }}</span></dd>
            <dt>Git commit</dt>
            <dd>
              <span class="hash">
                <span class="mono">{{ release.commit ? `${release.commit.slice(0, 12)}…` : '—' }}</span>
                <button v-if="release.commit" type="button" class="copy" title="Copy commit" aria-label="Copy commit" @click="copy(release.commit)">
                  <Icon icon="mdi:content-copy" class="text-sm" />
                </button>
              </span>
            </dd>
            <dt>Cosmos SDK</dt>
            <dd><span class="mono">{{ release.sdk || '—' }}</span></dd>
            <dt>CometBFT</dt>
            <dd><span class="mono">{{ release.comet || '—' }}</span></dd>
            <dt>Go</dt>
            <dd><span class="mono">{{ release.go || '—' }}</span></dd>
            <dt>Block time</dt>
            <dd>{{ blockTime === '—' ? '—' : `${blockTime} s, averaged over recent blocks` }}</dd>
          </dl>
        </section>
      </div>
    </template>
  </div>
</template>

<route>
  {
    meta: {
      i18n: 'dashboard',
      order: 1,
    }
  }
</route>
