import { watch } from 'vue';
import { useMarket, useTokens } from '@/stores';
import type { Coin } from '@/types';

// What coins come to, in dollars.
export interface Worth {
  usd: number;
  // The coins among them the market lists nothing under, which the figure does not cover.
  unpriced: number;
}

// What coins come to in dollars. A coin is priced where the market lists it: under the coin the chain's file
// names for its own denomination, or under the one the token is known by from where it arrived. A coin the
// market does not list is counted beside the figure, so that the figure is not read as covering it.
export function useWorth() {
  const market = useMarket();
  const tokens = useTokens();

  // What one of a denomination goes for, in its largest unit. Undefined until the chain has said how it counts,
  // and where the market lists nothing under it.
  const unitOf = (denom: string): number | undefined => {
    const token = tokens.tokens[tokens.key(denom)];
    if (!token) return undefined;
    return market.usd(market.coinOf(denom)?.id, 1) ?? market.usd(token.coin, 1);
  };

  // What coins come to. Undefined where nothing is priced at all.
  const of = (coins: Coin[] | undefined): Worth | undefined => {
    if (!market.priced || !coins?.length) return undefined;
    const worth: Worth = { usd: 0, unpriced: 0 };
    for (const coin of coins) {
      const token = tokens.tokens[tokens.key(coin.denom)];
      const unit = unitOf(coin.denom);
      if (!token || unit === undefined) {
        worth.unpriced++;
        continue;
      }
      worth.usd += (Number(coin.amount) / 10 ** token.decimals) * unit;
    }
    return worth;
  };

  // Asks for what these coins need to be priced: how each counts, and what the market says of each. A figure
  // arrives as the answers do.
  const track = (coins: () => Coin[] | undefined) => {
    if (!market.priced) return;
    // The coins the market is asked for, as they come to be known.
    const listed = () => {
      const ids = new Set<string>();
      for (const coin of coins() || []) {
        const id = market.coinOf(coin.denom)?.id || tokens.tokens[tokens.key(coin.denom)]?.coin;
        if (id) ids.add(id);
      }
      return [...ids];
    };
    watch(listed, (ids) => void market.load(ids), { immediate: true });
    watch(
      () => (coins() || []).map((coin) => coin.denom),
      (denoms) => denoms.forEach((denom) => void tokens.describe(denom).catch(() => undefined)),
      { immediate: true },
    );
  };

  return { unit: unitOf, of, track };
}
