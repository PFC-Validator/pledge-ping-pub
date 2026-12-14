import type { Coin } from '@/types';

export const POOL_LIMIT = 128;
export const POOL_ASSET_LIMIT = 8;

export function supportedPoolAssets(assets: unknown): boolean {
  return Array.isArray(assets) && assets.length >= 2 && assets.length <= POOL_ASSET_LIMIT;
}

// Keep the pending work bounded too, even when individual network requests are queued separately.
export async function inBatches<T>(items: T[], size: number, visit: (item: T) => Promise<void>, current: () => boolean) {
  for (let start = 0; start < items.length && current(); start += size) {
    await Promise.all(items.slice(start, start + size).map(visit));
  }
}

type BalancePage = { balances?: Coin[]; pagination?: { next_key?: string | null } };

// A failed or truncated read must never produce a complete portfolio total.
export async function allBalances(page: (key: string) => Promise<BalancePage>): Promise<Coin[]> {
  const coins = new Map<string, Coin>();
  const seen = new Set<string>();
  let key = '';
  for (let count = 0; count < 100; count++) {
    const result = await page(key);
    if (!Array.isArray(result.balances)) throw new Error('Missing balance data');
    for (const coin of result.balances) {
      coins.set(coin.denom, coin);
      if (coins.size > 10000) throw new Error('Balance limit reached');
    }
    key = result.pagination?.next_key ?? '';
    if (!key) return [...coins.values()];
    if (typeof key !== 'string' || seen.has(key)) throw new Error('Invalid balance cursor');
    seen.add(key);
  }
  throw new Error('Balance page limit reached');
}
