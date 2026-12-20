<script lang="ts" setup>
import { computed, onUnmounted, ref, watch } from 'vue';
import { Icon } from '@/plugins/icons';

import { useBankStore, useBaseStore, useBlockchain, useEndpoint, useFormatter, useGovStore, useMarket, useMintStore, useParamStore, useStakingStore, useWalletStore } from '@/stores';
import { useKeplr } from '@/stores/useKeplr';
import { useLanes } from '@/stores/useLanes';
import { useNotice } from '@/stores/useNotice';
import { duration, laneOf } from '@/libs/lanes';
import { consensusAddress } from '@/libs/validators';
import { idOf, sharesOf, turnoutOf } from '@/libs/gov';
import { int, percent, span } from '@/libs/format';
import { exponentOf, figure as quantity } from '@/libs/tokens';
import { useActiveSet } from '@/composables/useActiveSet';
import { useWorth } from '@/composables/useWorth';
import LaneActivity from '@/components/charts/LaneActivity.vue';
import BlockActivity from '@/components/charts/BlockActivity.vue';
import BlockRelay from '@/components/charts/BlockRelay.vue';
import BlocksTable from '@/components/BlocksTable.vue';
import CoinLines from '@/components/CoinLines.vue';
import VeronaOverview from '@/components/VeronaOverview.vue';
import VeronaServices from '@/components/VeronaServices.vue';
import MarketPanel from '@/components/MarketPanel.vue';
import type { Endpoint } from '@/types/chaindata';
import type { Coin, Validator } from '@/types';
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
const pending = computed(() => blockchain.awaitingLaunch);
// The light of the lane's title, as on every page: out while it answers, idle while it is being asked or staged,
// red once it has stayed silent.
const unreachable = computed(() => !pending.value && !base.latest?.block?.header?.height &&
  (lanes.readings[blockchain.chainName]?.failed || endpoint.silent));
const headLed = computed(() => (base.connected ? '' : (unreachable.value || endpoint.silent) && !lane.value?.staged ? 'led--danger' : 'led--idle'));

// Wait for the lane and its client before asking for dashboard data.
const client = computed(() => pending.value || !base.latest?.block?.header?.height ? undefined : blockchain.rpc);
watch(client, (rpc) => {
  if (!rpc) return;
  wallet.loadMyAsset();
  void paramStore.handleAbciInfo().catch(() => undefined);
}, { immediate: true });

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
const now = ref(Date.now());
const tick = setInterval(() => { now.value = Date.now(); }, 1000);
onUnmounted(() => clearInterval(tick));
const elapsed = computed(() => Math.max(0, now.value - Date.parse(block.value?.header?.time || '')));
const blockAge = computed(() => Number.isFinite(elapsed.value) ? (elapsed.value < 1000 ? 'just now' : duration(elapsed.value) + ' ago') : '');
const delayed = computed(() => elapsed.value >= Math.max(30000, (blockSeconds.value || 0) * 5000));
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
/* ---------- validators ---------- */

const { active, share, rank } = useActiveSet();
const proposer = computed(() =>
  active.value.find((v) => consensusAddress(v) === block.value?.header?.proposer_address),
);
const monogram = (v: Validator) => (v.description?.moniker || '?').trim().slice(0, 2).toUpperCase();
// The header at height H carries the commit for H - 1. Active power is a current estimate.
const signers = computed(() => new Set(signatures.value.filter((s) => isCommit(s.block_id_flag)).map((s) => s.validator_address)));
const members = computed(() => active.value.map((validator) => ({
  validator,
  name: validator.description?.moniker || validator.operator_address,
  signed: signers.value.has(consensusAddress(validator)),
  power: share(validator),
})));
const absent = computed(() => members.value.filter((member) => !member.signed));
const matched = computed(() => signatures.value.length > 0 && signatures.value.length === members.value.length
  && members.value.length - absent.value.length === committed.value);
const signedPower = computed(() => members.value.reduce((sum, member) => sum + (member.signed ? member.power : 0), 0));
const powerLabel = computed(() => absent.value.length && signedPower.value > 0.99995 ? '>99.99%' : percent(signedPower.value));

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
const proposalId = computed(() => idOf(proposal.value));
const tally = computed(() => sharesOf(proposal.value?.final_tally_result));
const turnout = computed(() => turnoutOf(proposal.value?.final_tally_result, staking.pool?.bonded_tokens));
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
  client,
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
    if (mine !== client.value) return;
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
const poolShown = computed(() => (pool.value || [])
  .filter((coin) => Number(coin.amount) > 0)
  .map((coin) => ({ coin, value: worth.of([coin])?.usd || 0 }))
  .sort((a, b) => b.value - a.value || Number(b.coin.denom === bond.value) - Number(a.coin.denom === bond.value))
  .slice(0, POOL_SHOWN).map(({ coin }) => coin));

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
  ...(edition.sharedChainId
    ? [
        ['Read-only lanes', 'Voting is disabled because these lanes share a chain ID.'],
        ['Viewing balances', 'Select a lane in the explorer to see your balance on that lane.'],
      ]
    : [['Vote signing', 'You can review a proposal and sign your vote in Keplr.']]),
  ['Keys stay in your wallet', 'The explorer receives your address. Your private key stays in your wallet.'],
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
    <VeronaOverview v-if="edition.edition === 'verona'" />
    <div v-else class="pagehead">
      <div class="pagehead-main">
        <h1>
          <span class="status" :class="{ 'status--idle': headLed === 'led--idle', 'status--danger': headLed === 'led--danger' }">
            <span class="led" :class="headLed"></span>{{ title }}
          </span>
          <span v-if="tag" class="dim">· {{ tag }}</span>
        </h1>
        <p v-if="role && pending" class="sub">{{ role }}</p>
        <p v-else class="sub">{{ block?.header?.chain_id || blockchain.current?.chainId }}<template v-if="release.version"> · {{ release.version }}</template></p>
      </div>
      <RouterLink v-if="pending" to="/" class="btn">Compare lanes</RouterLink>
      <div v-else class="actions">
        <RouterLink v-if="lane" to="/" class="btn">Compare lanes</RouterLink>
        <RouterLink :to="`/${chain}/consensus`" class="btn">Consensus</RouterLink>
        <!-- The treasury is an address of the lane, with a page of its own. -->
        <RouterLink v-if="blockchain.current?.treasury" class="btn" :to="`/${chain}/treasury`">
          <Icon icon="mdi:bank-outline" class="text-base" />{{ blockchain.current.treasury.label }}
        </RouterLink>
        <button v-if="!wallet.currentAddress" type="button" class="btn btn-primary" :disabled="keplrStore.busy" @click="connect">
          <Icon icon="mdi:wallet-outline" class="text-base" />
          {{ keplrStore.label }}
        </button>
      </div>
    </div>

    <VeronaServices v-if="edition.edition === 'verona'" />

    <!-- A staged lane, before its API answers -->
    <!-- The shell carries the banner that says the lane is not answering. -->
    <template v-if="pending">
      <LaneActivity />
      <div class="cols cols-2">
        <section class="panel">
          <div class="panel-h"><h2>Launch configuration</h2></div>
          <dl class="kv panel-b">
            <dt>Consensus</dt>
            <dd>{{ lane?.consensus }}</dd>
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
          <div class="panel-h"><h2>Pending publication</h2></div>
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
    </template>

    <section v-else-if="unreachable" class="panel" role="status">
      <div class="panel-h"><h2>{{ title }} is unreachable</h2></div>
      <p class="panel-b">No block data is available from this network. Explorer will retry automatically.
        <RouterLink v-if="lane" class="underline" to="/">Check other networks</RouterLink>
      </p>
    </section>

    <template v-else>
      <p v-if="delayed" class="t-warn">
        Latest block observed {{ blockAge }}. <RouterLink class="underline" :to="'/' + chain + '/consensus'">Inspect consensus rounds</RouterLink>
      </p>
      <div class="cols cols-split">
        <BlockActivity :chain="chain" :height="height" :rehearsal="edition.rehearsal" />
        <section class="panel commit-panel">
          <div class="panel-h">
            <h2>Last commit <span v-if="block?.last_commit?.height" class="dim num">#{{ int(block.last_commit.height) }}</span></h2>
            <RouterLink :to="`/${chain}/uptime`">Uptime</RouterLink>
          </div>
          <div class="panel-b">
            <div class="commit-summary">
              <span><strong class="num">{{ signatures.length ? committed + '/' + signatures.length : '—' }}</strong> signed</span>
              <span v-if="matched">{{ powerLabel }} of current power</span>
            </div>
            <div v-if="matched" class="commit-map" :class="{ compact: members.length > 10 }">
              <RouterLink v-for="member in members" :key="member.validator.operator_address"
                :to="`/${chain}/staking/${member.validator.operator_address}`"
                :class="{ absent: !member.signed }"
                :aria-label="member.name + (member.signed ? ' signed' : ' signature missing')"
                :title="`${member.name} · ${percent(member.power)} · ${member.signed ? 'Signed' : 'Signature missing'}`">
                <i></i><span v-if="members.length <= 10">{{ member.name }}</span>
              </RouterLink>
            </div>
            <p class="dim" v-else>{{ signatures.length ? 'Matching signatures to the active set…' : 'Waiting for commit signatures…' }}</p>
          </div>
          <div class="panel-f" v-if="matched">
            <span v-if="absent.length" class="t-danger">
              Missing · {{ absent.slice(0, 3).map((member) => member.name).join(', ') }}
              <template v-if="absent.length > 3"> +{{ absent.length - 3 }}</template>
            </span>
            <span v-else>All validators signed</span>
            <span>Round {{ block?.last_commit?.round }}</span>
          </div>
        </section>
      </div>

      <div class="cols cols-split">
        <section class="panel">
          <div class="panel-h">
            <h2>Latest block <RouterLink v-if="height" class="num" :to="`/${chain}/block/${height}`">#{{ int(height) }}</RouterLink></h2>
            <span :class="delayed ? 't-warn' : 'meta'">{{ blockAge }}</span>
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
              <dt>Block time</dt>
              <dd>{{ blockSeconds === null ? '—' : blockTime + ' s average' }}</dd>
              <dt>Time</dt>
              <dd>
                <template v-if="block"><span class="dim">{{ blockClock }}</span></template>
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
            <span v-if="block">Tiles link recent blocks to their proposers. Taller stems carry more voting power. A cross marks a missing signature in the last commit.</span>
            <span v-else>Each tile is a block. No block has been read from this {{ edition.noun }} yet.</span>
          </div>
        </section>

        <div class="vstack">
          <section class="panel endpoint-panel">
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
            <div class="panel-f"><span>RPC</span><span class="mono">{{ host(blockchain.current?.endpoints?.rpc?.[0]?.address) }}</span></div>
          </section>

          <section class="panel">
            <div class="panel-h">
              <h2><Icon icon="mdi:vote-outline" class="text-base dim" />Governance</h2>
              <span class="meta">{{ proposal ? voting.length + ' in voting' : votingRead ? 'No vote open' : 'Not read yet' }}</span>
            </div>
            <template v-if="proposal">
              <div class="panel-b">
                <RouterLink class="li-title" :to="`/${chain}/gov/${proposalId}`">
                  #{{ proposalId }} · {{ proposal.title || proposal.content?.title || 'Untitled proposal' }}
                </RouterLink>
                <div class="gap-s"></div>
                <div v-if="turnout !== null" class="turnout">
                  <span>{{ pct(turnout) }} turnout</span>
                  <span v-if="Number(gov.params.tally?.quorum)">Quorum {{ percent(gov.params.tally.quorum) }}</span>
                </div>
                <template v-if="proposal.final_tally_result">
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
                </template>
                <span v-else class="dim">Waiting for the tally</span>
              </div>
              <div class="panel-f">
                <span>Voting ends {{ format.toDay(proposal.voting_end_time, 'from') }}</span>
                <RouterLink :to="`/${chain}/gov`">All proposals</RouterLink>
              </div>
            </template>
            <div v-else class="panel-f">
              <span>{{ votingRead ? 'No active proposals' : 'Waiting for proposals' }}</span>
              <RouterLink :to="`/${chain}/gov`">All proposals</RouterLink>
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
              <span>Bonded {{ inTokens(bonded) }} {{ unit }} · </span>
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
              >{{ offLane ? `${keplrStore.walletName} on ${keplrStore.heldTitle}` : 'Connected' }}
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
              <p class="muted">Connect your wallet to see your balance, delegations and rewards on {{ title }}.</p>
              <div class="gap"></div>
              <button type="button" class="btn btn-primary" :disabled="keplrStore.busy" @click="connect">
                <Icon icon="mdi:wallet-outline" class="text-base" />
                {{ keplrStore.label }}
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

<style scoped>
.endpoint-panel { order: 1; }
.commit-panel .panel-b { flex: 1; }
.commit-panel .panel-f { overflow-wrap: anywhere; }
.turnout, .commit-summary {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px;
  margin-bottom: 10px;
  color: hsl(var(--text-2));
}
.turnout { font-size: var(--fs-12); }
.commit-summary strong { font-size: var(--fs-20); color: hsl(var(--text)); }
.commit-map {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px 12px;
}
.commit-map a {
  display: flex;
  align-items: center;
  gap: 6px;
  color: hsl(var(--text-2));
  font-size: var(--fs-12);
  overflow-wrap: anywhere;
}
.commit-map a:hover { color: hsl(var(--link)); text-decoration: underline; }
.commit-map i { background: hsl(var(--live)); width: 9px; height: 9px; flex-shrink: 0; }
.commit-map.compact { grid-template-columns: repeat(25, minmax(0, 1fr)); gap: 4px; }
.compact i { width: 100%; height: 13px; background: hsl(var(--live) / .73); }
.compact a:hover i { outline: 2px solid hsl(var(--text)); }
.commit-map .absent i { background: hsl(var(--danger)); }
.commit-map .absent { color: hsl(var(--danger-text)); }
.commit-panel .panel-h { flex-wrap: wrap; }
</style>
