<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { parseCoins } from '@cosmjs/stargate';
import { fromBase64 } from '@cosmjs/encoding';
import { Icon } from '@/plugins/icons';
import { useBaseStore, useBlockchain, useBookmarks, useFormatter, useNotice, useStakingStore, useWalletStore } from '@/stores';
import { useActiveSet } from '@/composables/useActiveSet';
import { useCopy } from '@/composables/useCopy';
import { useWorth } from '@/composables/useWorth';
import { stringToUint8Array, uint8ArrayToString } from '@/libs/utils';
import { consensusPubkeyToHexAddress, operatorAddressToAccount, pubKeyToValcons } from '@/libs/address';
import { consensusAddress, monogram } from '@/libs/validators';
import { avatarOf, discardAvatar } from '@/libs/avatars';
import { ago, clock, int, percent, short, span } from '@/libs/format';
import { rowOfResponse } from '@/libs/tx';
import { isCommit, websiteUrl } from '@/libs/misc';
import { PageRequest, type Coin, type PaginatedTxs, type SlashingParam, type Validator } from '@/types';
import PageHead from '@/components/PageHead.vue';
import TxTable from '@/components/TxTable.vue';
import Empty from '@/components/Empty.vue';
import PaginationBar from '@/components/PaginationBar.vue';
import ConnectButton from '@/components/ConnectButton.vue';
import CoinLines from '@/components/CoinLines.vue';
import { edition } from '@/libs/edition';

const props = defineProps(['validator', 'chain']);

const staking = useStakingStore();
const base = useBaseStore();
const blockchain = useBlockchain();
const format = useFormatter();
const wallet = useWalletStore();
const copy = useCopy();
const worth = useWorth();
const bookmarks = useBookmarks();
const notice = useNotice();
const { active, share, rank } = useActiveSet();

// The validator, and what is read for it alone.
const v = ref<Validator | null>(null);
const website = computed(() => websiteUrl(v.value?.description?.website));
// The lane's API did not return it.
const missing = ref(false);
const selfBonded = ref<{ balance: Coin } | null>(null);
const rewards = ref<Coin[]>([]);
const commission = ref<Coin[]>([]);
const slashing = ref<SlashingParam>({} as SlashingParam);
const missed = ref<number | null>(null);
const txs = ref<PaginatedTxs | null>(null);
// How many addresses stake with the validator, and the largest of them where the list is short enough to be
// read whole.
const delegators = ref<number | null>(null);
const largest = ref<{ address: string; amount: number; self: boolean }[]>([]);
const readingDelegators = ref(false);

// What the commission and the rewards come to in dollars.
const commissionWorth = computed(() => worth.of(commission.value));
const rewardWorth = computed(() => worth.of(rewards.value));
worth.track(() => commission.value);
worth.track(() => rewards.value);
// Whether any of a list of coins is held: the distribution module names coins it holds nothing of.
const held = (coins: Coin[]) => coins.some((coin) => Number(coin.amount) > 0);

// The validator is kept at hand under its moniker.
const saved = computed(() => !!bookmarks.of(props.chain, props.validator));
function keep() {
  const kept = bookmarks.toggle(
    props.chain,
    props.validator,
    v.value?.description?.moniker || props.validator,
  );
  notice.show(kept ? 'Saved. Search lists it from now on.' : 'No longer saved.');
}

/* ---------- what is derived from the validator ---------- */

const isActive = computed(() => v.value?.status === 'BOND_STATUS_BONDED');
const STATUS: Record<string, string> = { BOND_STATUS_BONDED: 'Bonded', BOND_STATUS_UNBONDING: 'Unbonding' };
const status = computed(() => (v.value?.jailed ? 'Jailed' : STATUS[v.value?.status || ''] || 'Unbonded'));
const rates = computed(() => v.value?.commission?.commission_rates);
const window = computed(() => Number(slashing.value.signed_blocks_window || 0));
const uptime = computed(() =>
  missed.value === null || !window.value ? null : (window.value - missed.value) / window.value,
);
// The staking token as the pages name it: uluna reads LUNA.
const symbol = computed(() => staking.params.bond_denom?.replace(/^u/, '').toUpperCase() || '');
const logo = computed(() => avatarOf(v.value?.description?.identity));
const selfRate = computed(() =>
  selfBonded.value?.balance?.amount && v.value?.tokens
    ? Number(selfBonded.value.balance.amount) / Number(v.value.tokens)
    : null,
);
const unbondingTime = computed(() => {
  const time = v.value?.unbonding_time;
  return time && !time.startsWith('1970') ? time : '';
});

// The commission rate on a scale from zero to its maximum, which is how often a delegator meets it.
const scale = computed(() => {
  const max = Number(rates.value?.max_rate || 0);
  const rate = Number(rates.value?.rate || 0);
  return { rate: max ? (rate / max) * 100 : 0, max };
});

// Whether the validator signed each of the latest blocks the explorer has seen.
const signedBlocks = computed(() => {
  if (!v.value) return [];
  const address = consensusAddress(v.value);
  return base.recents
    .filter((b) => b.block?.header?.height)
    .map((b) => {
      const signature = (b.block.last_commit?.signatures || []).find((s) => s.validator_address === address);
      return { height: b.block.header.height, signed: !!signature && isCommit(signature.block_id_flag) };
    });
});
const missedBlocks = computed(() => signedBlocks.value.filter((b) => !b.signed).length);

/* ---------- addresses ---------- */

const account = computed(() => (props.validator ? operatorAddressToAccount(props.validator) : ''));
const signer = computed(() =>
  v.value ? pubKeyToValcons(v.value.consensus_pubkey, blockchain.current?.bech32ConsensusPrefix || '') : '',
);
const hex = computed(() => (v.value ? consensusPubkeyToHexAddress(v.value.consensus_pubkey) : ''));

/* ---------- the connected wallet ---------- */

const myDelegation = computed(
  () => wallet.delegations.find((x) => x.delegation.validator_address === props.validator) || null,
);
const myReward = computed(() => wallet.rewards.rewards?.find((x) => x.validator_address === props.validator)?.reward);

/* ---------- voting power events ---------- */

const events = ref<PaginatedTxs | null>(null);
const eventPage = new PageRequest();
const eventType = ref<'delegate' | 'unbond'>('delegate');

function loadEvents(page: number, type: string = eventType.value) {
  eventType.value = type as typeof eventType.value;
  eventPage.setPage(page);
  eventPage.setPageSize(5);
  const mine = run;
  const validator = props.validator;
  blockchain.rpc
    ?.getTxs(`?order_by=2&events={type}.validator='{validator}'`, { type, validator }, eventPage)
    .then((res) => {
      if (mine === run) events.value = res;
    })
    .catch(() => {
      // The lane's API does not answer this search; the panel says so.
      if (mine === run) events.value = null;
    });
}

// The amount a voting power event moved, read from the transaction's attributes. Older transactions carry the
// attribute names and values in base64.
function amountOf(txEvents: { type: string; attributes: { key: string; value: string }[] }[]): string {
  const attributes = (txEvents || [])
    .filter((x) => x.type === eventType.value)
    .map((x) =>
      x.attributes.some((attr) => attr.key === 'amount')
        ? Object.fromEntries(x.attributes.map((attr) => [attr.key, attr.value]))
        : Object.fromEntries(
            x.attributes.map((attr) => [uint8ArrayToString(fromBase64(attr.key)), uint8ArrayToString(fromBase64(attr.value))]),
          ),
    );
  const coins = parseCoins(attributes.map((x) => x.amount).filter(Boolean).join(','));
  return coins.map((coin) => format.formatToken(coin)).join(', ');
}

function delegatorsOf(messages: any[]): string[] {
  return Array.from(new Set((messages || []).map((x) => x.delegator_address || x.grantee).filter(Boolean)));
}

const txRows = computed(() => (txs.value?.tx_responses || []).map(rowOfResponse));

/* ---------- delegators ---------- */

// The chain lists a validator's delegations by address and not by size, so a largest-first order takes every
// page of them. A list longer than this is counted, and not ranked: the largest of a part of a list ordered by
// address says nothing of the largest of the list.
const RANKED_UNTIL = 1200;
const PAGE = 200;

async function loadDelegators(validator: string, mine: number) {
  delegators.value = null;
  largest.value = [];
  readingDelegators.value = true;
  try {
    const rpc = blockchain.rpc;
    const page = new PageRequest();
    page.limit = PAGE;
    page.count_total = true;
    const kept: { address: string; amount: number }[] = [];
    let total = 0;
    for (let offset = 0; ; offset += PAGE) {
      page.offset = offset;
      const answer = await rpc.getStakingValidatorsDelegations(validator, page);
      // Another validator was opened while this one's delegators were being read.
      if (mine !== run) return;
      const rows = answer.delegation_responses || [];
      total = Number(answer.pagination?.total || 0);
      for (const row of rows) kept.push({ address: row.delegation.delegator_address, amount: Number(row.balance.amount) });
      // Read to the end of the list, and no further than what is ranked.
      if (!rows.length || (total && kept.length >= total) || kept.length >= RANKED_UNTIL) break;
    }
    if (mine !== run) return;
    delegators.value = total || kept.length;
    // Ranked only where the whole list was read.
    if (kept.length >= delegators.value) {
      largest.value = kept
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 10)
        .map((row) => ({ ...row, self: row.address === account.value }));
    }
  } catch (error) {
    // The count was not returned; the panel says so.
    if (mine === run) delegators.value = null;
  } finally {
    if (mine === run) readingDelegators.value = false;
  }
}

/* ---------- loading ---------- */

// Everything on this page is read for one validator. Opening another validator while this one is still loading
// abandons the earlier read.
let run = 0;
function load() {
  const mine = ++run;
  const validator = props.validator;
  const rpc = blockchain.rpc;
  v.value = null;
  missing.value = false;
  selfBonded.value = null;
  rewards.value = [];
  commission.value = [];
  slashing.value = {} as SlashingParam;
  missed.value = null;
  txs.value = null;
  events.value = null;
  delegators.value = null;
  largest.value = [];
  readingDelegators.value = false;
  if (!validator || !rpc) return;

  // The active set is loaded already, so the page can open on what it holds and take the API's answer after.
  v.value = staking.validators.find((x) => x.operator_address === validator) || null;

  loadDelegators(validator, mine);

  staking
    .fetchValidator(validator)
    .then((res) => {
      if (mine !== run) return;
      v.value = res.validator;
      staking.fetchMissedBlocks().then((out) => {
        if (mine === run) missed.value = out[consensusAddress(res.validator)] ?? null;
      });
    })
    .catch(() => {
      if (mine === run) missing.value = true;
    });

  rpc.getSlashingParams().then((res) => {
    if (mine === run) slashing.value = res.params;
  });

  staking
    .fetchValidatorDelegation(validator, account.value)
    .then((x) => {
      if (mine === run) selfBonded.value = x?.delegation_response || null;
    })
    .catch(() => {
      // A validator with no self delegation has none to show.
    });

  rpc.getDistributionValidatorOutstandingRewards(validator).then((res) => {
    if (mine !== run) return;
    rewards.value = [...(res.rewards?.rewards || [])].sort((a, b) => Number(b.amount) - Number(a.amount));
    rewards.value.forEach((x) => {
      if (x.denom.startsWith('ibc/')) format.fetchDenomTrace(x.denom);
    });
  });
  rpc.getDistributionValidatorCommission(validator).then((res) => {
    if (mine !== run) return;
    commission.value = [...(res.commission?.commission || [])].sort((a, b) => Number(b.amount) - Number(a.amount));
    commission.value.forEach((x) => {
      if (x.denom.startsWith('ibc/')) format.fetchDenomTrace(x.denom);
    });
  });

  rpc
    .getTxsBySender(account.value)
    .then((x) => {
      if (mine === run) txs.value = x;
    })
    .catch(() => {
      // Without the search the panel has nothing to list.
    });

  loadEvents(1, 'delegate');
}

watch(() => props.validator, load, { immediate: true });
watch(() => props.chain, load);

const laneName = computed(() => blockchain.current?.prettyName || blockchain.chainName);
const details = computed(() => v.value?.description?.details?.trim() || '');
</script>


<template>
  <div>
    <PageHead>
      <template #default>
        <img
          v-if="logo"
          class="mg mg--img mg--lg"
          :src="logo"
          alt=""
          @error="discardAvatar(v?.description?.identity, $event)"
        />
        <span v-else class="mg mg--lg">{{ monogram(v?.description?.moniker) }}</span>
        <span class="status" :class="{ 'status--danger': v?.jailed, 'status--idle': v && !isActive }">
          <span class="led" :class="{ 'led--danger': v?.jailed, 'led--idle': v && !isActive }"></span>
          {{ v?.description?.moniker || 'Validator' }}
        </span>
      </template>
      <template #sub>
        <template v-if="v">
          <template v-if="isActive">{{ rank(v) }} of {{ active.length }} in the active set on {{ laneName }}.</template>
          <template v-else>{{ status }} on {{ laneName }}<template v-if="unbondingTime">, until {{ clock(unbondingTime) }}</template>.</template>
          <template v-if="v.description?.website">
            · <a v-if="website" :href="website" target="_blank" rel="noopener noreferrer" class="mono">{{ v.description.website }}</a>
            <span v-else class="mono">{{ v.description.website }}</span>
          </template>
        </template>
        <template v-else-if="!missing">Reading the validator…</template>
      </template>
      <template #actions>
        <button type="button" class="btn" :aria-pressed="saved" @click="keep">
          <Icon :icon="saved ? 'mdi:star' : 'mdi:star-outline'" class="text-base" />{{ saved ? 'Saved' : 'Save' }}
        </button>
        <RouterLink class="btn" :to="`/${chain}/staking`">
          <Icon icon="mdi:arrow-left" class="text-base" />All validators
        </RouterLink>
      </template>
    </PageHead>

    <div v-if="missing" class="cols">
      <section class="panel">
        <Empty icon="mdi:account-alert-outline" title="Validator not returned">
          This {{ edition.noun }}’s API did not return this validator. It may belong to another {{ edition.noun }}, or the {{ edition.noun }} may not be answering.
          <template #action><RouterLink class="btn btn-primary" :to="`/${chain}/staking`">All validators</RouterLink></template>
        </Empty>
      </section>
    </div>

    <template v-else>
      <dl class="readout">
        <div>
          <dt>Rank</dt>
          <dd>{{ v && isActive ? int(rank(v)) : '—' }}</dd>
        </div>
        <div>
          <dt>Voting power</dt>
          <dd>{{ v ? format.formatToken({ amount: v.tokens, denom: staking.params.bond_denom }, false, '0,0') : '—' }}<small v-if="v"> {{ symbol }}</small></dd>
        </div>
        <div>
          <dt>Share</dt>
          <dd>{{ v && isActive ? percent(share(v)) : '—' }}</dd>
        </div>
        <div>
          <dt>Commission</dt>
          <dd>{{ percent(rates?.rate) }}</dd>
        </div>
        <div>
          <dt>Max commission</dt>
          <dd>{{ percent(rates?.max_rate) }}</dd>
        </div>
        <div>
          <dt>Uptime</dt>
          <dd>{{ uptime === null ? '—' : percent(uptime) }}<small v-if="uptime !== null"> of {{ int(window) }}</small></dd>
        </div>
        <div>
          <dt>Delegators</dt>
          <dd>{{ delegators === null ? '—' : int(delegators) }}</dd>
        </div>
      </dl>

      <div class="cols cols-2">
        <section class="panel">
          <div class="panel-h"><h2>Commission</h2></div>
          <div class="panel-b">
            <div class="scale" role="img" :aria-label="`Commission ${percent(rates?.rate)} of a maximum ${percent(rates?.max_rate)}`">
              <i :style="{ width: `${scale.rate}%` }"></i>
              <b :style="{ left: `${scale.rate}%` }"></b>
            </div>
            <div class="hint hint--row"><span>0%</span><span>Max {{ percent(rates?.max_rate) }}</span></div>
            <dl class="kv">
              <dt>Rate</dt>
              <dd>{{ percent(rates?.rate) }}</dd>
              <dt>Maximum</dt>
              <dd>{{ percent(rates?.max_rate) }}</dd>
              <dt>Change per day</dt>
              <dd>at most {{ percent(rates?.max_change_rate) }}</dd>
              <dt>Last changed</dt>
              <dd>{{ clock(v?.commission?.update_time) || '—' }}</dd>
              <dt>Unbonding</dt>
              <dd>{{ span(staking.params?.unbonding_time).value }} {{ span(staking.params?.unbonding_time).unit }}</dd>
            </dl>
          </div>
        </section>

        <section class="panel">
          <div class="panel-h">
            <h2>Signed blocks</h2>
            <span class="meta">last {{ signedBlocks.length }}</span>
          </div>
          <div class="panel-b">
            <div v-if="signedBlocks.length" class="ubars-wrap">
              <div class="ubars" role="img" :aria-label="`${signedBlocks.length - missedBlocks} of ${signedBlocks.length} latest blocks signed`">
                <i v-for="b in signedBlocks" :key="b.height" :class="{ 'is-miss': !b.signed }"></i>
              </div>
            </div>
            <p v-else class="muted">No block has been seen on this {{ edition.noun }} yet.</p>
            <dl class="kv" style="margin-top: 12px">
              <dt>Signed</dt>
              <dd>{{ signedBlocks.length ? `${int(signedBlocks.length - missedBlocks)} of ${int(signedBlocks.length)}` : '—' }}</dd>
              <dt>Missed in window</dt>
              <dd>{{ missed === null ? '—' : `${int(missed)} of ${int(window)}` }}</dd>
            </dl>
            <p class="note">
              Each mark is one of the latest blocks this explorer has seen on the {{ edition.noun }}. A hollow mark is a block the
              validator did not sign. The window is the slashing module’s: a validator is jailed after missing more
              than {{ percent(slashing.min_signed_per_window) }} of it.
            </p>
          </div>
        </section>
      </div>

      <div class="cols cols-2">
        <section class="panel">
          <div class="panel-h"><h2>About</h2><span class="chip" :class="{ 'chip--danger': v?.jailed }">{{ status }}</span></div>
          <dl class="kv panel-b">
            <dt>Website</dt>
            <dd>
              <a v-if="website" :href="website" target="_blank" rel="noopener noreferrer">{{ v?.description?.website }}</a>
              <span v-else-if="v?.description?.website">{{ v.description.website }}</span>
              <span v-else class="dim">Not provided</span>
            </dd>
            <dt>Contact</dt>
            <dd>
              <a v-if="v?.description?.security_contact" :href="`mailto:${v.description.security_contact}`">{{ v.description.security_contact }}</a>
              <span v-else class="dim">Not provided</span>
            </dd>
            <dt>Details</dt>
            <dd><span v-if="details" class="measure">{{ details }}</span><span v-else class="dim">Not provided</span></dd>
            <dt>Keybase</dt>
            <dd><span v-if="v?.description?.identity" class="mono">{{ v.description.identity }}</span><span v-else class="dim">Not provided</span></dd>
            <dt>Self delegation</dt>
            <dd>{{ format.formatToken(selfBonded?.balance) }}<span v-if="selfRate !== null" class="dim"> · {{ percent(selfRate) }}</span></dd>
            <dt>Min self delegation</dt>
            <dd>{{ v?.min_self_delegation ? `${int(v.min_self_delegation)} ${symbol}` : '—' }}</dd>
            <dt v-if="unbondingTime">Unbonding</dt>
            <dd v-if="unbondingTime">{{ clock(unbondingTime) }} · {{ ago(unbondingTime) }}</dd>
          </dl>
        </section>

        <section class="panel">
          <div class="panel-h">
            <h2>Your delegation</h2>
            <span v-if="wallet.currentAddress" class="status"><span class="led"></span>Connected</span>
          </div>
          <dl v-if="wallet.currentAddress && myDelegation" class="mini panel-b">
            <div><dt>Delegated</dt><dd>{{ format.formatToken(myDelegation.balance) }}</dd></div>
            <div><dt>Rewards</dt><dd>{{ format.formatTokens(myReward) || `0 ${symbol}` }}</dd></div>
          </dl>
          <div v-else-if="wallet.currentAddress" class="panel-b">
            <Empty icon="mdi:wallet-outline" title="No delegation to this validator" />
          </div>
          <div v-else class="panel-b">
            <Empty icon="mdi:wallet-outline" title="Connect your wallet to see your stake here">
              Delegations and rewards are read from {{ laneName }} for your address.
              <template #action><ConnectButton /></template>
            </Empty>
          </div>
        </section>
      </div>

      <!-- Three panels to a row: the addresses, what the distribution module holds, and who stakes here. -->
      <div class="cols cols-3">
        <section class="panel">
          <div class="panel-h"><h2>Addresses</h2></div>
          <dl class="kv panel-b">
            <dt>Account</dt>
            <dd class="hash">
              <RouterLink class="mono" :to="`/${chain}/account/${account}`">{{ account }}</RouterLink>
              <button type="button" class="copy" title="Copy account address" aria-label="Copy account address" @click="copy(account)"><Icon icon="mdi:content-copy" class="text-sm" /></button>
            </dd>
            <dt>Operator</dt>
            <dd class="hash">
              <span class="mono">{{ props.validator }}</span>
              <button type="button" class="copy" title="Copy operator address" aria-label="Copy operator address" @click="copy(props.validator)"><Icon icon="mdi:content-copy" class="text-sm" /></button>
            </dd>
            <dt>Signer</dt>
            <dd class="hash">
              <span class="mono">{{ signer }}</span>
              <button type="button" class="copy" title="Copy signer address" aria-label="Copy signer address" @click="copy(signer)"><Icon icon="mdi:content-copy" class="text-sm" /></button>
            </dd>
            <dt>Hex</dt>
            <dd class="hash">
              <span class="mono">{{ hex }}</span>
              <button type="button" class="copy" title="Copy hex address" aria-label="Copy hex address" @click="copy(hex)"><Icon icon="mdi:content-copy" class="text-sm" /></button>
            </dd>
            <dt>Public key</dt>
            <dd class="hash">
              <span class="mono">{{ v?.consensus_pubkey?.['@type']?.split('.').at(-2) }} · {{ v?.consensus_pubkey?.key }}</span>
              <button type="button" class="copy" title="Copy public key" aria-label="Copy public key" @click="copy(v?.consensus_pubkey?.key || '')"><Icon icon="mdi:content-copy" class="text-sm" /></button>
            </dd>
          </dl>
        </section>

        <!-- What the distribution module holds for the validator: each coin as its own line, in dollars where the
             market lists it. -->
        <section class="panel">
          <div class="panel-h"><h2>Commission and rewards</h2></div>
          <div class="panel-b">
            <div class="field-label">Commission</div>
            <CoinLines v-if="held(commission)" class="list--bleed" :coins="commission" :total="commissionWorth" />
            <p v-else class="dim">None collected</p>
            <div class="gap"></div>
            <div class="field-label">Outstanding rewards</div>
            <CoinLines v-if="held(rewards)" class="list--bleed" :coins="rewards" :total="rewardWorth" />
            <p v-else class="dim">None outstanding</p>
          </div>
          <p class="note px-4">
            Held by the distribution module for this validator and its delegators, as this {{ edition.noun }} carries them.
          </p>
        </section>

        <!-- Who stakes with the validator. The count is the chain's own; the largest are ranked only where every
             delegation was read. -->
        <section class="panel">
          <div class="panel-h">
            <h2>Delegators</h2>
            <span class="meta">{{
              delegators === null ? (readingDelegators ? 'Reading…' : 'Not returned') : `${int(delegators)} address${delegators === 1 ? '' : 'es'}`
            }}</span>
          </div>
          <div v-if="largest.length" class="tscroll">
            <table class="tbl">
              <thead>
                <tr>
                  <th scope="col">Address</th>
                  <th scope="col" class="r">Stake</th>
                  <th scope="col" class="r">Share</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in largest" :key="item.address">
                  <td class="num">
                    <!-- The address as a table shows it; the three columns share a third of the page. -->
                    <RouterLink class="id" :to="`/${chain}/account/${item.address}`" :title="item.address">{{ short(item.address) }}</RouterLink>
                    <span v-if="item.self" class="chip chip--live">Self</span>
                  </td>
                  <td class="r num">{{ format.formatToken({ denom: staking.params.bond_denom, amount: String(item.amount) }, false, '0,0.[00]') }} {{ symbol }}</td>
                  <td class="r num">{{ percent(item.amount / Number(v?.tokens || 0)) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-else-if="delegators !== null" class="panel-b">
            <p class="muted">
              {{ int(delegators) }} addresses stake with this validator. The {{ edition.noun }} lists them by address and not by size, so the
              largest of so many are not ranked here.
            </p>
          </div>
          <Empty v-else icon="mdi:account-switch-outline" title="Delegators not returned">
            This {{ edition.noun }}’s API did not say how many addresses stake with the validator.
          </Empty>
          <div v-if="largest.length" class="panel-f">
            <span>The ten largest stakes, of every delegation with this validator.</span>
          </div>
        </section>
      </div>

      <div class="cols cols-2">
        <section class="panel">
          <div class="panel-h">
            <h2>Voting power events</h2>
            <div class="seg" role="group" aria-label="Event type">
              <button type="button" :aria-pressed="eventType === 'delegate'" @click="loadEvents(1, 'delegate')">Delegate</button>
              <button type="button" :aria-pressed="eventType === 'unbond'" @click="loadEvents(1, 'unbond')">Unbond</button>
            </div>
          </div>
          <Empty v-if="!events?.tx_responses?.length" icon="mdi:swap-vertical" :title="events ? `No ${eventType} events returned` : 'Events not available'">
            <template v-if="events">The {{ edition.noun }}’s indexer has returned no {{ eventType }} event for this validator.</template>
            <template v-else>This {{ edition.noun }}’s API does not answer a search for them.</template>
          </Empty>
          <div v-else class="tscroll">
            <table class="tbl">
              <thead>
                <tr>
                  <th scope="col">Delegator</th>
                  <th scope="col" class="r">Amount</th>
                  <th scope="col">Block</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in events.tx_responses" :key="item.txhash">
                  <td>
                    <RouterLink v-for="d in delegatorsOf(item.tx?.body?.messages)" :key="d" class="id" :to="`/${chain}/account/${d}`">{{ d }}</RouterLink>
                  </td>
                  <td class="r num" :class="eventType === 'delegate' ? 't-live' : 't-danger'">
                    <RouterLink :to="`/${chain}/tx/${item.txhash}`">{{ eventType === 'delegate' ? '+' : '−' }} {{ amountOf(item.events) }}</RouterLink>
                  </td>
                  <td>
                    <RouterLink class="id" :to="`/${chain}/block/${item.height}`">{{ int(item.height) }}</RouterLink>
                    <span class="dim"> · {{ ago(item.timestamp) }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <PaginationBar :total="events?.pagination?.total" :limit="eventPage.limit" :callback="(p: number) => loadEvents(p)" />
        </section>

        <section class="panel">
          <div class="panel-h"><h2>Transactions</h2><span class="meta">signed by the validator’s account</span></div>
          <Empty v-if="!txRows.length" icon="mdi:swap-horizontal" :title="txs ? 'No transactions returned' : 'Transactions not available'">
            <template v-if="txs">Nothing signed by this validator’s account has been included in a block this {{ edition.noun }}’s indexer holds.</template>
            <template v-else>This {{ edition.noun }}’s API does not answer a search for them.</template>
          </Empty>
          <div v-else class="tscroll"><TxTable :rows="txRows" :chain="chain" /></div>
        </section>
      </div>
    </template>
  </div>
</template>
