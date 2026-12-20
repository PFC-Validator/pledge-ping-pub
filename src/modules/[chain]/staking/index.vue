<script lang="ts" setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useBaseStore, useBlockchain, useFormatter, useMintStore, useStakingStore, useWalletStore } from '@/stores';
import { int, percent, span } from '@/libs/format';
import { consensusAddress } from '@/libs/validators';
import { useActiveSet } from '@/composables/useActiveSet';
import VotingPower from '@/components/VotingPower.vue';
import { useRoute } from 'vue-router';
import PageHead from '@/components/PageHead.vue';
import ValidatorWho from '@/components/ValidatorWho.vue';
import Empty from '@/components/Empty.vue';
import type { SlashingParam, Validator } from '@/types';
import { edition } from '@/libs/edition';

const route = useRoute();
const showPower = computed(() => edition.edition !== 'verona' && route.query.view === 'power');
const props = defineProps(['chain']);

const staking = useStakingStore();
const base = useBaseStore();
const blockchain = useBlockchain();
const format = useFormatter();
const mintStore = useMintStore();
const wallet = useWalletStore();
const { active } = useActiveSet();

const tab = ref<'active' | 'unbonding' | 'unbonded'>('active');
const unbonding = ref<Validator[]>([]);
const unbonded = ref<Validator[]>([]);
const slashing = ref<SlashingParam>({} as SlashingParam);
// Blocks each validator missed in the slashing window, by the address each signs with.
const missed = ref<Record<string, number>>({});
// Voting power now and a day ago, by consensus key.
const latest = ref<Record<string, number>>({});
const yesterday = ref<Record<string, number>>({});

/* ---------- the active set ---------- */

const power = computed(() => staking.totalPower);
const window = computed(() => Number(slashing.value.signed_blocks_window || 0));

// The share of the voting power a validator holds, as a rate.
const shareOf = (v: Validator) => (power.value ? Number(v.delegator_shares) / power.value : 0);

const missedBlocks = (v: Validator) => {
  const count = missed.value[consensusAddress(v)];
  return count === undefined ? null : count;
};
// Blocks signed in the slashing window, as a rate. Null until both the window and the count are known.
const uptimeOf = (v: Validator): number | null => {
  const count = missedBlocks(v);
  return window.value && count !== null ? (window.value - count) / window.value : null;
};

// The staking token as the pages name it: uluna reads LUNA.
const symbol = computed(() => staking.params.bond_denom?.replace(/^u/, '').toUpperCase() || '');
const hasTokens = (v: Validator) => Number(v.tokens || 0) > 0;
const tokensOf = (v: Validator) =>
  format.formatToken({ amount: Number(v.tokens || 0).toString(), denom: staking.params.bond_denom }, false, '0,0');
const setLabel = { active: 'Active', unbonding: 'Unbonding', unbonded: 'Unbonded' };

const stakedWith = (v: Validator) =>
  wallet.delegations.find((x) => x.delegation.validator_address === v.operator_address)?.balance;

/* ---------- change over the day ---------- */

// A day in blocks, counted from the time between the two most recent ones.
const dayInBlocks = computed(() => {
  const [a, b] = base.recents.slice(-2);
  if (!a?.block?.header || !b?.block?.header) return 0;
  const ms = Date.parse(b.block.header.time) - Date.parse(a.block.header.time);
  const blocks = Number(b.block.header.height) - Number(a.block.header.height);
  return ms > 0 && blocks > 0 ? Math.round((86400 * 1000 * blocks) / ms) : 0;
});

// The voting power at a height, by consensus key, read from the lane's node.
async function powerAt(height: string) {
  const out: Record<string, number> = {};
  const set = height ? await base.fetchValidatorByHeight(Number(height)) : await base.fetchLatestValidators();
  (set?.validators || []).forEach((v) => {
    out[v.pub_key.key] = Number(v.voting_power);
  });
  return out;
}

// The change of the day for a validator, in tokens: its change in voting power, scaled to what a unit of power
// is worth to it. Zero until both readings are in.
const change24 = (v: Validator): number => {
  const key = v.consensus_pubkey?.key;
  const now = latest.value[key];
  if (!now || yesterday.value[key] === undefined) return 0;
  const tokens = format.tokenAmountNumber({ amount: String(Number(v.tokens || 0)), denom: staking.params.bond_denom });
  return (now - yesterday.value[key]) * (tokens / now);
};

async function loadChange() {
  if (!base.latest?.block?.header?.height) return;
  const blocks = dayInBlocks.value;
  const height = String(Math.max(Number(base.latest.block.header.height) - blocks, 1));
  const [before, now] = await Promise.all([powerAt(height), powerAt('')]);
  yesterday.value = before;
  latest.value = now;
}

// The change is read once two blocks have been seen, which is the earliest a day can be counted in blocks, and
// again when the lane changes.
let loadedFor = '';
watch(
  () => [props.chain, base.recents.length] as const,
  ([chain, size]) => {
    if (size >= 2 && loadedFor !== chain) {
      loadedFor = chain;
      loadChange();
    }
  },
);

/* ---------- what the shell does not load ---------- */

async function load() {
  const chain = props.chain;
  unbonding.value = [];
  unbonded.value = [];
  missed.value = {};
  latest.value = {};
  yesterday.value = {};
  slashing.value = {} as SlashingParam;
  loadedFor = '';
  const rpc = blockchain.rpc;
  if (!rpc) return;

  rpc.getSlashingParams().then((res) => {
    if (props.chain === chain) slashing.value = res.params;
  });
  staking.fetchUnbondingValdiators().then((res) => {
    if (props.chain === chain) unbonding.value = res || [];
  });
  staking.fetchInacitveValdiators().then((res) => {
    if (props.chain === chain) unbonded.value = res || [];
  });
  staking.fetchMissedBlocks().then((out) => {
    if (props.chain === chain) missed.value = out;
  });
}

onMounted(load);
watch(() => props.chain, load);

/* ---------- the list ---------- */

const rows = computed(() => {
  if (tab.value === 'active') return active.value;
  return tab.value === 'unbonding' ? unbonding.value : unbonded.value;
});

const counts = computed(() => ({
  active: active.value.length,
  unbonding: unbonding.value.length,
  unbonded: unbonded.value.length,
}));

const bonded = computed(() =>
  staking.pool?.bonded_tokens
    ? format.formatToken({ amount: staking.pool.bonded_tokens, denom: staking.params.bond_denom }, false, '0,0')
    : '',
);

// The readout's line on the lane, from what it carries. Nothing is claimed that the API has not said.
const sub = computed(() => {
  const parts: string[] = [];
  if (active.value.length) {
    parts.push(
      `${active.value.length} validator${active.value.length === 1 ? '' : 's'} hold${active.value.length === 1 ? 's' : ''} the active set on this ${edition.noun}.`,
    );
  }
  if (staking.params.min_commission_rate) {
    parts.push(`Commission cannot go below ${percent(staking.params.min_commission_rate)}.`);
  }
  return parts.join(' ');
});

// Unbonding time as a number and a unit, for the readout.
const unbondingSpan = computed(() => span(staking.params?.unbonding_time));
</script>

<route>
  {
    meta: {
      i18n: 'staking',
      order: 3
    }
  }
</route>

<template>
  <div>
    <PageHead page="Staking" :sub="sub">
      <template v-if="edition.edition === 'verona'" #actions>
        <RouterLink class="btn" to="/verona/insights?view=power">Voting power concentration</RouterLink>
      </template>
      <template v-else #actions>
        <nav class="seg" aria-label="Staking view">
          <RouterLink class="btn" :aria-current="!showPower ? 'page' : undefined" :to="{query: {}}">Validators</RouterLink>
          <RouterLink class="btn" :aria-current="showPower ? 'page' : undefined" :to="{query: {view: 'power'}}">Voting power concentration</RouterLink>
        </nav>
      </template>
    </PageHead>

    <VotingPower v-if="showPower" :key="props.chain" />
    <template v-else>
    <dl class="readout">
      <div>
        <dt>Inflation</dt>
        <dd>{{ percent(mintStore.inflation) }}</dd>
      </div>
      <div>
        <dt>Unbonding</dt>
        <dd>{{ unbondingSpan.value }}<small v-if="unbondingSpan.unit"> {{ unbondingSpan.unit }}</small></dd>
      </div>
      <div>
        <dt>Max validators</dt>
        <dd>{{ int(staking.params.max_validators) }}</dd>
      </div>
      <div>
        <dt>Min commission</dt>
        <dd>{{ percent(staking.params.min_commission_rate) }}</dd>
      </div>
      <div>
        <dt>Double sign slash</dt>
        <dd>{{ percent(slashing.slash_fraction_double_sign) }}</dd>
      </div>
      <div>
        <dt>Downtime slash</dt>
        <dd>{{ percent(slashing.slash_fraction_downtime) }}</dd>
      </div>
    </dl>

    <div class="cols">
      <section class="panel">
        <div class="panel-h">
          <h2>Validators</h2>
          <div class="seg" role="group" aria-label="Validator set">
            <button type="button" :aria-pressed="tab === 'active'" @click="tab = 'active'">
              Active<span class="count">{{ counts.active }}</span>
            </button>
            <button type="button" :aria-pressed="tab === 'unbonding'" @click="tab = 'unbonding'">
              Unbonding<span class="count">{{ counts.unbonding }}</span>
            </button>
            <button type="button" :aria-pressed="tab === 'unbonded'" @click="tab = 'unbonded'">
              Unbonded<span class="count">{{ counts.unbonded }}</span>
            </button>
          </div>
        </div>

        <Empty
          v-if="!rows.length"
          :icon="tab === 'active' ? 'mdi:account-supervisor-circle' : 'mdi:account-clock-outline'"
          :title="tab === 'active' ? 'No validators returned' : `No ${tab} validators`"
        >
          <template v-if="tab === 'active'">
            This {{ edition.noun }}'s nodes and its API have not returned the active set. Its figures may be stale or missing until one of them does.
          </template>
          <template v-else>Every validator on this {{ edition.noun }} is in another set.</template>
        </Empty>

        <div v-else class="tscroll">
          <table class="tbl">
            <thead>
              <tr>
                <th scope="col">Rank</th>
                <th scope="col">Validator</th>
                <th scope="col" class="r">Voting power</th>
                <th scope="col">Share</th>
                <th scope="col" class="r">24h change</th>
                <th scope="col" class="r">Commission</th>
                <th v-if="tab === 'active'" scope="col">Uptime</th>
                <th v-else scope="col">Status</th>
                <th v-if="wallet.currentAddress" scope="col" class="r">My stake</th>
                <th scope="col" class="r"><span class="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(v, i) in rows" :key="v.operator_address">
                <td class="num dim">{{ tab === 'active' ? i + 1 : '–' }}</td>
                <td><ValidatorWho :validator="v" /></td>
                <td class="r num">
                  <span v-if="hasTokens(v)">{{ tokensOf(v) }} <span class="dim">{{ symbol }}</span></span>
                  <span v-else class="dim">–</span>
                </td>
                <td>
                  <span v-if="tab === 'active'" class="cellbar">
                    <span class="bar"><i :style="{ width: `${Math.min(shareOf(v) * 100, 100)}%` }"></i></span>
                    <span class="num">{{ percent(shareOf(v)) }}</span>
                  </span>
                  <span v-else class="dim">–</span>
                </td>
                <td class="r num" :class="change24(v) > 0 ? 't-live' : change24(v) < 0 ? 't-danger' : 'dim'">
                  {{ tab === 'active' && change24(v) ? format.numberAndSign(change24(v), '+0,0') : tab === 'active' ? '' : '–' }}
                </td>
                <td class="r num">{{ tab === 'active' ? percent(v.commission?.commission_rates?.rate) : '–' }}</td>
                <td v-if="tab === 'active'" class="num">
                  <span v-if="uptimeOf(v) === null">—</span>
                  <template v-else>
                    <span :class="{ 't-warn': missedBlocks(v) }">{{ percent(uptimeOf(v) as number) }}</span>
                    <span v-if="missedBlocks(v)" class="dim"> · {{ missedBlocks(v) }} missed</span>
                  </template>
                </td>
                <td v-else>
                  <span class="chip" :class="{ 'chip--danger': v.jailed }">{{ v.jailed ? 'Jailed' : setLabel[tab] }}</span>
                </td>
                <td v-if="wallet.currentAddress" class="r num" :class="{ dim: !stakedWith(v) }">
                  {{ stakedWith(v) ? format.formatToken(stakedWith(v)) : 'None' }}
                </td>
                <td class="r">
                  <RouterLink class="btn btn-sm" :to="`/${chain}/staking/${v.operator_address}`">Details</RouterLink>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="tab === 'active'" class="panel-f">
          <span>Showing {{ rows.length }} of {{ staking.params.max_validators || rows.length }} active validators<template v-if="bonded"> · bonded {{ bonded }} {{ symbol }}</template></span>
          <span class="dim">Uptime is the share of the last {{ int(window) }} blocks a validator signed.</span>
        </div>
        <div v-else class="panel-f">
          <span>{{ rows.length }} {{ tab }} validator{{ rows.length === 1 ? '' : 's' }} on this {{ edition.noun }}</span>
        </div>
      </section>
    </div>
    </template>
  </div>
</template>
<style scoped>
.seg a[aria-current] { background: hsl(var(--accent-fill)); color: hsl(var(--on-accent)); }
</style>
