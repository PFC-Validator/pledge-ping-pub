<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { Icon } from '@/plugins/icons';
import { useQRCode } from '@vueuse/integrations/useQRCode';
import { useBlockchain, useBookmarks, useMarket, useNotice, useStakingStore, useTokens, useWalletStore } from '@/stores';
import { operatorAddressToAccount } from '@/libs/address';
import { couldBeContract } from '@/libs/contracts';
import { addressLabel, moduleOf, moduleName } from '@/libs/labels';
import { byOperator } from '@/libs/validators';
import { rowOfResponse } from '@/libs/tx';
import { ago, amount, clock, int } from '@/libs/format';
import { dollars, figure as quantity, worth, type Pool } from '@/libs/tokens';
import { useCopy } from '@/composables/useCopy';
import { useHoldings } from '@/composables/useHoldings';
import { isOfacSanctionedEvm } from '@/libs/ofac';
import PageHead from '@/components/PageHead.vue';
import ValidatorWho from '@/components/ValidatorWho.vue';
import Empty from '@/components/Empty.vue';
import HoldingsTable from '@/components/HoldingsTable.vue';
import TokenFace from '@/components/TokenFace.vue';
import TxTable from '@/components/TxTable.vue';
import { DEFAULT_VERSION, WasmRestClient } from '@/modules/[chain]/cosmwasm/WasmClient';
import type { TokenInfo } from '@/stores/useTokens';
import { PageRequest } from '@/types';
import type { AuthAccount, Delegation, DelegatorRewards, TxResponse, UnbondingResponses } from '@/types';
import { edition } from '@/libs/edition';

const props = defineProps(['address', 'chain']);

const blockchain = useBlockchain();
const staking = useStakingStore();
const wallet = useWalletStore();
const copy = useCopy();
const catalog = useTokens();
const market = useMarket();
const bookmarks = useBookmarks();
const notice = useNotice();

const address = computed(() => String(props.address || ''));
const qrCode = useQRCode(address);

// What the address holds: its balances, and the lines they become in the table. The lane's word on whether the
// address is an account at all comes with them.
const portfolio = useHoldings(() => address.value);
const {
  state,
  quiet,
  record,
  groups,
  bond,
  bondToken,
  inPools,
  positions,
  holdings: tokenRows,
  rewards: earned,
  unvalued,
  unpriced,
  outweighed,
} = portfolio;

const delegations = ref<Delegation[]>([]);
const rewards = ref<DelegatorRewards | null>(null);
const unbonding = ref<UnbondingResponses[]>([]);
const sent = ref<TxResponse[]>([]);
const received = ref<TxResponse[]>([]);
// Whether the lane answered both searches of the address's transactions, with lists or with nothing. One that did
// not leaves the lists empty without that saying the address has no history.
const historyAnswered = ref(false);
const tab = ref<'sent' | 'received'>('sent');
const qrOpen = ref(false);
const ofacSanctioned = ref(false);
const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;

// A reading the lane refused is left out; the others still fill the page.
function attempt<T>(request: Promise<T>, fallback: T): Promise<T> {
  return request.catch(() => fallback);
}

// Everything is cleared when another address, or another lane, is opened.
function reset() {
  delegations.value = [];
  rewards.value = null;
  unbonding.value = [];
  sent.value = [];
  received.value = [];
  historyAnswered.value = false;
  earned.value = [];
  ofacSanctioned.value = false;

  // Best effort: never blocks or breaks the page; only a positive match is shown.
  const target = address.value;
  if (EVM_ADDRESS.test(target)) {
    isOfacSanctionedEvm(target).then((listed) => {
      if (target === address.value) ofacSanctioned.value = listed;
    });
  }
}
watch(() => [props.address, props.chain], reset, { immediate: true });

// The stake and the transaction lists are read once the lane has said the address is an account.
watch(
  state,
  async (now) => {
    if (now !== 'ready') return;
    const target = address.value;
    const chain = props.chain;
    const rpc = blockchain.rpc;
    const latest = new PageRequest();
    latest.limit = 5;
    latest.count_total = false;
    const answered = [false, false];
    const list =
      (at: number) =>
      (found: { tx_responses?: TxResponse[] } | null): TxResponse[] => {
        answered[at] = true;
        return found?.tx_responses || [];
      };
    const [delegated, rewarded, releasing, outgoing, incoming] = await Promise.all([
      attempt(rpc.getStakingDelegations(target).then((x) => x.delegation_responses || []), [] as Delegation[]),
      attempt(rpc.getDistributionDelegatorRewards(target), null as DelegatorRewards | null),
      attempt(rpc.getStakingDelegatorUnbonding(target).then((x) => x.unbonding_responses || []), [] as UnbondingResponses[]),
      attempt(rpc.getTxsBySender(target).then(list(0)), [] as TxResponse[]),
      attempt(rpc.getTxs(`?events=coin_received.receiver='${target}'`, {}, latest).then(list(1)), [] as TxResponse[]),
    ]);
    if (target !== address.value || chain !== props.chain || state.value !== 'ready') return;
    delegations.value = delegated;
    rewards.value = rewarded;
    unbonding.value = releasing;
    sent.value = outgoing;
    received.value = incoming;
    historyAnswered.value = answered[0] && answered[1];
    // A reward is a token coming to the address: it is said beside the balance of the same token.
    earned.value = rewarded?.total || [];
  },
  { immediate: true },
);

/* ---------- what the address is ---------- */

// The address may be a contract. The lane says so by what it keeps for it; a pool contract is read as its pool,
// and a token contract as its token.
const contract = ref<{ label?: string; code_id?: string; creator?: string; admin?: string } | null>(null);
// The contract is known before what it is: its pool, or its token, takes a moment longer.
const reading = ref(false);
const pool = ref<Pool | null>(null);
const issued = ref<TokenInfo | null>(null);
const reserveOf = (asset: Pool['assets'][number]) => quantity(asset.reserve === undefined ? NaN : Number(asset.reserve) / 10 ** asset.decimals);
watch(
  state,
  async (now) => {
    contract.value = null;
    pool.value = null;
    issued.value = null;
    reading.value = false;
    if (now !== 'ready') return;
    const target = address.value;
    const chain = props.chain;
    const api = blockchain.endpoint?.address;
    if (!api) return;
    const stale = () => target !== address.value || chain !== props.chain || state.value !== 'ready';
    // An account's or a validator's address is made from 20 bytes and a contract's from 32, so one of those is
    // not asked of the chain: it would refuse it.
    const found = couldBeContract(target)
      ? await new WasmRestClient(api, DEFAULT_VERSION)
          .getWasmContracts(target)
          .then((x) => x.contract_info, () => null)
      : null;
    if (stale()) return;
    contract.value = found;
    if (!found) return;
    reading.value = true;
    const [at, info] = await Promise.all([catalog.poolAt(target).catch(() => null), catalog.tokenInfo(target).catch(() => null)]);
    if (stale()) return;
    reading.value = false;
    pool.value = at;
    issued.value = info;
  },
  { immediate: true },
);

const type = computed(() => (record.value?.['@type'] || '').split('.').pop() || '');
const typeName = computed(() => type.value.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase());
// A module account is kept under a name of its own, and may be allowed to mint or burn.
const moduleAccount = computed(() => moduleOf(record.value));
const permissions = computed(() => (record.value as (AuthAccount & { permissions?: string[] }) | null)?.permissions || []);
// A module account keeps its own fields around a base account; either way the record's address fields are read alike.
const base = computed(() => {
  const source = record.value as (AuthAccount & { base_account?: AuthAccount }) | null;
  return source?.base_account || source;
});
const pubkey = computed(() => base.value?.pub_key?.key || '');
const pubkeyType = computed(() => (base.value?.pub_key?.['@type'] || '').split('.').slice(-2, -1)[0] || '');
const sequence = computed(() => Number(base.value?.sequence || 0));

// The address may be opened as an operator address. The lane has no account under that name, but the validator
// it belongs to has a page, and its account is one prefix away.
const validator = computed(() => byOperator(staking.validators, address.value));
const validatorAccount = computed(() => (validator.value ? operatorAddressToAccount(address.value) : ''));
const yours = computed(() => !!wallet.currentAddress && wallet.currentAddress === address.value);
// The lane's treasury is an address like any other, with a page of its own.
const treasury = computed(() => blockchain.current?.treasury);
const isTreasury = computed(() => !!treasury.value && treasury.value.address === address.value);
// The name an address goes by where one is given for it.
const label = computed(() => (state.value === 'ready' ? addressLabel(address.value) : ''));

const sub = computed(() => {
  const parts: string[] = [];
  if (yours.value) parts.push('This is the address of your connected wallet.');
  if (isTreasury.value) parts.push(`${treasury.value?.label} of this ${edition.noun}.`);
  if (pool.value) parts.push(`A ${pool.value.protocol} pool, ${pool.value.assets.map((asset) => asset.token.symbol).join(' and ')}, on this ${edition.noun}.`);
  else if (issued.value?.symbol) parts.push(`The contract of the ${issued.value.name || issued.value.symbol} token on this ${edition.noun}.`);
  else if (contract.value) parts.push(contract.value.label ? `The contract “${contract.value.label}” on this ${edition.noun}.` : `A contract on this ${edition.noun}.`);
  if (moduleAccount.value) parts.push(`The ${moduleName(moduleAccount.value)} module account on this ${edition.noun}.`);
  else if (type.value && !contract.value) parts.push(`${typeName.value.charAt(0).toUpperCase()}${typeName.value.slice(1)} on this ${edition.noun}.`);
  return parts.join(' ');
});

/* ---------- kept at hand ---------- */

const saved = computed(() => !!bookmarks.of(props.chain, address.value));
// The address is kept under the name it goes by, and otherwise under its characters.
function keep() {
  const name = addressLabel(address.value) || contract.value?.label || address.value;
  const kept = bookmarks.toggle(props.chain, address.value, name);
  notice.show(kept ? 'Saved. Search lists it from now on.' : 'No longer saved.');
}

/* ---------- what it holds ---------- */

const unit = computed(() => bondToken.value?.symbol || bond.value.toUpperCase());
const scale = computed(() => 10 ** (bondToken.value?.decimals || 0));
// The whole of a holding is shown to two places; a small one keeps its places, where they are all there is.
const figure = (base: number) => amount(base / scale.value, base / scale.value >= 1000 ? '0,0.[00]' : '0,0.[000000]');
const inBond = (coins?: { denom: string; amount: string }[]) => Number(coins?.find((x) => x.denom === bond.value)?.amount || 0);

// The four holdings in the staking token, in base units.
const available = computed(() => inBond(portfolio.balances.value));
const staked = computed(() => delegations.value.reduce((sum, x) => sum + inBond([x.balance]), 0));
const earnedBond = computed(() => inBond(rewards.value?.total));
const releasing = computed(() =>
  unbonding.value.reduce((sum, x) => sum + x.entries.reduce((total, entry) => total + Number(entry.balance || 0), 0), 0),
);
// Rewards that came in other tokens than the staking one.
const otherEarned = computed(() => (rewards.value?.total || []).filter((x) => x.denom !== bond.value && Number(x.amount) > 0).length);
const tokensCount = computed(() => positions.value.length + tokenRows.value.length);

// The four holdings as shares of what the address has in the staking token.
const parts = computed(() => {
  const total = available.value + staked.value + earnedBond.value + releasing.value;
  const share = (value: number) => (total > 0 ? (value / total) * 100 : 0);
  return {
    free: share(available.value),
    staked: share(staked.value),
    earned: share(earnedBond.value),
    releasing: share(releasing.value),
  };
});
const splitLabel = computed(
  () => `Available ${figure(available.value)}, staked ${figure(staked.value)}, rewards ${figure(earnedBond.value)}, unbonding ${figure(releasing.value)} ${unit.value}`,
);

/* ---------- the same in dollars ---------- */

// What one of the staking token goes for, where the market lists it.
const bondPrice = computed(() => market.usd(market.coinOf(bond.value)?.id, 1));
// What the address holds comes to in dollars: what is staked, earned and unbonding at that price, and the rest
// as the holdings table prices it. Undefined where the market says nothing of the staking token.
const value = computed(() => {
  if (bondPrice.value === undefined) return undefined;
  return ((staked.value + earnedBond.value + releasing.value) / scale.value) * bondPrice.value + portfolio.usdTotal.value;
});

/* ---------- staked and on its way back ---------- */

const delegationRows = computed(() =>
  delegations.value.map((x) => ({
    address: x.delegation.validator_address,
    validator: byOperator(staking.validators, x.delegation.validator_address),
    // Whether the address is staking with the validator it runs itself.
    self: operatorAddressToAccount(x.delegation.validator_address) === address.value,
    staked: inBond([x.balance]),
    // The reward in the staking token, and how many other tokens the rest of it came in.
    reward: inBond(rewards.value?.rewards?.find((r) => r.validator_address === x.delegation.validator_address)?.reward),
    more: (rewards.value?.rewards?.find((r) => r.validator_address === x.delegation.validator_address)?.reward || []).filter(
      (coin) => coin.denom !== bond.value && Number(coin.amount) > 0,
    ).length,
    // The delegation in dollars, where the market lists the staking token.
    usd: bondPrice.value === undefined ? undefined : (inBond([x.balance]) / scale.value) * bondPrice.value,
  })),
);

const unbondingRows = computed(() =>
  unbonding.value.flatMap((x) =>
    x.entries.map((entry, index) => ({
      address: x.validator_address,
      validator: byOperator(staking.validators, x.validator_address),
      entry,
      index,
      balance: Number(entry.balance || 0),
    })),
  ),
);
const releasingEntries = computed(() => unbondingRows.value.length);

/* ---------- transactions ---------- */

const txRows = computed(() => (tab.value === 'sent' ? sent.value : received.value).map(rowOfResponse));
// The account has signed transactions, by its own sequence, yet the lane's index holds none of them.
const unindexed = computed(() => historyAnswered.value && sequence.value > 0 && !sent.value.length && !received.value.length);
// The lane did not answer for the address's transactions: its API stands behind its nodes for a search by events,
// and it is the API that did not answer.
const historyMissing = computed(() => !historyAnswered.value);
</script>

<template>
  <div>
    <PageHead :sub="sub || undefined">
      <template #default>
        Account <span class="mono">{{ address }}</span>
        <!-- The name an address goes by, where one is given for it. -->
        <span v-if="label" class="chip chip--live">{{ label }}</span>
      </template>
      <template #actions>
        <button type="button" class="btn" :aria-pressed="saved" @click="keep">
          <Icon :icon="saved ? 'mdi:star' : 'mdi:star-outline'" class="text-base" />{{ saved ? 'Saved' : 'Save' }}
        </button>
        <RouterLink v-if="isTreasury" class="btn" :to="`/${chain}/treasury`">
          <Icon icon="mdi:bank-outline" class="text-base" />Treasury page
        </RouterLink>
        <button type="button" class="btn" @click="copy(address)"><Icon icon="mdi:content-copy" class="text-base" />Copy address</button>
        <button type="button" class="btn" @click="qrOpen = true"><Icon icon="mdi:qrcode" class="text-base" />QR code</button>
      </template>
    </PageHead>

    <div v-if="ofacSanctioned" class="banner" role="status">
      <span class="led led--danger"></span>
      <div class="banner-body">
        <strong>Listed on the OFAC SDN list.</strong>
        <p>Source: github.com/0xB10C/ofac-sanctioned-digital-currency-addresses.</p>
      </div>
    </div>

    <!-- A lane that has stayed silent says nothing about the address, so that is said first. -->
    <div v-if="quiet && state !== 'ready'" class="cols">
      <section class="panel">
        <Empty icon="mdi:account-off-outline" :title="`This ${edition.noun} is not answering`">
          Its API has stayed silent, so nothing can be said of this address until it answers, from this endpoint
          or the {{ edition.noun }}'s next one.
          <template #action>
            <button type="button" class="btn" @click="portfolio.reload()"><Icon icon="mdi:refresh" class="text-base" />Read again</button>
          </template>
        </Empty>
      </section>
    </div>

    <div v-else-if="state === 'loading' || state === 'idle'" class="cols">
      <section class="panel"><Empty icon="mdi:account-outline" title="Reading the account…" /></section>
    </div>

    <div v-else-if="state === 'unknown'" class="cols">
      <section class="panel">
        <Empty icon="mdi:account-cancel-outline" :title="`Not an account on this ${edition.noun}`">
          <template v-if="validator">
            This is the operator address of <b>{{ validator.description?.moniker }}</b
            >. Its account is <span class="mono">{{ validatorAccount }}</span
            >.
          </template>
          <template v-else>
            This {{ edition.noun }}'s API returned nothing for the address. It may be mistyped, or belong to another chain.
          </template>
          <template #action>
            <RouterLink v-if="validator" class="btn btn-primary" :to="`/${chain}/staking/${validator.operator_address}`">Open validator</RouterLink>
            <RouterLink v-if="validatorAccount" class="btn" :to="`/${chain}/account/${validatorAccount}`">Open its account</RouterLink>
          </template>
        </Empty>
      </section>
    </div>

    <template v-else>
      <dl class="readout">
        <div>
          <dt>Available</dt>
          <dd class="lead">{{ figure(available) }}<small v-if="unit">{{ unit }}</small></dd>
        </div>
        <div>
          <dt>Staked</dt>
          <dd class="lead">
            {{ figure(staked) }}<small v-if="unit">{{ unit }}</small>
            <small v-if="delegations.length">· {{ int(delegations.length) }} validator{{ delegations.length === 1 ? '' : 's' }}</small>
          </dd>
        </div>
        <div>
          <dt>Rewards</dt>
          <dd class="lead">{{ figure(earnedBond) }}<small v-if="unit">{{ unit }}</small><small v-if="otherEarned">+{{ otherEarned }}</small></dd>
        </div>
        <div>
          <dt>Unbonding</dt>
          <dd class="lead">{{ figure(releasing) }}<small v-if="unit">{{ unit }}</small></dd>
        </div>
        <!-- How many of the tokens are pool tokens is said under their count, so that the row keeps to six cells
             and none is left alone on a second row. -->
        <div>
          <dt>Tokens</dt>
          <dd>
            {{ int(tokensCount) }}<small>on this {{ edition.noun }}</small>
            <small v-if="inPools.count">· {{ int(inPools.count) }} in pool{{ inPools.count === 1 ? '' : 's' }}<template v-if="inPools.value"> ≈ {{ worth(inPools.value) }} {{ unit }}</template></small>
          </dd>
        </div>
        <!-- What everything comes to in dollars, where the market lists the staking token. The lines no price was
             found for are counted beside it, so that the figure is not read as covering them. -->
        <div v-if="value !== undefined">
          <dt>Value</dt>
          <dd class="lead">≈ {{ dollars(value) }}<small v-if="unpriced">{{ unpriced }} not priced</small></dd>
        </div>
      </dl>

      <div v-if="historyMissing" class="banner banner--info">
        <Icon icon="mdi:information-outline" class="text-base" />
        <div class="banner-body">
          <strong>The transaction history of this address was not returned.</strong>
          <p>
            The {{ edition.noun }}'s API did not answer the search for it. The lists below are empty for that reason, and not because the
            address has sent or received nothing.
          </p>
        </div>
      </div>

      <div v-else-if="unindexed" class="banner banner--info">
        <Icon icon="mdi:information-outline" class="text-base" />
        <div class="banner-body">
          <strong>The transaction history of this address is not on this {{ edition.noun }}.</strong>
          <p>
            Its sequence is {{ int(sequence) }}, so it has signed transactions, but the {{ edition.noun }}'s transaction index returns none. The lists
            below stay empty whatever this address has done.
          </p>
        </div>
      </div>

      <div class="cols cols-split">
        <section class="panel">
          <div class="panel-h">
            <h2>Holdings</h2>
            <span class="meta">{{ int(tokensCount) }} on this {{ edition.noun }} · in {{ unit }}</span>
          </div>
          <div class="panel-b panel-b--tight">
            <span class="split" role="img" :aria-label="splitLabel">
              <i v-if="parts.free" class="free" :style="{ width: `${parts.free}%` }"></i>
              <i v-if="parts.staked" class="staked" :style="{ width: `${parts.staked}%` }"></i>
              <i v-if="parts.earned" class="earned" :style="{ width: `${parts.earned}%` }"></i>
              <i v-if="parts.releasing" class="releasing" :style="{ width: `${parts.releasing}%` }"></i>
            </span>
            <div class="legend">
              <span><i class="sw sw--free"></i>Available {{ figure(available) }}</span>
              <span><i class="sw sw--staked"></i>Staked {{ figure(staked) }}</span>
              <span><i class="sw sw--earned"></i>Rewards {{ figure(earnedBond) }}</span>
              <span><i class="sw sw--releasing"></i>Unbonding {{ figure(releasing) }}</span>
            </div>
          </div>
          <Empty v-if="!groups.length" icon="mdi:wallet-outline" title="Nothing held at this address">
            This {{ edition.noun }}'s API returns no balance and no reward for the address. It may never have been funded.
          </Empty>
          <HoldingsTable v-else class="holdings--panel" :groups="groups" :unit="unit" />
          <div class="panel-f">
            <span>
              A pool token is shown as its share of what its pool holds. Values are in {{ unit }} at the rate of the {{ edition.noun }}'s
              pools<template v-if="unvalued">; {{ unvalued }} {{ unvalued === 1 ? 'line is' : 'lines are' }} not valued</template
              ><template v-if="outweighed">; <Icon icon="mdi:alert-outline" class="hold-warn" /> {{ outweighed }}
                {{ outweighed === 1 ? 'line is' : 'lines are' }} worth more than the pools behind {{ outweighed === 1 ? 'it' : 'them' }} hold</template
              >. A token no pool trades takes the rate of another of its name where the pools trade that one, and says so.
            </span>
          </div>
        </section>

        <div class="vstack">
          <!-- A contract's own account of itself: what it is, and, for a pool or a token, what it holds. -->
          <section v-if="contract" class="panel">
            <div class="panel-h">
              <h2>Contract</h2>
              <span class="meta">{{
                pool ? `${pool.protocol} pool` : issued?.symbol ? 'Token contract' : reading ? 'Reading…' : `On this ${edition.noun}`
              }}</span>
            </div>
            <dl class="kv panel-b">
              <template v-if="pool">
                <dt>Pair</dt>
                <dd>
                  <span class="asset">
                    <span class="faces">
                      <TokenFace
                        v-for="(asset, at) in pool.assets"
                        :key="asset.token.ref"
                        :token="asset.token"
                        :class="{ 'face--back': at === 0 && pool.assets.length > 1 }"
                      />
                    </span>
                    <span class="asset-text">
                      <span class="asset-name">{{ pool.assets.map((asset) => asset.token.symbol).join(' · ') }}</span>
                      <span class="hint">{{ pool.kind }}</span>
                    </span>
                  </span>
                </dd>
                <dt>Reserves</dt>
                <dd class="reserves">
                  <span v-for="asset in pool.assets" :key="asset.token.ref" class="reserve">
                    <TokenFace :token="asset.token" small />
                    <span class="num">{{ reserveOf(asset) }}</span>
                    <b>{{ asset.token.symbol }}</b>
                  </span>
                </dd>
                <dt>Pool token</dt>
                <dd>
                  <span v-if="pool.supply" class="num">{{ quantity(Number(pool.supply) / 10 ** pool.lpDecimals) }} LP</span>
                  <span v-else class="dim">Not read</span>
                </dd>
              </template>
              <template v-if="issued?.symbol">
                <dt>Name</dt>
                <dd>{{ issued.name || '—' }}</dd>
                <dt>Symbol</dt>
                <dd>{{ issued.symbol }}<span class="dim"> · {{ issued.decimals ?? 0 }} decimals</span></dd>
                <dt>Supply</dt>
                <dd><span class="num">{{ quantity(Number(issued.total_supply || 0) / 10 ** (issued.decimals ?? 0)) }}</span> {{ issued.symbol }}</dd>
                <dt>Minter</dt>
                <dd>
                  <RouterLink v-if="issued.mint?.minter" class="hash" :to="`/${chain}/account/${issued.mint.minter}`"><span>{{ issued.mint.minter }}</span></RouterLink>
                  <span v-else class="dim">None. The supply is fixed.</span>
                </dd>
              </template>
              <dt>Label</dt>
              <dd>{{ contract.label || '—' }}</dd>
              <dt>Code</dt>
              <dd><RouterLink :to="`/${chain}/cosmwasm/${contract.code_id}/contracts`">#{{ int(contract.code_id) }}</RouterLink></dd>
              <dt>Creator</dt>
              <dd><RouterLink class="hash" :to="`/${chain}/account/${contract.creator}`"><span>{{ contract.creator }}</span></RouterLink></dd>
              <template v-if="contract.admin">
                <dt>Admin</dt>
                <dd><RouterLink class="hash" :to="`/${chain}/account/${contract.admin}`"><span>{{ contract.admin }}</span></RouterLink></dd>
              </template>
            </dl>
          </section>

        <section class="panel">
          <div class="panel-h"><h2>Account</h2><span class="meta">{{ moduleAccount ? 'Module account' : typeName }}</span></div>
          <dl class="kv panel-b">
            <dt>Account</dt>
            <dd>
              <span class="hash">
                <span>{{ address }}</span>
                <button type="button" class="copy" title="Copy address" aria-label="Copy address" @click="copy(address)">
                  <Icon icon="mdi:content-copy" class="text-sm" />
                </button>
              </span>
            </dd>
            <!-- A module account is kept under a name, and is allowed only what its permissions say. -->
            <template v-if="moduleAccount">
              <dt>Module</dt>
              <dd>{{ moduleName(moduleAccount) }}<span class="dim"> · {{ moduleAccount }}</span></dd>
              <template v-if="permissions.length">
                <dt>Permissions</dt>
                <dd>{{ permissions.join(', ') }}</dd>
              </template>
            </template>
            <dt>Number</dt>
            <dd>#{{ int(base?.account_number) }}</dd>
            <dt>Sequence</dt>
            <dd>{{ int(base?.sequence) }}</dd>
            <dt>Public key</dt>
            <dd v-if="pubkey" class="wrap">
              <span class="hint">{{ pubkeyType }}</span>
              <span class="hash">
                <span>{{ pubkey }}</span>
                <button type="button" class="copy" title="Copy public key" aria-label="Copy public key" @click="copy(pubkey)">
                  <Icon icon="mdi:content-copy" class="text-sm" />
                </button>
              </span>
            </dd>
            <dd v-else><span class="dim">None yet. The account has not signed a transaction.</span></dd>
          </dl>
        </section>
        </div>
      </div>

      <div class="cols">
        <section class="panel">
          <div class="panel-h"><h2>Delegations</h2><span class="meta">{{ delegations.length }} on this {{ edition.noun }}</span></div>
          <Empty v-if="!delegations.length" icon="mdi:account-switch-outline" title="No delegations">
            Nothing of this address is staked with a validator on this {{ edition.noun }}.
            <template #action>
              <RouterLink class="btn" :to="`/${chain}/staking`">See the validators</RouterLink>
            </template>
          </Empty>
          <div v-else class="tscroll">
            <table class="tbl">
              <thead>
                <tr>
                  <th scope="col">Validator</th>
                  <th scope="col" class="r">Delegation</th>
                  <th v-if="market.priced" scope="col" class="r">Value</th>
                  <th scope="col" class="r">Reward</th>
                  <th scope="col" class="r"><span class="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in delegationRows" :key="item.address">
                  <td>
                    <ValidatorWho v-if="item.validator" :validator="item.validator" :sub="item.self ? 'Self-delegation' : ''" />
                    <RouterLink v-else class="mono" :to="`/${chain}/staking/${item.address}`">{{ item.address }}</RouterLink>
                  </td>
                  <td class="r num">{{ figure(item.staked) }} <span class="dim">{{ unit }}</span></td>
                  <td v-if="market.priced" class="r num">
                    <span v-if="item.usd !== undefined">≈ {{ dollars(item.usd) }}</span>
                    <span v-else class="dim">—</span>
                  </td>
                  <td class="r num">{{ figure(item.reward) }} <span class="dim">{{ unit }}</span><span v-if="item.more" class="dim"> +{{ item.more }} token{{ item.more === 1 ? '' : 's' }}</span></td>
                  <td class="r"><RouterLink class="btn btn-sm" :to="`/${chain}/staking/${item.address}`">Validator</RouterLink></td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div v-if="unbonding.length" class="cols">
        <section class="panel">
          <div class="panel-h"><h2>Unbonding</h2><span class="meta">{{ int(releasingEntries) }} on its way back</span></div>
          <div class="tscroll">
            <table class="tbl">
              <thead>
                <tr>
                  <th scope="col">Validator</th>
                  <th scope="col" class="r">Amount</th>
                  <th scope="col">Requested at</th>
                  <th scope="col">Completes</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in unbondingRows" :key="`${item.address}-${item.entry.creation_height}-${item.index}`">
                  <td>
                    <ValidatorWho v-if="item.validator" :validator="item.validator" />
                    <RouterLink v-else class="mono" :to="`/${chain}/staking/${item.address}`">{{ item.address }}</RouterLink>
                  </td>
                  <td class="r num">{{ figure(item.balance) }} <span class="dim">{{ unit }}</span></td>
                  <td class="num">
                    <RouterLink class="id" :to="`/${chain}/block/${item.entry.creation_height}`">#{{ int(item.entry.creation_height) }}</RouterLink>
                  </td>
                  <td>
                    <span class="num">{{ clock(item.entry.completion_time) }}</span>
                    <span class="dim"> · {{ ago(item.entry.completion_time) }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div class="cols">
        <section class="panel">
          <div class="panel-h">
            <h2>Transactions</h2>
            <div class="seg" role="group" aria-label="Transactions">
              <button type="button" :aria-pressed="tab === 'sent'" @click="tab = 'sent'">Sent<span class="count">{{ sent.length }}</span></button>
              <button type="button" :aria-pressed="tab === 'received'" @click="tab = 'received'">Received<span class="count">{{ received.length }}</span></button>
            </div>
          </div>
          <Empty v-if="!txRows.length" icon="mdi:swap-horizontal" :title="tab === 'sent' ? 'No transactions sent' : 'No transactions received'">
            <template v-if="unindexed">The {{ edition.noun }}'s transaction index does not carry this address's history.</template>
            <template v-else>This {{ edition.noun }}'s API returns no {{ tab === 'sent' ? 'sent' : 'incoming' }} transaction for the address.</template>
          </Empty>
          <div v-else class="tscroll"><TxTable :rows="txRows" :chain="chain" /></div>
          <div class="panel-f">
            <span>Sent lists the latest transactions the address signed; received, the latest that paid it.</span>
          </div>
        </section>
      </div>
    </template>

    <div class="modal" :class="{ 'modal-open': qrOpen }" role="dialog" aria-modal="true" aria-labelledby="address-qr-title">
      <div class="modal-box">
        <div class="flex w-full flex-col gap-3">
        <div class="flex items-center justify-between">
          <h2 id="address-qr-title" class="text-base font-semibold">Address QR code</h2>
          <button type="button" class="btn btn-circle btn-sm" aria-label="Close" @click="qrOpen = false">
            <Icon icon="mdi:close" class="text-base" />
          </button>
        </div>
        <img :src="qrCode" alt="QR code of the address" class="mx-auto my-4 h-56 w-56 rounded bg-white p-2" />
        <button type="button" class="hash w-full justify-center" @click="copy(address)">
          <span>{{ address }}</span>
          <Icon icon="mdi:content-copy" class="text-sm" />
        </button>
        </div>
      </div>
      <button type="button" class="modal-backdrop" aria-label="Close" @click="qrOpen = false"></button>
    </div>
  </div>
</template>
