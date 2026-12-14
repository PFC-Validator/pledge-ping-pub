<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import PageHead from '@/components/PageHead.vue';
import { useBlockchain, useStakingStore } from '@/stores';
import { display, loadPool, preview, type PoolState } from '@/libs/liquidStaking';

const props = defineProps<{ chain: string }>();
const blockchain = useBlockchain();
const staking = useStakingStore();
const supported = computed(() => props.chain === blockchain.chainName && blockchain.current?.features?.includes('liquid-staking'));
const endpoint = computed(() => supported.value && blockchain.current?.endpoints.rest?.find(
  (item) => item.address === blockchain.endpoint.address
)?.address);
const reload = ref(0);
const failed = ref(false);
const pool = shallowRef<PoolState>();
const amount = ref('1');
const quote = computed(() => pool.value && preview(pool.value, amount.value));
const next = computed(() => pool.value && new Date(pool.value.next).toLocaleString('en-US', {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC',
}));
const validators = computed(() => new Map(staking.validators.map(v => [v.operator_address, v.description.moniker])));
const largest = computed(() => pool.value?.rows.reduce((high, t) =>
  [t.target, t.delegated].reduce((a, b) => a > b ? a : b, high), 1n) || 1n);
const width = (value: bigint) => Number(value * 10000n / largest.value) / 100 + '%';

watch([endpoint, reload], async ([url], _, cleanup) => {
  pool.value = undefined;
  failed.value = false;
  if (!url) return;
  const controller = new AbortController();
  cleanup(() => controller.abort());
  try {
    const result = await loadPool(url, controller.signal);
    if (!controller.signal.aborted) pool.value = result;
  } catch {
    if (!controller.signal.aborted) failed.value = true;
  }
}, { immediate: true });
</script>

<route>
{ meta: { i18n: 'liquid-staking' } }
</route>

<template>
  <div class="liquid">
    <PageHead page="Liquid staking" sub="Deposit LUNA into the native staking pool and receive xLUNA, a transferable share of its stake.">
      <template #actions>
        <a class="btn btn-sm" href="https://join.pledge.pfc.zone/liquid-staking/" target="_blank" rel="noopener noreferrer">How xLUNA works ↗</a>
        <button v-if="supported" class="btn btn-sm" @click="reload++">Refresh</button>
      </template>
    </PageHead>
    <p v-if="!supported" role="status">Native xLUNA is unavailable on this network.</p>
    <p v-else-if="failed || (!endpoint && blockchain.connErr)" role="alert">Could not verify the xLUNA pool. Refresh or select another endpoint.</p>
    <p v-else-if="!pool" role="status">Checking deposits and validator eligibility…</p>
    <template v-else>
      <section class="panel" aria-label="Deposit preview">
        <div class="state">
          <div>
            <h2 :class="pool.blocker ? 'warning' : 'good'">{{ pool.blocker ? 'Deposits unavailable' : 'Deposit preview' }}</h2>
            <p>{{ pool.blocker || 'Eligible validators can receive stake. The chain checks limits when a deposit executes.' }}</p>
          </div>
          <div class="context"><strong>Pledge v2 · Rehearsal</strong><p>Read-only · Test assets</p></div>
        </div>
        <div class="flow">
          <div>
            <label for="luna">LUNA to deposit</label>
            <div class="quantity">
              <input id="luna" v-model="amount" type="text" inputmode="decimal" maxlength="31" autocomplete="off"
                :aria-invalid="!!quote?.error" aria-describedby="estimate" />
              <b>LUNA</b>
            </div>
            <p v-if="!pool.supply">First deposit minimum · {{ display(pool.minimum) }} LUNA</p>
            <p v-else>1 xLUNA ≈ {{ display(pool.backing * 1000000n / pool.supply) }} LUNA</p>
          </div>
          <div class="through">
            <span>{{ pool.eligible }} eligible {{ pool.eligible === 1 ? 'validator' : 'validators' }}</span>
            <div class="deposit-path" :class="{ blocked: pool.blocker }" aria-hidden="true"><i></i></div>
            <span>{{ pool.blocker ? 'Preview only' : 'Native staking pool' }}</span>
          </div>
          <div id="estimate" aria-live="polite">
            <span>Estimated receipt</span>
            <div class="receipt">{{ quote?.shares ? display(quote.shares) : '—' }} <b>xLUNA</b></div>
            <p v-if="quote?.error" class="warning">{{ quote.error }}</p>
            <p v-else-if="!pool.supply">The pool keeps {{ display(pool.lock) }} xLUNA locked on the first deposit.</p>
            <p v-else>Rewards compound before minting, so the final amount can change.</p>
          </div>
        </div>
        <div v-if="!pool.blocker && quote?.shares" class="prepare">
          <h3>Prepare an unsigned deposit</h3>
          <p>Use the Pledge v2 CLI with your own test address as FROM. This sets the estimate as your minimum receipt. If fewer shares would be issued, the deposit fails.</p>
          <code>terrad tx liquidstaking deposit {{ quote.amount }}uluna {{ quote.shares }} --from "$FROM" --chain-id pledgeway-rehearsal-1 --node https://rpc.pledge-v2.pfc.zone --generate-only</code>
          <p>The lanes share a chain ID. Review the lane and transaction before signing outside the explorer.</p>
        </div>
        <div class="panel-f">Redeeming xLUNA queues an exit. LUNA becomes claimable after unbonding. Validator slashing can reduce its value.</div>
      </section>
      <section class="panel">
        <div class="panel-h"><h2>Pool balances</h2><span class="meta">Epoch {{ pool.epoch }} · Next boundary {{ next }} UTC</span></div>
        <dl>
          <div><dt>Staked backing</dt><dd>{{ display(pool.backing) }} LUNA</dd></div>
          <div><dt>Shares issued</dt><dd>{{ display(pool.supply) }} xLUNA</dd></div>
          <div><dt>Pending rewards</dt><dd>{{ display(pool.pending) }} LUNA</dd></div>
          <div><dt>Queued for exit</dt><dd>{{ display(pool.queued) }} xLUNA</dd></div>
        </dl>
        <div class="panel-h"><h2>Validator allocation</h2><span v-if="pool.rows.length" class="meta">{{ pool.eligible }} of {{ pool.rows.length }} eligible</span></div>
        <div v-if="!pool.rows.length" class="empty">
          <strong>No validators in the pool</strong>
          <p>Governance must configure a validator roster. Deposits can start once a validator qualifies.</p>
          <RouterLink :to="'/' + chain + '/staking'">View network validators →</RouterLink>
        </div>
        <div v-for="row in pool.rows" :key="row.address" class="validator">
          <div>
            <RouterLink :to="'/' + chain + '/staking/' + row.address">{{ validators.get(row.address) || row.address }}</RouterLink>
            <p>{{ row.eligible ? 'Eligible' : row.reason || 'Ineligible' }}</p>
          </div>
          <div class="plot">
            <span>Staked</span><div><i :style="{width: width(row.delegated)}"></i></div><span>{{ display(row.delegated) }} LUNA</span>
            <span>Target</span><div><i :style="{width: width(row.target)}"></i></div><span>{{ display(row.target) }} LUNA</span>
          </div>
        </div>
        <div class="panel-f">
          <a :href="endpoint + '/phoenix/liquidstaking/v1/pool'" target="_blank" rel="noopener noreferrer">Pool data ↗</a>
          <span>Remaining epoch mint allowance · {{ display(pool.remaining) }} xLUNA</span>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.liquid { display: grid; gap: 16px; grid-template-columns: minmax(0,1fr); font-size: var(--fs-14); container-type: inline-size }
.state,.flow,dl,.validator,.prepare,.empty { padding: 20px 24px }
.state,.flow,dl,.validator { border-bottom: 1px solid hsl(var(--line)) }
.state { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap }
.state h2 { font-size:var(--fs-20); font-weight:600 }
.context { text-align:right }
p,dt,.through { color:hsl(var(--text-2)); font-size:var(--fs-13); margin-top:4px }
.warning,.deposit-path.blocked { color:hsl(var(--warn-text)) }
.good,.receipt,.deposit-path,.liquid a:not(.btn) { color:hsl(var(--live-text)) }
.flow { display:grid; grid-template-columns:minmax(0,1fr) minmax(145px,.64fr) minmax(0,1fr); gap:30px; padding-block:30px }
.quantity,.receipt { font:600 clamp(1.3rem,3cqw,2rem) var(--mono); display:flex; gap:10px; align-items:center; min-height:62px; margin-block:6px; overflow-wrap:anywhere; flex-wrap:wrap }
.quantity { border-bottom:1px solid hsl(var(--text-3)) }
.quantity:focus-within { border-color:hsl(var(--live-text)) }
.quantity input { background:transparent; font:inherit; flex:1; min-width:0; width:100% }
b { font:500 var(--fs-16) var(--mono) }
.through { display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; gap:12px }
.deposit-path { width:100%; display:flex; align-items:center; gap:6px }
.deposit-path::before,.deposit-path::after { content:''; flex:1; border-top:2px solid }
.deposit-path.blocked::after { border-top-style:dashed; opacity:.55 }
.deposit-path i { width:10px; height:10px; border-right:2px solid; border-top:2px solid; transform:rotate(45deg) }
.deposit-path.blocked i { transform:none; height:14px; width:7px; border:0; border-inline:2px solid }
dl { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:18px }
dd { margin-top:6px; font:500 var(--fs-16) var(--mono); overflow-wrap:anywhere }
.prepare code {display:block; margin-block:10px; overflow-wrap:anywhere; color:hsl(var(--live-text))}
.empty a { display:inline-block; margin-top:12px }
.validator { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,2fr); align-items:center; gap:12px; overflow-wrap:anywhere }
.plot { display:grid; grid-template-columns:auto 1fr auto; gap:6px 12px; align-items:center; font:var(--fs-12) var(--mono) }
.plot div { background:hsl(var(--line)); height:7px }
.plot i { display:block; height:100%; background:hsl(var(--live-text)) }
.plot div:nth-of-type(2) i { background:hsl(var(--lane-ink-v2)) }
.panel-h,.panel-f { flex-wrap:wrap; gap:8px }
@container (max-width:740px) {
  .state,.flow,dl,.validator,.prepare,.empty { padding:16px }
  .context { text-align:left }
  .flow,.validator { grid-template-columns:minmax(0,1fr); gap:16px }
  .through { flex-direction:row; justify-content:space-between; font-size:var(--fs-12) }
  .deposit-path { flex:1 }
  .quantity,.receipt { min-height:40px }
  dl { grid-template-columns:repeat(2,minmax(0,1fr)) }
  dd {font-size:var(--fs-14)}
}
</style>
