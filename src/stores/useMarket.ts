import { defineStore } from 'pinia';
import { get } from '@/libs/http';
import { weeklyPrices } from '@/libs/misc';
import { coingeckoUrl, useDashboard } from '@/stores';
import { edition } from '@/libs/edition';

// What the market says of one coin, in dollars.
export interface MarketCoin {
  id: string;
  price: number;
  // The change over the last day, in percent.
  change: number;
  marketCap: number;
  // What was traded over the last day, in dollars.
  volume: number;
  // How many coins are in circulation, and how many there are in all.
  circulating: number;
  total: number;
}

// How long one answer stands before the market is asked again. A figure on a page does not move faster.
const KEEP = 2 * 60 * 1000;
// How long the market is given to hear everything a page names, before one request goes for it all. A page names
// its coins one after another, as the chain describes them, and the market limits how often it is asked.
const QUIET = 250;
let timer: ReturnType<typeof setTimeout> | undefined;

export const useMarket = defineStore('market', {
  state: () => ({
    status: 'empty' as 'empty' | 'loading' | 'ready' | 'failed',
    // Only the coins the market lists. One it does not is left out, never read as worth nothing.
    coins: {} as Record<string, MarketCoin>,
    // Every coin the last answer was asked for.
    asked: [] as string[],
    // What is named since the last request went, or while one is on its way.
    waiting: [] as string[],
    at: 0,
    // What a coin went for over the last week, for the chart: its price at each hour.
    chart: {} as Record<string, number[]>,
    // The coins whose week was asked for, so that it is asked for once.
    weeks: [] as string[],
  }),
  getters: {
    // Nothing of a rehearsal network's token is traded, so nothing of it is said in dollars.
    priced(): boolean {
      return !edition.rehearsal;
    },
    // The market's coin of a coin id.
    of(): (coin?: string) => MarketCoin | undefined {
      return (coin) => (coin ? this.coins[coin] : undefined);
    },
    // The market's coin a denomination is listed under, from the chain's own description of it.
    coinOf(): (denom?: string) => MarketCoin | undefined {
      const listed = useDashboard().coingecko;
      return (denom) => (denom ? this.of(listed[denom]?.coinId) : undefined);
    },
    // Dollars a quantity of a coin comes to, or undefined when the market says nothing of it.
    usd(): (coin: string | undefined, quantity: number) => number | undefined {
      return (coin, quantity) => {
        const market = this.of(coin);
        return market ? quantity * market.price : undefined;
      };
    },
  },
  actions: {
    // Names coins for the market. One document answers for every coin asked for so far, so a page names what it
    // shows, and what is named within a moment goes for together.
    load(ids: string[]) {
      if (!this.priced) return;
      const wanted = ids.filter(Boolean);
      if (!wanted.length) return;
      this.waiting = [...new Set([...this.waiting, ...wanted])];
      clearTimeout(timer);
      timer = setTimeout(() => void this.ask(), QUIET);
    },
    // Asks again for every coin the last answer was asked for, for when the market did not answer.
    retry() {
      this.at = 0;
      void this.ask(this.asked);
    },
    // Asks the market for these coins, and for what was named while a request was on its way. Nothing is asked
    // for twice within the life of an answer. What the last answer lacked is not asked for again while that
    // answer stands: the market may simply list nothing under that id.
    async ask(again: string[] = []) {
      const wanted = [...new Set([...this.waiting, ...again])];
      this.waiting = [];
      if (!wanted.length) return;
      // An answer is on its way: these wait for it, and are not forgotten meanwhile.
      if (this.status === 'loading') {
        this.waiting = wanted;
        return;
      }
      const fresh = Date.now() - this.at < KEEP;
      const lacking = wanted.some((id) => !this.coins[id] && !this.asked.includes(id));
      if (fresh && !lacking) return;
      const asked = [...new Set([...this.asked, ...wanted])];
      this.status = 'loading';
      try {
        const rows = (await get(
          `${coingeckoUrl}/api/v3/coins/markets?vs_currency=usd&ids=${asked.join(',')}`,
        )) as Record<string, unknown>[];
        const coins = {} as Record<string, MarketCoin>;
        for (const row of rows || []) {
          const price = row.current_price;
          if (typeof row.id !== 'string' || typeof price !== 'number') continue;
          const number = (value: unknown) => (typeof value === 'number' ? value : 0);
          coins[row.id] = {
            id: row.id,
            price,
            change: number(row.price_change_percentage_24h),
            marketCap: number(row.market_cap),
            volume: number(row.total_volume),
            circulating: number(row.circulating_supply),
            total: number(row.total_supply),
          };
        }
        this.coins = coins;
        this.asked = asked;
        this.at = Date.now();
        this.status = 'ready';
      } catch (error) {
        // What the market said before stands, and a page says its figures are not live.
        this.status = 'failed';
      }
      // What was named while this answer was on its way.
      if (this.waiting.length) void this.ask();
    },
    // Asks the market for a coin's price over the last week, for the chart. It is asked for once a visit: a
    // chart that was not returned is left out, and a page draws nothing in its place.
    async history(id: string) {
      if (!this.priced || !id || this.chart[id] || this.weeks.includes(id)) return;
      this.weeks.push(id);
      try {
        const answer = (await get(`${coingeckoUrl}/api/v3/coins/${id}/market_chart?vs_currency=usd&days=7`)) as {
          prices?: [number, number][];
        };
        this.chart[id] = weeklyPrices(answer.prices);
      } catch (error) {
        this.weeks = this.weeks.filter((x) => x !== id);
      }
    },
  },
});
