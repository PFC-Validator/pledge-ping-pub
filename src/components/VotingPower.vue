<script setup lang="ts">
import { computed, shallowRef, watch, ref } from 'vue';
import { useBlockchain, useStakingStore } from '@/stores';
import { int, percent } from '@/libs/format';
import { readPower } from '@/libs/votingPower';
import ValidatorWho from '@/components/ValidatorWho.vue';
const chain = useBlockchain(),
  staking = useStakingStore();
const names = computed(() => new Map(staking.validators.map((v) => [v.consensus_pubkey?.key, v])));
const set = shallowRef<Awaited<ReturnType<typeof readPower>>>();
const failed = ref(false);
const retry = ref(0);
watch(
  [() => chain.endpoint?.address, () => chain.chainName, retry],
  async ([endpoint], _, cleanup) => {
    set.value = undefined;
    failed.value = !endpoint;
    if (!endpoint) return;
    const c = new AbortController();
    cleanup(() => c.abort());
    try {
      const result = await readPower(endpoint, c.signal);
      if (!c.signal.aborted) set.value = result;
    } catch {
      if (!c.signal.aborted) failed.value = true;
    }
  },
  { immediate: true }
);
</script>
<template>
  <div v-if="set" class="power-report">
    <dl class="readout">
      <div>
        <dt>Validators</dt>
        <dd>{{ set.rows.length }}</dd>
      </div>
      <div>
        <dt>One third or more</dt>
        <dd>Top {{ set.third }} · {{ percent(set.rows[set.third - 1].cumulative) }}</dd>
      </div>
      <div>
        <dt>Over two thirds</dt>
        <dd>Top {{ set.quorum }} · {{ percent(set.rows[set.quorum - 1].cumulative) }}</dd>
      </div>
      <div>
        <dt>Effective validators</dt>
        <dd>{{ set.effective.toFixed(2) }}</dd>
      </div>
      <div>
        <dt>Gini coefficient</dt>
        <dd>{{ set.gini.toFixed(3) }}</dd>
      </div>
    </dl>
    <section class="panel">
      <div class="panel-h">
        <h2>Cumulative voting power</h2>
        <span class="meta">Consensus set · #{{ int(set.height) }}</span>
      </div>
      <p class="panel-b">
        If the largest {{ set.third }} validators stop signing together, the remaining power cannot commit a block.
        A commit requires more than two thirds. These counts assume separate validators and say nothing about
        common ownership.
      </p>
      <div class="tscroll">
        <table class="tbl">
          <thead>
            <tr>
              <th>Rank</th>
              <th>Validator</th>
              <th>Power</th>
              <th>Share</th>
              <th>Cumulative</th>
              <th>Threshold reached</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in set.rows" :key="r.key">
              <td>{{ i + 1 }}</td>
              <td>
                <ValidatorWho v-if="names.has(r.key)" :validator="names.get(r.key)" sub="" />
                <span v-else class="mono" :title="r.key">{{ r.key.slice(0, 10) }}…{{ r.key.slice(-6) }}</span>
              </td>
              <td>{{ int(r.power) }}</td>
              <td>{{ percent(r.share) }}</td>
              <td>
                <span class="bar"><i :style="{ width: 100 * r.cumulative + '%' }"></i></span
                >{{ percent(r.cumulative) }}
              </td>
              <td>
                <span v-if="i + 1 === set.third" class="t-warn">⅓ · halt</span>
                <span v-if="i + 1 === set.quorum">⅔ exceeded · commit</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="panel-b muted">
        Effective count is one divided by the sum of squared power shares. A Gini of zero means equal power. Higher
        values indicate greater concentration.
      </p>
    </section>
  </div>
  <p v-else role="status">
    {{ failed ? 'The API did not return a complete consensus set.' : 'Reading voting power…' }}
    <button v-if="failed" class="btn" @click="retry++">Retry</button>
  </p>
</template>
<style scoped>
.power-report .panel { margin-top: 1rem; }
.power-report .bar { margin-right: .5rem; }
.power-report .bar i { background: hsl(var(--accent-line)); }
@media (max-width: 640px) {
  .readout > div:last-child { grid-column: 1 / -1; }
}
</style>
