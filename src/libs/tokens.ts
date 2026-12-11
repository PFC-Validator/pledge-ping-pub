import numeral from 'numeral';
import { amount, pct } from '@/libs/format';

// What a denomination is, and what sits behind a pool token. A token is known by its "ref": a bank denomination,
// or, for a token that lives in a contract, the contract's address.
export type TokenKind = 'native' | 'ibc' | 'issued' | 'contract' | 'pool';
export interface Token {
  ref: string;
  kind: TokenKind;
  symbol: string;
  name?: string;
  decimals: number;
  // Whether the decimals were read, from the lane or from the lists below, or only assumed to be none.
  exact: boolean;
  logo?: string;
  // An IBC token's path, as the lane recorded it: "transfer/channel-0/uatom", and the channel it came through.
  path?: string;
  channel?: string;
  // An IBC token whose name comes from the list of those the ecosystem sends, and not from its path alone.
  listed?: boolean;
  // The coin the market lists it under, where one does.
  coin?: string;
}
export interface PoolAsset {
  token: Token;
  decimals: number;
  // What the pool itself holds, in base units; left out when the lane did not say.
  reserve?: bigint;
}
export interface Pool {
  // The pair contract, which holds the pool's assets.
  address: string;
  lp: string;
  protocol: string;
  kind: string;
  assets: PoolAsset[];
  lpDecimals: number;
  // Every pool token there is, in base units.
  supply?: bigint;
}

/* ---------- reading a denomination ---------- */

// The pair contract behind a pool token, by its denomination "factory/<contract>/uLP"; empty for any other token.
export function pairOf(denom: string): string {
  const match = /^factory\/([^/]+)\/u?lp$/i.exec(denom);
  return match ? match[1] : '';
}

// Tokens the Terra ecosystem sends over IBC, by the name each is sent under: how it is counted, where a public
// logo exists, and the coin the market lists it under where one does. A token missing here is named from its path
// and counted as the lane says.
export interface Arrived {
  symbol: string;
  decimals: number;
  logo?: string;
  coin?: string;
}
export const ARRIVED: Record<string, Arrived> = {
  uatom: { symbol: 'ATOM', decimals: 6, logo: 'https://raw.githubusercontent.com/cosmos/chain-registry/master/cosmoshub/images/atom.svg', coin: 'cosmos' },
  uosmo: { symbol: 'OSMO', decimals: 6, logo: 'https://raw.githubusercontent.com/cosmos/chain-registry/master/osmosis/images/osmo.svg', coin: 'osmosis' },
  utia: { symbol: 'TIA', decimals: 6, logo: 'https://raw.githubusercontent.com/cosmos/chain-registry/master/celestia/images/celestia.svg', coin: 'celestia' },
  inj: { symbol: 'INJ', decimals: 18, logo: 'https://raw.githubusercontent.com/cosmos/chain-registry/master/injective/images/inj.svg', coin: 'injective-protocol' },
  stuatom: { symbol: 'stATOM', decimals: 6, logo: 'https://raw.githubusercontent.com/cosmos/chain-registry/master/stride/images/statom.svg', coin: 'stride-staked-atom' },
  udatom: { symbol: 'dATOM', decimals: 6 },
  uusdc: { symbol: 'USDC', decimals: 6, coin: 'usd-coin' },
  uusdt: { symbol: 'USDt', decimals: 6, coin: 'tether' },
  usdt: { symbol: 'USDt', decimals: 6, coin: 'tether' },
  ueure: { symbol: 'EURe', decimals: 6 },
  'wbnb-wei': { symbol: 'WBNB', decimals: 18, logo: 'https://raw.githubusercontent.com/terra-money/assets/master/icon/svg/wBNB.png', coin: 'wbnb' },
  'weth-wei': { symbol: 'WETH', decimals: 18, coin: 'weth' },
  swth: { symbol: 'SWTH', decimals: 8, coin: 'switcheo' },
  uwhale: { symbol: 'WHALE', decimals: 6, logo: 'https://raw.githubusercontent.com/cosmos/chain-registry/master/migaloo/images/white-whale.svg' },
  astro: { symbol: 'ASTRO', decimals: 6 },
  xASTRO: { symbol: 'xASTRO', decimals: 6 },
  wstETH: { symbol: 'wstETH', decimals: 18 },
  fuel: { symbol: 'FUEL', decimals: 6 },
  // Wrapped Bitcoin as it left Osmosis's wasm bridge.
  '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599': { symbol: 'WBTC', decimals: 8, coin: 'wrapped-bitcoin' },
  // USDC as Circle issues it on Injective, where its EVM is; named as the public registry names it, to tell it from
  // the USDC that arrives by other channels.
  'erc20:0xa00c59ff5a080d2b954d0c75e46e22a0c371235a': {
    symbol: 'USDC.inj',
    decimals: 6,
    logo: 'https://raw.githubusercontent.com/cosmos/chain-registry/master/_non-cosmos/ethereum/images/usdc.svg',
    coin: 'usd-coin',
  },
};

// What the issuer called a token it made through the token factory: the whole of what follows its address in the
// denomination, which may itself hold a slash ("factory/<contract>/astroport/share"). Empty for any other token.
export function issuedName(denom: string): string {
  return denom.startsWith('factory/') ? denom.slice(denom.indexOf('/', 8) + 1) : '';
}

// Tokens that contracts of the Terra ecosystem issue through the token factory, by their sub-name. A lane keeps
// no count for these, so the count they have where they were issued is used.
export const ISSUED: Record<string, { symbol: string; name: string; decimals: number; coin?: string }> = {
  ampCAPA: { symbol: 'ampCAPA', name: 'Amplified CAPA', decimals: 6 },
  ampROAR: { symbol: 'ampROAR', name: 'Amplified ROAR', decimals: 6 },
  ampLUNA: { symbol: 'ampLUNA', name: 'Amplified LUNA', decimals: 6 },
};

// A public logo, by the symbol a chain's own asset carries.
export const LOGOS: Record<string, string> = {
  LUNA: 'https://raw.githubusercontent.com/terra-money/assets/master/icon/svg/Luna.svg',
};

// How a chain's own file counts its token: the largest of the units it names. A file that names none is taken to
// count its token in millionths, as most chains do.
export function exponentOf(asset?: { denom_units?: { exponent?: number | string }[] }): number {
  const places = (asset?.denom_units || []).map((x) => Number(x.exponent || 0)).filter(Number.isFinite);
  return places.length ? Math.max(...places) : 6;
}

// The name of a token from the path it arrived by, when no list knows it: the last step of the path, read as a
// word. A contract in that place names nothing, so the fallback stands.
export function nameFromPath(path: string, fallback: string): string {
  const last = path.split('/').pop() || '';
  if (/^(0x)?[0-9a-f]{40,}$/i.test(last)) return fallback;
  const word = last.replace(/-wei$/, '').replace(/^u(?=[a-z]{3,}$)/, '');
  return /^[a-z0-9]{2,10}$/i.test(word) ? word.toUpperCase() : fallback;
}

// A token's name as a page shows it when nothing more is known: the start of what it is.
export const shortName = (denom: string) =>
  denom.startsWith('ibc/') ? `IBC ${denom.slice(4, 8)}…${denom.slice(-3)}` : `${denom.slice(0, 10)}…${denom.slice(-4)}`;

/* ---------- reading a pool ---------- */

const PROTOCOLS: [RegExp, string][] = [
  [/white[-_ ]?whale/i, 'White Whale'],
  [/astroport/i, 'Astroport'],
  [/terraswap/i, 'Terraswap'],
  [/skeleton/i, 'SkeletonSwap'],
  [/votion/i, 'Votion'],
];

// The exchange a pair contract belongs to, by what the contract calls itself, or by the name it was given.
export function protocolOf(contract = '', label = ''): string {
  const known = PROTOCOLS.find(([pattern]) => pattern.test(contract) || pattern.test(label));
  if (known) return known[1];
  const name = (label || contract.replace(/^crates\.io:/, '')).replace(/[-_](pair|pool)$/i, '').replace(/[-_]/g, ' ').trim();
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : 'Pool';
}

// How a pool trades, as a few words.
export function pairKind(type?: string): string {
  if (!type) return 'Pool';
  if (/constant_product|xyk/i.test(type)) return 'Constant product';
  if (/stable/i.test(type)) return 'Stable';
  return type.replace(/_/g, ' ');
}

// A token's price, and what stands behind it.
export interface Priced {
  // What one of the token is worth, in the staking token.
  price: number;
  // The least that the pools on the token's path hold of a token already priced, in the staking token: all that
  // the path could pay out for the token. The staking token itself stands behind everything.
  depth: number;
}

// What one of each token is worth in the staking token, through the lane's pools. A pool says how much of one
// side trades for the other, so every token that a path of pools leads to is priced. Where several pools price a
// token, the one with the most behind it says it: a pool with next to nothing in it would otherwise set the price
// of everything, and so sets none, holding less than one staking token's worth. The tokens no path leads to are
// not priced.
export function pricesIn(bond: string, pools: Pool[]): Record<string, Priced> {
  const prices: Record<string, Priced> = { [bond]: { price: 1, depth: Infinity } };
  const worth = (asset: PoolAsset) => Number(asset.reserve) / 10 ** asset.decimals;
  const held = (asset: PoolAsset) => !!asset.reserve && asset.reserve > 0n && Number.isFinite(asset.decimals);
  // The side of a pool that is priced already and the best backed: what it holds of it comes to so much in the
  // staking token, and the path behind that holds no more than its own least pool does.
  const pricedSide = (pool: Pool) => {
    let side: { asset: PoolAsset; depth: number } | undefined;
    for (const asset of pool.assets) {
      const priced = prices[asset.token.ref];
      if (!priced || !held(asset)) continue;
      const depth = Math.min(priced.depth, priced.price * worth(asset));
      if (!side || depth > side.depth) side = { asset, depth };
    }
    return side && side.depth >= 1 ? side : undefined;
  };
  for (let pass = 0; pass <= pools.length; pass++) {
    // What each unpriced token would be worth after one more pool, and through which pool.
    const next = new Map<string, Priced>();
    for (const pool of pools) {
      const side = pricedSide(pool);
      if (!side) continue;
      for (const asset of pool.assets) {
        if (prices[asset.token.ref] || !held(asset)) continue;
        const price = (prices[side.asset.token.ref].price * worth(side.asset)) / worth(asset);
        const seen = next.get(asset.token.ref);
        if (Number.isFinite(price) && (!seen || side.depth > seen.depth)) {
          next.set(asset.token.ref, { price, depth: side.depth });
        }
      }
    }
    if (!next.size) break;
    for (const [ref, priced] of next) prices[ref] = priced;
  }
  return prices;
}

/* ---------- showing a number ---------- */

const grouping = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
const shorter = (value: number, digits: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: digits }).format(value);

// A quantity in tokens as a table shows it: up to six places below a million, a shorter figure above.
export function figure(value?: number): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  const size = Math.abs(value);
  if (size > 0 && size < 1e-6) return '<0.000001';
  if (size >= 1e15) return `${shorter(value / 1e15, 2)}Q`;
  if (size >= 1e12) return `${shorter(value / 1e12, 2)}T`;
  if (size >= 1e9) return `${shorter(value / 1e9, 2)}B`;
  if (size >= 1e6) return `${shorter(value / 1e6, 2)}M`;
  return grouping.format(value);
}

// A value in the staking token: two places, or a shorter figure when it runs into the millions.
export function worth(value?: number): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  // A value too small to show two places of is said to be under the smallest figure, not rounded to nothing.
  if (value > 0 && value < 0.01) return '<0.01';
  return Math.abs(value) >= 1e9 ? figure(value) : amount(value, '0,0.[00]');
}

// A value in dollars: cents where they matter, and a shorter figure from a million.
export function dollars(value?: number): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  if (value > 0 && value < 0.01) return '<$0.01';
  return Math.abs(value) >= 1e6 ? `$${figure(value)}` : numeral(value).format('$0,0.00');
}

// The price of one of a token in dollars, to the places a small price needs: $0.0270, and not $0.03.
export function price(value?: number): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  if (value === 0) return '$0';
  const places = Math.max(2, -Math.floor(Math.log10(Math.abs(value))) + 2);
  return numeral(value).format(`$0,0.${'0'.repeat(places)}`);
}

// How much of a pool a holding of its token is.
export function shareText(amount: bigint, supply?: bigint): string {
  return supply && supply > 0n ? `${pct((Number(amount) / Number(supply)) * 100)} of pool` : '';
}

// One colour for a token, wherever it is shown, from its symbol. The strength and lightness follow the theme.
export function tintOf(symbol: string): string {
  let hash = 0;
  for (let i = 0; i < symbol.length; i++) hash = (hash * 31 + symbol.charCodeAt(i)) >>> 0;
  const hue = Math.round((hash % 360) / 15) * 15;
  return `${hue} var(--face-s) var(--face-l)`;
}

// What a table says beside a token's name: where it came from, and when its count is only assumed.
export function tagsOf(token: Token): string[] {
  const tags = [];
  // Two tokens can arrive under one name, through different channels; the channel tells them apart.
  if (token.kind === 'ibc') tags.push(token.channel ? `IBC ch-${token.channel}` : 'IBC');
  else if (token.kind === 'issued') tags.push('Issued');
  else if (token.kind === 'contract') tags.push('CW20');
  if (!token.exact) tags.push('Base units');
  return tags;
}

// The letters a token's badge carries: the telling part of its symbol, which in "ampROAR" or "arbLUNA" is the
// word inside it rather than the prefix. A symbol that starts with a capital letter, as "USDC" does, is its own
// word, and keeps every letter of it.
export function initialsOf(symbol: string): string {
  const inner = /^[a-z]+([A-Z0-9].*)$/.exec(symbol);
  const letters = (inner ? inner[1] : symbol).replace(/[^A-Za-z0-9]/g, '');
  return (letters.length <= 4 ? letters : letters.slice(0, 3)).toUpperCase();
}
