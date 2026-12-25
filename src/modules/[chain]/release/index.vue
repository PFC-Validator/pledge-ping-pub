<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import PageHead from '@/components/PageHead.vue';
import ConsensusUpgrade from '@/components/ConsensusUpgrade.vue';
import { useBlockchain, useStakingStore } from '@/stores';
import { useSearch } from '@/stores/useSearch';
import { display, loadPool, type PoolState } from '@/libs/liquidStaking';
import { loadLimits, type TransferLimits } from '@/libs/transferLimits';
import { span } from '@/libs/format';
import { edition } from '@/libs/edition';

// What v2.23 changes for the people who use the chain, in plain words, each beside what the chain itself says
// about it now. A chain has this page where its file lists the `release` feature.
const props = defineProps<{ chain: string }>();
const blockchain = useBlockchain();
const staking = useStakingStore();
const search = useSearch();

const endpoint = computed(() => (props.chain === blockchain.chainName ? blockchain.endpoint?.address || '' : ''));
const version = ref('');
const pool = shallowRef<PoolState>();
const limits = shallowRef<TransferLimits>();
// What has been asked and answered, or refused: until then a line says it is being read.
const over = ref({ version: false, pool: false, limits: false });
watch(endpoint, (url, _, cleanup) => {
  version.value = '';
  pool.value = undefined;
  limits.value = undefined;
  over.value = { version: false, pool: false, limits: false };
  if (!url) return;
  const controller = new AbortController();
  cleanup(() => controller.abort());
  const { signal } = controller;
  const read = <T,>(key: keyof typeof over.value, job: Promise<T>, keep: (found: T) => void) =>
    job.then((found) => { if (!signal.aborted) keep(found); }, () => undefined)
      .then(() => { if (!signal.aborted) over.value = { ...over.value, [key]: true }; });
  void read('version', blockchain.rpc.getBaseNodeInfo(), (found) => { version.value = found?.application_version?.version || ''; });
  void read('pool', loadPool(url, signal), (found) => { pool.value = found; });
  void read('limits', loadLimits(url, signal), (found) => { limits.value = found; });
}, { immediate: true });

const unbonding = computed(() => {
  const { value, unit } = span(staking.params?.unbonding_time);
  return unit ? `${value} ${unit}` : '';
});
type State = { text: string; kind?: 'live' | 'warn' };
const UNREAD = 'Not answered';
const staked = computed<State>(() => {
  if (!pool.value) return { text: over.value.pool ? UNREAD : 'Reading…' };
  return pool.value.blocker ? { text: 'Deposits closed', kind: 'warn' } : { text: 'Open', kind: 'live' };
});
const rate = computed(() => pool.value?.supply && !pool.value.inconsistent
  ? `1 xLUNA ≈ ${display((pool.value.backing * 1000000n) / pool.value.supply)} LUNA today.` : '');
const capped = computed<State>(() => {
  if (!limits.value) return { text: over.value.limits ? UNREAD : 'Reading…' };
  const count = limits.value.limits.length + limits.value.blocked.length;
  return count ? { text: `${count} in force`, kind: 'warn' } : { text: 'None set', kind: 'live' };
});
const tone = (state: State) => (state.kind ? `chip--${state.kind}` : '');
</script>

<route>
{ meta: { i18n: 'release' } }
</route>

<template>
  <div class="release">
    <PageHead page="What’s new"
      :sub="edition.rehearsal ? 'Terra’s v2.23 release, running here on test assets so you can try it first.' : 'What the v2.23 upgrade changes for you.'" />

    <section class="panel answer">
      <h2>Do I need to do anything? <span>No.</span></h2>
      <p>Your address, balance, staked LUNA, rewards and contracts all carry over. If you run a node or a validator, you do need the new software.</p>
      <p class="mono">{{ version ? `This ${edition.noun} is running ${version}` : over.version ? 'The running version was not returned' : 'Reading the running version…' }}</p>
    </section>

    <ConsensusUpgrade height="0" :round="0" :observed="false" />

    <section class="panel" aria-label="What changes for you">
      <div class="panel-h"><h2>What changes for you</h2></div>
      <ul>
        <li>
          <div>
            <h3>Stake LUNA and still be able to use it</h3>
            <p>Deposit LUNA and get xLUNA, a token that stands for your share of a staked pool. Its rewards are added for you, so each xLUNA is worth more LUNA over time. {{ rate }}</p>
            <p v-if="pool?.blocker" class="warning">{{ pool.blocker }}</p>
            <RouterLink :to="`/${chain}/liquid-staking`">See the pool and preview a deposit →</RouterLink>
          </div>
          <span class="chip" :class="tone(staked)">{{ staked.text }}</span>
        </li>
        <li>
          <div>
            <h3>Leave when you want, and see when your LUNA arrives</h3>
            <p>Redeeming xLUNA is not instant. It waits for the next batch, then takes {{ unbonding || 'the chain’s unbonding time' }} to unbond, the same as ordinary staking. Then you claim it. You can cancel until the batch closes.</p>
            <RouterLink :to="`/${chain}/liquid-staking`">Track your exits by address →</RouterLink>
          </div>
          <span v-if="pool" class="chip">{{ display(pool.queued) }} xLUNA queued</span>
        </li>
        <li>
          <div>
            <h3>Transfers to other chains can have a limit</h3>
            <p>The chain can cap how much of a token crosses a channel in a set number of hours, to slow down a theft. If your transfer is refused for this, nothing is lost: send less, or try again after the reset.</p>
            <RouterLink :to="`/${chain}/ibc/connection`">See what can still move right now →</RouterLink>
          </div>
          <span class="chip" :class="tone(capped)">{{ capped.text }}</span>
        </li>
        <li>
          <div>
            <h3>Validators can replace their signing key</h3>
            <p>A validator can now switch to a new key without starting again as a new validator. Your stake stays where it is and there is nothing to redo.</p>
            <RouterLink :to="`/${chain}/staking`">See the validators →</RouterLink>
          </div>
        </li>
        <li>
          <div>
            <h3>Before you send again, check here</h3>
            <p>Some older apps cannot read the upgraded chain’s reply and may say a payment failed when it went through. Look up the transaction hash before you repeat it.</p>
            <button type="button" class="linklike" @click="search.show()">Look up a transaction →</button>
          </div>
        </li>
      </ul>
    </section>

    <section class="panel" aria-label="What stays the same">
      <div class="panel-h"><h2>What stays the same</h2></div>
      <dl class="same">
        <div><dt>Ordinary staking</dt><dd>Works as before. Nobody is moved to xLUNA.</dd></div>
        <div><dt>Your wallet</dt><dd>Same address and the same recovery phrase. Nobody needs your phrase to upgrade you.</dd></div>
        <div><dt>Smart contracts</dt><dd>Same addresses, with the balances they had.</dd></div>
      </dl>
      <div class="panel-f">
        <a href="https://github.com/phoenix-directive/core/pull/39" target="_blank" rel="noopener noreferrer">The v2.23 release and its review ↗</a>
        <a href="https://join.pledge.pfc.zone/liquid-staking/" target="_blank" rel="noopener noreferrer">How xLUNA works ↗</a>
      </div>
    </section>
  </div>
</template>

<style scoped>
.release { display:grid; grid-template-columns:minmax(0,1fr); gap:16px; font-size:var(--fs-14); container-type:inline-size }
.answer { padding:20px 24px }
.answer h2 { font-size:var(--fs-20); font-weight:600 }
.answer h2 span,li a,li button,.panel-f a { color:hsl(var(--live-text)) }
.answer p,li p,dd { margin-top:6px; color:hsl(var(--text-2)); max-width:72ch }
.answer .mono { font-size:var(--fs-12) }
li { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:12px 24px; align-items:start; padding:18px 24px; border-top:1px solid var(--hairline) }
li:first-child { border-top:0 }
h3,dt { font-size:var(--fs-16); font-weight:600 }
li a,li button { display:inline-block; margin-top:8px; font-size:var(--fs-13) }
li p.warning { color:hsl(var(--warn-text)) }
.same { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:24px; padding:18px 24px }
.same dt { font-size:var(--fs-14) }
@container (max-width:680px) {
  .answer,.same { padding:16px }
  li { padding:16px; grid-template-columns:minmax(0,1fr) }
  li .chip { justify-self:start; grid-row:1 }
  .same { grid-template-columns:minmax(0,1fr); gap:14px }
}
</style>
