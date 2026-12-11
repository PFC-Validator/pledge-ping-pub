<script setup lang="ts">
import { computed, watch } from 'vue';
import TokenFace from '@/components/TokenFace.vue';
import { useTokens } from '@/stores';
import { useWorth, type Worth } from '@/composables/useWorth';
import { dollars, figure, shortName } from '@/libs/tokens';
import type { Coin } from '@/types';

// Coins as lines: what each is, how much of it, and what it comes to in dollars where the market lists it. The
// chain says how each counts as the lines are met, so a line's amount and figure arrive as that does.
const props = defineProps<{
  coins: Coin[];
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

const lines = computed(() =>
  [...props.coins]
    .filter((coin) => Number(coin.amount) > 0)
    .map((coin) => {
      const token = catalog.tokens[catalog.key(coin.denom)];
      const amount = token ? Number(coin.amount) / 10 ** token.decimals : NaN;
      const unit = token ? worth.unit(coin.denom) : undefined;
      return { coin, token, amount, usd: unit === undefined ? undefined : amount * unit };
    })
    // The dearest first; what has no price follows, the most of it first.
    .sort(
      (a, b) =>
        (b.usd ?? -1) - (a.usd ?? -1) ||
        Number(b.coin.amount) / 10 ** (b.token?.decimals || 0) - Number(a.coin.amount) / 10 ** (a.token?.decimals || 0),
    ),
);
</script>

<template>
  <ul class="list">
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
      <span class="li-side num">
        <span v-if="line.usd !== undefined">≈ {{ dollars(line.usd) }}</span>
      </span>
    </li>
  </ul>
  <!-- What the lines come to together. The coins among them the market lists nothing under are counted, so that
       the figure is not read as covering them. -->
  <div v-if="total && lines.length > 1" class="panel-f">
    <span class="dim">Together</span>
    <span class="num">
      <template v-if="total.usd">≈ {{ dollars(total.usd) }}<template v-if="total.unpriced"> · </template></template>
      <span v-if="total.unpriced" class="dim">{{ total.unpriced }} not priced</span>
    </span>
  </div>
</template>
