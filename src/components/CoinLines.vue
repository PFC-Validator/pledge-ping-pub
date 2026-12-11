<script setup lang="ts">
import { computed, watch } from 'vue';
import TokenFace from '@/components/TokenFace.vue';
import { useTokens } from '@/stores';
import { useWorth, type Worth } from '@/composables/useWorth';
import { pct } from '@/libs/format';
import { dollars, figure, shortName } from '@/libs/tokens';
import type { Coin } from '@/types';

// Coins as lines: what each is, how much of it, and what it comes to in dollars where the market lists it. The
// chain says how each counts as the lines are met, so a line's amount and figure arrive as that does.
const props = defineProps<{
  coins: Coin[];
  compareValue?: boolean;
  // What the coins come to together, where the caller has it: set under the lines when there is more than one.
  total?: Worth;
  // Where each line leads. An asset page, named for each denomination.
  to?: (denom: string) => string;
}>();

const catalog = useTokens();
const worth = useWorth();
// The chain is asked what each coin is, whether or not anything is priced: an edition that shows no dollar
// figures still names what is held.
watch(
  () => [...new Set(props.coins.map((coin) => coin.denom))],
  (denoms) => denoms.forEach((denom) => void catalog.describe(denom).catch(() => undefined)),
  { immediate: true },
);
worth.track(() => props.coins);

const pricedTotal = computed(() => props.compareValue ? props.total?.usd || 0 : 0);
function shareLabel(value: number) {
  if (value > 0 && value < 0.005) return '<0.01%';
  if (value >= 99.995 && value < 100) return '>99.99%';
  return pct(value);
}

const lines = computed(() =>
  [...props.coins]
    .filter((coin) => Number(coin.amount) > 0)
    .map((coin) => {
      const token = catalog.tokens[catalog.key(coin.denom)];
      const amount = token ? Number(coin.amount) / 10 ** token.decimals : NaN;
      const unit = token ? worth.unit(coin.denom) : undefined;
      const usd = unit === undefined ? undefined : amount * unit;
      const share = pricedTotal.value > 0 && usd !== undefined ? usd / pricedTotal.value * 100 : null;
      return { coin, token, amount, usd, share };
    })
    // The dearest first; what has no price follows, the most of it first.
    .sort(
      (a, b) =>
        (b.usd ?? -1) - (a.usd ?? -1) ||
        Number(b.coin.amount) / 10 ** (b.token?.decimals || 0) - Number(a.coin.amount) / 10 ** (a.token?.decimals || 0),
    ),
);

const scale = computed(() => {
  const logs = lines.value.flatMap(({ usd }) => usd && usd > 0 ? [Math.log10(usd)] : []);
  const start = Math.floor(Math.min(0, ...logs));
  const step = Math.max(1, Math.ceil((Math.max(1, ...logs) - start) / 4));
  const ticks = Array.from({ length: 5 }, (_, i) => {
    const power = start + i * step;
    return power < 0 ? '$' + (10 ** power).toPrecision(1) : '$' + (10 ** power).toLocaleString('en-US', { notation: 'compact' });
  });
  return { ticks, position: (usd: number) => (Math.log10(usd) - start) / (4 * step) * 100 };
});
</script>

<template>
  <div v-if="pricedTotal > 0" class="value-axis num" aria-hidden="true">
    <div><span v-for="tick in scale.ticks" :key="tick">{{ tick }}</span></div>
  </div>
  <ul class="list" :class="{ 'coin-comparison': compareValue }">
    <li v-for="line in lines" :key="line.coin.denom" class="li">
      <span class="who">
        <TokenFace v-if="line.token" :token="line.token" />
        <span v-else class="mg dim">…</span>
        <span class="who-text">
          <RouterLink v-if="to" class="who-name num" :to="to(line.coin.denom)">
            {{ line.token ? figure(line.amount) : '…' }}
          </RouterLink>
          <span v-else class="who-name num">{{ line.token ? figure(line.amount) : '…' }}</span>
          <!-- What a token arrived as: the coin the market prices it by, where it came by a name rather than
               as the chain's own. -->
          <span class="who-sub">
            {{ line.token?.symbol || shortName(line.coin.denom) }}
            <template v-if="line.token?.kind === 'ibc' && line.token.channel">
              · <span :title="`Priced as what it arrived as, through channel ${line.token.channel}`">via channel {{ line.token.channel }}</span>
            </template>
          </span>
        </span>
      </span>
      <div v-if="pricedTotal > 0" class="coin-share">
        <template v-if="line.share !== null">
          <div class="value-line" aria-hidden="true">
            <i v-for="tick in scale.ticks" :key="tick"></i>
            <b v-if="line.usd && line.usd > 0" :style="{ left: scale.position(line.usd) + '%' }"></b>
          </div>
          <span class="num">
            {{ shareLabel(line.share) }}
          </span>
        </template>
        <span v-else class="dim">Unpriced</span>
      </div>
      <span class="li-side num">
        <span v-if="line.usd !== undefined">≈ {{ dollars(line.usd) }}</span>
      </span>
    </li>
  </ul>
  <!-- What the lines come to together. The coins among them the market lists nothing under are counted, so that
       the figure is not read as covering them. -->
  <div v-if="total && lines.length > 1 && !compareValue" class="panel-f">
    <span class="dim">Together</span>
    <span class="num">
      <template v-if="total.usd">≈ {{ dollars(total.usd) }}<template v-if="total.unpriced"> · </template></template>
      <span v-if="total.unpriced" class="dim">{{ total.unpriced }} not priced</span>
    </span>
  </div>
</template>

<style scoped>
.value-axis, .coin-comparison .li {
  display: grid;
  grid-template-columns: minmax(9rem, 1fr) minmax(0, 2fr) 6rem;
  column-gap: 20px;
  row-gap: 5px;
  padding-block: 12px;
}
.value-axis {
  padding: 16px 14px 10px;
  font-size: var(--fs-11);
  color: hsl(var(--text-2));
}
.value-axis > div {
  grid-column: 2;
  margin-right: calc(5.5 * var(--fs-12) + 12px);
}
.value-axis > div, .value-line {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-left: 18px;
  position: relative;
}
.value-axis span { width: 0; display: flex; justify-content: center; }
.value-line { height: 24px; }
.value-line::before {
  content: '';
  position: absolute;
  inset-inline: 0;
  border-top: 1px solid hsl(var(--line-strong));
}
.value-line i { height: 10px; border-left: 1px solid hsl(var(--line-strong)); }
.value-line b {
  position: absolute;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  transform: translateX(-50%);
  background: hsl(var(--live));
  outline: 2px solid hsl(var(--panel));
}
.coin-comparison .li-side {
  grid-column: 3;
  justify-self: end;
  white-space: nowrap;
}
.coin-comparison .who {
  min-width: 0;
}
.coin-comparison .who-sub {
  white-space: normal;
  overflow-wrap: anywhere;
}
.coin-share {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 5.5em;
  align-items: center;
  gap: 12px;
  font-size: var(--fs-12);
  text-align: right;
}
.coin-share > .dim:only-child {
  grid-column: 1 / -1;
  text-align: left;
}
@media (max-width: 620px) {
  .value-axis { display: block; }
  .value-axis > div, .value-line { margin-left: 12px; }
  .coin-comparison .li {
    grid-template-columns: minmax(0, 1fr) auto;
    column-gap: 12px;
  }
  .coin-comparison .li-side {
    grid-column: 2;
    grid-row: 1;
  }
  .coin-share {
    grid-column: 1 / -1;
    grid-row: 2;
  }
}
</style>
