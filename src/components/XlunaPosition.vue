<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useBlockchain } from '@/stores';
import { display } from '@/libs/liquidStaking';
import { loadPosition, type Exit, type Position, type Stage } from '@/libs/liquidPosition';
import { ago, dayTime } from '@/libs/format';

// What an address has in the native staking pool: the xLUNA it holds, and where each exit it asked for stands,
// how much LUNA it brings and when.
const props = defineProps<{
  chain: string;
  endpoint: string;
  address: string;
  // Asked for again when this changes.
  reload?: number;
  // Shows nothing unless the address has xLUNA or an exit, for a page that is about more than this.
  quiet?: boolean;
}>();
const blockchain = useBlockchain();
const position = shallowRef<Position>();
const failed = ref(false);
const again = ref(0);

watch(() => [props.endpoint, props.address, props.reload, again.value] as const, async ([endpoint, address], _, cleanup) => {
  position.value = undefined;
  failed.value = false;
  if (!endpoint || !address) return;
  const controller = new AbortController();
  cleanup(() => controller.abort());
  try {
    const found = await loadPosition(endpoint, address, controller.signal);
    if (!controller.signal.aborted) position.value = found;
  } catch {
    if (!controller.signal.aborted) failed.value = true;
  }
}, { immediate: true });

const active = computed(() => position.value?.exits.filter((exit) => exit.stage !== 'paid') || []);
const paid = computed(() => position.value?.exits.filter((exit) => exit.stage === 'paid') || []);
const queued = computed(() => active.value.find((exit) => exit.stage === 'queued'));
const empty = computed(() => !!position.value && !position.value.held && !position.value.exits.length);
const shown = computed(() => (props.quiet ? failed.value || (!!position.value && !empty.value) : true));

const STAGES: Stage[] = ['queued', 'unbonding', 'ready'];
const NAMES: Record<Stage, string> = { queued: 'Queued', unbonding: 'Unbonding', ready: 'Ready to claim', paid: 'Paid' };
const step = (exit: Exit) => STAGES.indexOf(exit.stage);
const late = (exit: Exit) => exit.stage === 'unbonding' && !!exit.due && exit.due <= Date.now();
function says(exit: Exit): string {
  if (exit.stage === 'queued') {
    return position.value?.paused
      ? 'The pool is paused, so this exit waits until the pause is lifted.'
      : `Starts unbonding about ${dayTime(exit.closes)}. It keeps earning, and can be cancelled, until then.`;
  }
  if (exit.stage === 'ready') return 'The LUNA is waiting. A claim never expires.';
  if (late(exit)) return 'Unbonding is over. The chain is collecting the LUNA, and the claim opens after that.';
  if (exit.dividing) return 'The chain is still working out each share of this batch. The claim opens after that.';
  return 'This exit can no longer be cancelled. A slashed validator would reduce it.';
}
const node = computed(() => blockchain.current?.endpoints?.rpc?.[0]?.address || '');
</script>

<template>
  <section v-if="shown" class="panel xluna" aria-label="xLUNA position">
    <div class="panel-h">
      <h2>{{ quiet ? 'xLUNA' : 'Your xLUNA' }}</h2>
      <span v-if="quiet" class="meta"><RouterLink :to="`/${chain}/liquid-staking`">Liquid staking →</RouterLink></span>
    </div>
    <slot />
    <p v-if="failed" class="line warn" role="alert">
      This address’s xLUNA could not be read. <button type="button" class="linklike" @click="again++">Try again</button>
    </p>
    <p v-else-if="address && !position" class="line" role="status">Reading xLUNA and exits…</p>
    <p v-else-if="empty" class="line" role="status">This address holds no xLUNA and has no exits.</p>
    <template v-else-if="position">
      <dl>
        <div>
          <dt>Holding</dt>
          <dd>{{ display(position.held) }} <small>xLUNA</small></dd>
          <dd class="sub">≈ {{ display(position.worth) }} LUNA now</dd>
        </div>
        <div>
          <dt>On its way back</dt>
          <dd>{{ position.coming ? '≈ ' : '' }}{{ display(position.coming) }} <small>LUNA</small></dd>
          <dd class="sub">Queued or unbonding</dd>
        </div>
        <div :class="{ good: position.ready }">
          <dt>Ready to claim</dt>
          <dd>{{ display(position.ready) }} <small>LUNA</small></dd>
          <dd v-if="position.ready" class="sub"><a href="https://wallet.pledge.pfc.zone/" target="_blank" rel="noopener noreferrer">Claim in Pledge Wallet ↗</a></dd>
          <dd v-else class="sub">Nothing yet</dd>
        </div>
      </dl>
      <ul v-if="active.length" class="exits">
        <li v-for="exit in active" :key="exit.batch" :class="exit.stage">
          <div class="what">
            <span class="chip" :class="exit.stage === 'ready' ? 'chip--live' : 'chip--warn'">{{ NAMES[exit.stage] }}</span>
            <strong>{{ exit.exact ? '' : '≈ ' }}{{ display(exit.amount) }} LUNA</strong>
            <span class="dim">for {{ display(exit.shares) }} xLUNA · batch {{ exit.batch }}</span>
          </div>
          <div v-if="exit.due && !late(exit)" class="when">
            <strong>{{ exit.stage === 'queued' ? 'About ' : '' }}{{ dayTime(exit.due) }}</strong>
            <span class="dim">{{ ago(exit.due) }}</span>
          </div>
          <div class="track" role="img" :aria-label="`Step ${step(exit) + 1} of 3: ${NAMES[exit.stage]}`">
            <i v-for="(stage, at) in STAGES" :key="stage" :class="{ on: at <= step(exit) }"></i>
          </div>
          <p>{{ says(exit) }}</p>
        </li>
      </ul>
      <details v-if="queued" class="more">
        <summary>Cancel the queued exit</summary>
        <p>Before it starts unbonding, the address that asked for it can take back all or part of it with the chain’s CLI:</p>
        <code>terrad tx liquidstaking cancel-redeem {{ queued.shares }} --from "$FROM" --chain-id {{ blockchain.current?.chainId }} --node {{ node }}</code>
      </details>
      <details v-if="paid.length" class="more">
        <summary>{{ paid.length }} paid {{ paid.length === 1 ? 'exit' : 'exits' }}</summary>
        <p v-for="exit in paid" :key="exit.batch" class="num">
          {{ display(exit.amount) }} LUNA <span class="dim">for {{ display(exit.shares) }} xLUNA · batch {{ exit.batch }}</span>
        </p>
      </details>
    </template>
  </section>
</template>

<style scoped>
.xluna { font-size:var(--fs-14); container-type:inline-size }
.line,.more { padding:14px 20px }
.line,.exits p,.more p { color:hsl(var(--text-2)); font-size:var(--fs-13) }
.warn { color:hsl(var(--warn-text)) }
dl { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:18px; padding:18px 20px }
dt { color:hsl(var(--text-2)); font-size:var(--fs-13) }
dd { margin-top:4px; font:500 var(--fs-20) var(--mono); overflow-wrap:anywhere }
dd small { font-size:var(--fs-13); font-weight:400; color:hsl(var(--text-2)) }
dd.sub { font:400 var(--fs-12) var(--mono); color:hsl(var(--text-2)) }
.good dd:not(.sub),.sub a,.meta a { color:hsl(var(--live-text)) }
.exits li { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:8px 20px; padding:14px 20px; border-top:1px solid var(--hairline) }
.what { display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; min-width:0 }
.what strong,.when strong { font:600 var(--fs-14) var(--mono) }
.dim { font-size:var(--fs-12) }
.when { display:flex; flex-direction:column; text-align:right }
.track { grid-column:1/-1; display:grid; grid-template-columns:repeat(3,1fr); gap:4px }
.track i { height:4px; background:hsl(var(--line)) }
.track i.on { background:hsl(var(--warn)) }
.ready .track i.on { background:hsl(var(--live)) }
.exits p { grid-column:1/-1 }
.more { border-top:1px solid var(--hairline) }
.more summary { cursor:pointer; font-size:var(--fs-13) }
.more p { margin-top:8px }
.more code { display:block; margin-top:8px; overflow-wrap:anywhere; color:hsl(var(--live-text)); font-size:var(--fs-12) }
@container (max-width:620px) {
  dl { padding:14px 16px; gap:12px; grid-template-columns:minmax(0,1fr) }
  dl > div { display:grid; grid-template-columns:auto minmax(0,1fr); column-gap:12px; align-items:baseline }
  dl dd { text-align:right; font-size:var(--fs-16); margin-top:0 }
  dl dd.sub { grid-column:1/-1 }
  .exits li { padding:14px 16px; grid-template-columns:minmax(0,1fr) }
  .line,.more { padding:14px 16px }
  .when { flex-direction:row; gap:8px; align-items:baseline; text-align:left }
}
</style>
