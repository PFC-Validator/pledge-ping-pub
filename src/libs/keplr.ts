import type { ChainConfig } from '@/types/chaindata';
import { LANES, laneName, laneOf, type Lane } from './lanes';

// The part of the Keplr API the explorer calls. The app does not ship Keplr's own types.
export interface KeplrKey {
  bech32Address: string;
  name?: string;
}

// What Keplr is asked to sign the direct way, named as its own code names it. The chain has to be the signer's
// own: asked for another, Keplr refuses before anything is signed. The account's number goes in as digits.
export interface KeplrSignDoc {
  bodyBytes: Uint8Array;
  authInfoBytes: Uint8Array;
  chainId: string;
  accountNumber: string;
}

// What a page can ask of Keplr's signing window. Left unasked, the reader sets the fee and the memo in that
// window, over what the page sent, and Keplr signs the reader's.
export interface KeplrSignOptions {
  preferNoSetFee?: boolean;
  preferNoSetMemo?: boolean;
}

// The part of Keplr that signs, as its published code has it (0.13.41). `getAccounts` hands back an account's key
// alone, compressed. The key stays in Keplr: the page is given the signature, as base64 text, and what Keplr says
// it signed, which its window may have changed on the way.
export interface KeplrSigner {
  getAccounts(): Promise<{ address: string; pubkey: Uint8Array }[]>;
  signDirect(
    address: string,
    signDoc: KeplrSignDoc,
  ): Promise<{
    signed: { bodyBytes: Uint8Array; authInfoBytes: Uint8Array };
    signature: { signature: string | Uint8Array; pub_key?: { type?: string; value?: string } };
  }>;
}

export interface Keplr {
  isPledgeWallet?: boolean;
  enable(chainId: string): Promise<void>;
  getKey(chainId: string): Promise<KeplrKey>;
  experimentalSuggestChain(chainInfo: Record<string, unknown>): Promise<void>;
  // Current Keplr versions have this. It hands back the stored entry with the endpoints removed.
  getChainInfoWithoutEndpoints?(chainId: string): Promise<{ chainName?: string }>;
  // The signer for a chain, in the way that chain is signed, with what is asked of Keplr's window. Every chain the
  // explorer serves asks Keplr for direct signing, and a Keplr that has this gives it; one that signs another way
  // gives no `signDirect`.
  getOfflineSignerAuto?(chainId: string, signOptions?: KeplrSignOptions): Promise<Partial<KeplrSigner>>;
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
    // The chain takes its fees in the staking token alone, whatever else its file names.
    feeCurrencies: currencies.slice(0, 1).map((currency) => ({ ...currency, gasPriceStep: chain.keplrPriceStep })),
    stakeCurrency: currencies[0],
    features: chain.keplrFeatures || [],
  };
}
