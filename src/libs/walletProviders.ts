import type { Keplr } from './keplr';

export type WalletKind = 'pledge' | 'keplr';
type Providers = { pledgeWallet?: Keplr; keplr?: Keplr };

export function providers(chainId: string, source: Providers = window as Providers) {
  const result = new Map<WalletKind, Keplr>();
  const alias = source.keplr;
  if (chainId === 'pledgeway-rehearsal-1') {
    const pledge = source.pledgeWallet || (alias?.isPledgeWallet ? alias : undefined);
    if (pledge) result.set('pledge', pledge);
    if (alias && alias !== pledge && !alias.isPledgeWallet) result.set('keplr', alias);
  } else if (alias) result.set('keplr', alias);
  return result;
}

// Older sessions recorded every window.keplr connection as Keplr.
export function savedProvider(chainId: string, saved?: string, source: Providers = window as Providers) {
  if (saved === 'pledge') return 'pledge';
  if (saved !== 'keplr') return undefined;
  if (source.keplr && providers(chainId, source).get('pledge') &&
      (source.keplr === source.pledgeWallet || source.keplr.isPledgeWallet)) return 'pledge';
  return 'keplr';
}

// Pledge reserves the rehearsal chain ID. Suggesting it would hide the original
// connection error and can never add it to a release that lacks this capability.
export async function enableWallet(
  kind: WalletKind, extension: Keplr, id: string, suggestion: () => Record<string, unknown>,
) {
  try {
    await extension.enable(id);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (kind === 'pledge') {
      if (/registered Cosmos chain|unsupported network|reserved or inconsistent/i.test(message)) {
        throw Error('This version cannot connect to rehearsal sites. Use Pledge Wallet Rehearsal or update the extension.');
      }
      throw error;
    }
    if (/reject|declin|denied|cancel/i.test(message)) throw error;
    await extension.experimentalSuggestChain(suggestion());
    await extension.enable(id);
  }
}

export async function readLane(kind: WalletKind, chainId: string, source: Providers = window as Providers) {
  const extension = providers(chainId, source).get(kind);
  if (!extension) throw Error('Check the extension’s site access and reload the page.');
  const update = 'Update Pledge Wallet to a version that reports its lane, then reload the page.';
  if (!extension.getChainInfoWithoutEndpoints) {
    throw Error(kind === 'pledge' ? update : 'This version cannot report its lane.');
  }
  try {
    const name = ((await extension.getChainInfoWithoutEndpoints(chainId))?.chainName || '').trim();
    if (kind === 'pledge' && (!name || name === 'Pledge rehearsal')) throw Error(update);
    return name;
  } catch (error) {
    if (kind === 'pledge' && /registered Cosmos chain|suggest the chain first/i.test(String(error))) {
      throw Error(update);
    }
    throw error;
  }
}
