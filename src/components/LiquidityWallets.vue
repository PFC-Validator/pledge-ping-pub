<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { cohorts, cohortKeys, type Cohort, type Liquidity } from '@/libs/liquidity';
import { usd, pct, signed, tone, day, number } from '@/libs/liquidityFormat';
import { short } from '@/libs/format';
const props = defineProps<{ data: Liquidity; holders: NonNullable<Liquidity['report']['holders']> }>();
const selected = ref<Cohort>();
const sort = ref('gain');
const limit = ref(10);
const search = ref('');
const sections = computed(() =>
  cohortKeys.map((key) => {
    const stats = props.holders.earning[key === 'same' ? 'about_the_same' : key];
    return { key, ...stats, change: stats.luna_wk_now - stats.luna_wk_then };
  })
);
const wallets = computed(() =>
  Object.entries(props.data.earning?.accounts ?? {})
    .filter(
      ([address, w]) =>
        (!selected.value || w.c === selected.value) && address.includes(search.value.toLowerCase().trim())
    )
    .map(([address, w]) => ({ address, ...w, change: w.luna_wk[1] - w.luna_wk[0] }))
    .sort((a, b) =>
      sort.value === 'now'
        ? b.luna_wk[1] - a.luna_wk[1]
        : sort.value === 'loss'
          ? a.change - b.change
          : b.change - a.change
    )
);
watch(wallets, () => (limit.value = 10));
</script>
<template>
  <section class="wallets">
    <div class="line">
      <h2>Who gained weekly LUNA?</h2>
      <span>{{ day(holders.earning.since) }} – {{ day(holders.read_at, true) }} · Wallet snapshots</span>
    </div>
    <p class="muted">
      Estimated weekly LUNA by pool share, before fees. Wallet groups reflect changes in USD value, including price
      moves.
    </p>
    <div class="ownership">
      <section>
        <div class="row muted">
          <span>Wallet group</span><span>Wallets</span><span>Then</span><span>Now</span><span>Δ / wk</span>
        </div>
        <button
          v-for="s in sections"
          :key="s.key"
          class="row"
          :disabled="!data.earning"
          :aria-pressed="selected === s.key"
          @click="selected = selected === s.key ? undefined : s.key"
        >
          <span>{{ cohorts[s.key] }}</span><span>{{ s.accounts }}</span>
          <span>{{ number(s.luna_wk_then) }}</span><span>{{ number(s.luna_wk_now) }}</span>
          <strong :class="tone(s.change)">{{ signed(s.change) }}</strong>
        </button>
      </section>
      <section>
        <h3>Concentration</h3>
        <div class="conc muted"><span>Wallets</span><span>Stake</span><span>Rewards</span></div>
        <div class="conc" v-for="(n, i) in [1, 5, 10]" :key="n">
          <span>Top {{ n }}</span>
          <span>{{ pct(holders.now.top_pct[i]) }}<i :style="{ width: holders.now.top_pct[i] + '%' }"></i></span>
          <span
            >{{ pct(holders.rewards_now.top_pct[i]) }}<i :style="{ width: holders.rewards_now.top_pct[i] + '%' }"></i
          ></span>
        </div>
        <p class="muted">
          {{ holders.then.accounts_n }} → {{ holders.now.accounts_n }} wallets with $50+ since {{ day(holders.since) }}.
        </p>
      </section>
    </div>
    <details class="muted">
      <summary>How wallet groups work</summary>
      Wallets enter the comparison at $50 in either snapshot. New means a wallet crossed that threshold. Left means less
      than 5% of the starting value remains. Reduced means 5% to under 75%. Held steady means 75% to 125%. Added means
      more than 125%. An address can represent a contract or multiple people.
    </details>
    <p v-if="!data.earning">Individual reward estimates are unavailable for these dates.</p>
    <template v-else>
      <div class="line wallet-filter">
        <h3>
          {{ selected ? cohorts[selected] : 'All wallets' }} · {{ wallets.length }}
          <button v-if="selected" class="btn btn-sm" @click="selected = undefined">Clear group</button>
        </h3>
        <div>
          <input type="search" v-model="search" placeholder="Find address" aria-label="Find address" />
          <select v-model="sort" aria-label="Order wallets">
            <option value="gain">Biggest gains</option>
            <option value="loss">Biggest losses</option>
            <option value="now">Most LUNA / wk</option>
          </select>
        </div>
      </div>
      <div class="wallet muted">
        <span>Account</span><span>Stake now</span><span>LUNA / wk then</span><span>Now</span><span>Δ / wk</span>
      </div>
      <p v-if="!wallets.length">No matching addresses in this group.</p>
      <div v-for="w in wallets.slice(0, limit)" :key="w.address" class="wallet">
        <span
          ><RouterLink :to="'/terra/account/' + w.address" :title="w.address">{{ short(w.address) }}</RouterLink>
          <small class="muted">{{ cohorts[w.c] }}</small></span
        >
        <span>{{ usd(w.usd[1]) }}</span><span>{{ number(w.luna_wk[0]) }}</span
        ><span>{{ number(w.luna_wk[1]) }}</span>
        <strong :class="tone(w.change)">{{ signed(w.change) }}</strong>
      </div>
      <button v-if="limit < wallets.length" class="btn btn-sm" @click="limit += 20">Show more wallets</button>
    </template>
  </section>
</template>
<style scoped>
.wallets {
  margin-top: 32px;
}
p,
details {
  margin: 6px 0 12px;
}
summary {
  cursor: pointer;
  color: hsl(var(--text));
}
.ownership {
  display: grid;
  grid-template-columns: 1.6fr 1fr;
  gap: 32px;
}
h3 {
  color: hsl(var(--text));
  font-weight: 600;
  font-size: var(--fs-14);
}
.row,
.conc,
.wallet {
  display: grid;
  align-items: center;
  gap: 10px;
  text-align: right;
  padding: 9px 6px;
  border-bottom: 1px solid var(--hairline);
}
.row {
  width: 100%;
  grid-template-columns: 1.3fr 0.8fr 1fr 1fr 1fr;
}
.row > :first-child,
.conc > :first-child,
.wallet > :first-child {
  text-align: left;
}
.row:not(:disabled):hover,
.row[aria-pressed='true'] {
  background: var(--sel);
}
button.row:disabled {
  cursor: default;
}
.row[aria-pressed='true'] > span:first-child {
  color: hsl(var(--live-text));
  text-decoration: underline;
}
.conc {
  grid-template-columns: 0.8fr 1fr 1fr;
}
.conc span {
  position: relative;
}
.conc i {
  display: block;
  height: 4px;
  position: absolute;
  bottom: -5px;
  right: 0;
  background: hsl(var(--info));
}
.conc span:last-child i {
  background: hsl(var(--live));
}
.ownership h3 {
  margin-top: 4px;
}
.ownership p {
  margin-top: 12px;
}
.wallet-filter {
  margin: 24px 0 10px;
}
.wallet-filter div {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.wallet-filter input,
.wallet-filter select {
  background: hsl(var(--well));
  border: 1px solid hsl(var(--line));
  border-radius: var(--r-sm);
  height: 32px;
  padding: 0 8px;
  color: hsl(var(--text));
  width: 146px;
}
.wallet {
  grid-template-columns: 2.1fr repeat(4, 1fr);
}
.wallet small {
  margin-left: 12px;
}
.wallet + .btn {
  margin-top: 12px;
}
@container (max-width:800px) {
  .ownership {
    grid-template-columns: 1fr;
    gap: 12px;
  }
  .wallet small {
    display: block;
    margin: 0;
  }
}
@container (max-width:560px) {
  .row,
  .wallet {
    padding: 10px 0;
    font-size: var(--fs-12);
    gap: 4px;
    overflow-wrap: anywhere;
  }
  .row {
    grid-template-columns: 1.1fr 0.77fr 1fr 1fr 1.1fr;
  }
  .wallet {
    grid-template-columns: 1.4fr 1fr 1fr 1fr;
  }
  .wallet > :nth-child(2) {
    display: none;
  }
  .wallet-filter div {
    width: 100%;
    flex-wrap: nowrap;
  }
  .wallet-filter div > * {
    width: 50%;
    min-width: 0;
  }
}
</style>
