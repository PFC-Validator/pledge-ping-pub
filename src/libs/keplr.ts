import type { ChainConfig } from '@/types/chaindata';
import { LANES, laneName, laneOf, type Lane } from './lanes';

// The part of the Keplr API the explorer calls. The app does not ship Keplr's own types.
export interface KeplrKey {
  bech32Address: string;
  name?: string;
}

export interface Keplr {
  enable(chainId: string): Promise<void>;
  getKey(chainId: string): Promise<KeplrKey>;
  experimentalSuggestChain(chainInfo: Record<string, unknown>): Promise<void>;
  // Current Keplr versions have this. It hands back the stored entry with the endpoints removed.
  getChainInfoWithoutEndpoints?(chainId: string): Promise<{ chainName?: string }>;
}

export function keplr(): Keplr | undefined {
  return (window as { keplr?: Keplr }).keplr;
}

// The name a chain is added to Keplr under. All lanes share one chain-id, so Keplr holds a single entry for
// them, and the name a lane is added under is how the explorer tells which lane that entry came from.
export function keplrChainName(chain: ChainConfig): string {
  const lane = laneOf(chain.chainName);
  return lane ? laneName(lane) : chain.prettyName || chain.chainName;
}

// The lane a name in Keplr was added from, or none when the name is no lane's. The explorer uses the name above;
// one set by hand may be shorter, so a version or a tag in it is enough.
export function laneFromName(name: string): Lane | undefined {
  const text = name.trim().toLowerCase();
  if (!text) return undefined;
  return (
    LANES.find((lane) => text === laneName(lane).toLowerCase()) ||
    // "v2", and not the "2" of "v2.1".
    LANES.find((lane) => new RegExp(`\\bv\\s?${lane.version.slice(1)}(?![\\d.])`).test(text)) ||
    LANES.find((lane) => text.includes(lane.tag.toLowerCase()))
  );
}

// A name in Keplr as a page says it: the lane's own name when it is one, the name itself otherwise.
export function titleOf(name: string): string {
  const lane = laneFromName(name);
  return lane ? laneName(lane) : `“${name.trim()}”`;
}

const decimalsOf = (asset: ChainConfig['assets'][number]) =>
  (asset.denom_units || []).reduce((most, unit) => Math.max(most, Number(unit.exponent) || 0), 0);

// The chain info Keplr's `experimentalSuggestChain` takes, built from the chain config.
export function keplrChainInfo(chain: ChainConfig): Record<string, unknown> {
  const currencies = (chain.assets || []).map((asset) => ({
    coinDenom: asset.symbol,
    coinMinimalDenom: asset.base,
    coinDecimals: decimalsOf(asset),
    coinGeckoId: asset.coingecko_id,
  }));
  const prefix = chain.bech32Prefix;
  const consensus = chain.bech32ConsensusPrefix || `${prefix}valcons`;
  return {
    chainId: chain.chainId,
    chainName: keplrChainName(chain),
    rpc: chain.endpoints?.rpc?.[0]?.address,
    rest: chain.endpoints?.rest?.[0]?.address,
    bip44: { coinType: Number(chain.coinType) },
    bech32Config: {
      bech32PrefixAccAddr: prefix,
      bech32PrefixAccPub: `${prefix}pub`,
      bech32PrefixValAddr: `${prefix}valoper`,
      bech32PrefixValPub: `${prefix}valoperpub`,
      bech32PrefixConsAddr: consensus,
      bech32PrefixConsPub: `${consensus}pub`,
    },
    currencies,
    feeCurrencies: currencies.map((currency) => ({ ...currency, gasPriceStep: chain.keplrPriceStep })),
    stakeCurrency: currencies[0],
    features: chain.keplrFeatures || [],
  };
}
