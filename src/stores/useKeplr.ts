import { providers, readLane, savedProvider, enableWallet, type WalletKind } from '@/libs/walletProviders';
import { decodeAddress } from '@/libs/address';
import { defineStore } from 'pinia';
import type { ChainConfig } from '@/types/chaindata';
import { keplrChainInfo, keplrChainName, laneFromName, titleOf } from '@/libs/keplr';
import { LANES, laneOf, type Lane } from '@/libs/lanes';
import { useBlockchain } from './useBlockchain';
import { useWalletStore } from './useWalletStore';

export type KeplrOutcome = { ok: true } | { ok: false; message: string };

// What Keplr said when it did not do what was asked.
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
// Whether Keplr said no to a request, as against failing it. A signature is asked for in one other place, for a
// vote, and reads a refusal the same way.
export const declined = (error: unknown) => /reject|declin|denied|cancel/i.test(reason(error));

// What Keplr said about its entry for a chain-id is kept under this key, so that Keplr is not asked again on
// every visit.
const entryKey = (chainId: string) => `keplr-entry-${chainId}`;

// Connecting Keplr asks to be allowed and reads the account's address, so that balances can be shown. It signs
// nothing. A signature is asked for in one place only, when a reader casts a vote (stores/useVote.ts), where the
// lanes' shared chain-id is dealt with.
//
// Because they share that chain-id, Keplr holds one entry for every lane, added from one of them, and the explorer
// says when the page is another lane. Two things about Keplr (0.13) shape what is done here, both read from its
// published code:
//   - Reading that entry is not silent. Keplr first asks the user to unlock it, if it is locked, and to allow
//     this page, if it has not been allowed. So Keplr is asked only right after the user has dealt with it, or
//     because the user asked; never because a page was opened.
//   - A page cannot change the entry. Keplr ignores a chain it already holds, whichever lane it was added from,
//     and offers no way to remove one. A lane is offered only so that it becomes the entry when Keplr holds none.
export const useKeplr = defineStore('keplr', {
  state: () => {
    return {
      busy: false,
      choosing: false,
      waitingFor: '',
      // The name of Keplr's entry for the chain-id, when Keplr has said: null until it has been asked, or when it
      // could not say; empty when it holds none.
      keplrName: null as string | null,
      // Pledge reports its pinned lane directly. Never reuse Keplr's cached entry.
      pledgeName: null as string | null,
      // A lane asked to connect from a page that is not its own, such as the lineage page. The lane's overview
      // page connects once it is open and reading, because connecting reads the lane's own endpoints.
      pending: '',
    };
  },
  getters: {
    blockchain() {
      return useBlockchain();
    },
    pledgeConnected(): boolean {
      return savedProvider(this.anyLane?.chainId || '', useWalletStore().connectedWallet?.wallet) === 'pledge';
    },
    walletName(): string {
      return this.pledgeConnected ? 'Pledge Wallet' : 'Keplr';
    },
    heldName(): string | null {
      return this.pledgeConnected ? this.pledgeName : this.keplrName;
    },
    canCheckLane(): boolean {
      return providers(this.anyLane?.chainId || '').has(this.pledgeConnected ? 'pledge' : 'keplr');
    },
    label(): string {
      return this.busy ? 'Waiting for ' + (this.waitingFor || 'Keplr') : 'Connect wallet';
    },
    // A lane to ask Keplr about. Every lane shares the chain-id, so the lineage page, which has no lane open,
    // asks with the first.
    anyLane(state): ChainConfig | undefined {
      return this.blockchain.current || this.blockchain.dashboard.chains[LANES[0]?.chainName || ''];
    },
    // Whether Keplr has said which lane its entry came from, if any.
    asked(state): boolean {
      return this.heldName !== null;
    },
    // The lane Keplr's entry was added from, when its name says.
    heldLane(state): Lane | undefined {
      return this.canCheckLane && this.heldName ? laneFromName(this.heldName) : undefined;
    },
    // The entry as a page names it.
    heldTitle(state): string {
      return this.canCheckLane && this.heldName ? titleOf(this.heldName) : '';
    },
    // Whether Keplr's entry was added from the current lane. Empty when the entry has not been read, when Keplr
    // holds none, and on a page that is no lane.
    holdsThisLane(state): '' | 'yes' | 'no' {
      const chain = this.blockchain.current;
      if (!this.canCheckLane || !this.heldName || !chain) return '';
      const lane = laneOf(chain.chainName);
      if (lane) return this.heldLane?.chainName === lane.chainName ? 'yes' : 'no';
      return this.heldName === keplrChainName(chain) ? 'yes' : 'no';
    },
  },
  actions: {
    requestConnect(chainName: string) {
      this.pending = chainName;
    },

    // What Keplr said last time about its entry for the chain-id the lanes share.
    restore() {
      const chainId = this.anyLane?.chainId;
      if (!chainId || this.keplrName !== null) return;
      this.keplrName = localStorage.getItem(entryKey(chainId));
    },

    async askLane(chainId: string, kind: WalletKind): Promise<string> {
      const name = await readLane(kind, chainId);
      if (kind === 'pledge') {
        this.pledgeName = name;
      } else {
        this.keplrName = name;
        localStorage.setItem(entryKey(chainId), name);
      }
      return name;
    },

    // Asks to be allowed and reads the account's address. The entry Keplr holds is not moved: one it already has
    // is left as it is, whichever lane added it, and the page says when that is another lane. The lane is offered,
    // which adds it, only when Keplr holds nothing for the chain-id: `enable` fails then. Keplr has just been
    // dealt with once it has answered, so it is asked which lane its entry came from.
    async connect(choice?: WalletKind): Promise<KeplrOutcome> {
      const chain = this.blockchain.current;
      if (!chain || this.busy) return { ok: false, message: '' };
      const available = providers(chain.chainId);
      const previous = useWalletStore().connectedWallet?.wallet;
      const kind = choice ?? savedProvider(chain.chainId, previous);
      if (!kind && available.size > 1) {
        this.choosing = true;
        return { ok: false, message: '' };
      }
      const selected = kind ?? (available.has('pledge') ? 'pledge' : 'keplr');
      const extension = available.get(selected);
      const name = selected === 'pledge' ? 'Pledge Wallet' : 'Keplr';
      if (!extension) return { ok: false, message: !kind && chain.chainId === 'pledgeway-rehearsal-1'
        ? 'Enable Pledge Wallet or Keplr for this site and reload the page.'
        : `${name} is unavailable. Check its site access and reload the page.` };

      this.busy = true;
      this.waitingFor = name;
      try {
        await enableWallet(selected, extension, chain.chainId, () => keplrChainInfo(chain));
        const key = await extension.getKey(chain.chainId);
        if (this.blockchain.current !== chain) return { ok: false, message: 'The network changed. Connect again.' };
        if (decodeAddress(key.bech32Address).prefix !== chain.bech32Prefix) throw Error('Unexpected account prefix.');
        useWalletStore().setConnectedWallet({
          wallet: selected,
          cosmosAddress: key.bech32Address,
          hdPath: this.blockchain.defaultHDPath,
        });
        if (selected === 'pledge') this.pledgeName = null;
        await this.askLane(chain.chainId, selected).catch(() => undefined);
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          message: declined(error) ? `${name} declined the request. Nothing was connected.` : `${name}: ${reason(error)}`,
        };
      } finally {
        this.busy = false;
        this.waitingFor = '';
      }
    },

    // Asks Keplr which lane its entry came from, because the user asked. Keplr may ask the user to unlock it
    // first. What it said before is kept if it does not answer.
    async checkLane(): Promise<KeplrOutcome> {
      const chainId = this.anyLane?.chainId;
      if (!chainId) return { ok: false, message: '' };
      if (!this.canCheckLane || this.busy) return { ok: false, message: '' };

      const wallet = this.walletName;
      this.busy = true;
      this.waitingFor = wallet;
      try {
        await this.askLane(chainId, this.pledgeConnected ? 'pledge' : 'keplr');
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          message: declined(error) ? `${wallet} declined the lane check.` : `${wallet}: ${reason(error)}`,
        };
      } finally {
        this.busy = false;
        this.waitingFor = '';
      }
    },

    // Offers a lane to Keplr as the entry for the chain-id. This is the one thing that adds to Keplr, and Keplr
    // itself asks the user to allow it. An entry Keplr already holds stays as it is, so this takes only when
    // Keplr holds none: the entry is read back afterwards, and the outcome says if it is still another lane's.
    async addLane(chain?: ChainConfig): Promise<KeplrOutcome> {
      if (!chain || this.busy || this.pledgeConnected || !this.canCheckLane) return { ok: false, message: '' };
      const extension = providers(chain.chainId).get('keplr');
      if (!extension) return { ok: false, message: '' };

      this.busy = true;
      try {
        await extension.experimentalSuggestChain(keplrChainInfo(chain));
        // Keplr has just been dealt with, so it is unlocked and this page is allowed for the chain. A Keplr that
        // cannot say is not asked twice: the lane was offered, and that is all this could do.
        const name = await this.askLane(chain.chainId, 'keplr').catch(() => undefined);
        if (name === undefined || name === keplrChainName(chain)) return { ok: true };
        return {
          ok: false,
          message: name
            ? `Keplr already holds this chain-id as ${titleOf(name)}, and does not let a page replace it. ` +
              'Remove that chain in Keplr, then add this lane again.'
            : 'Keplr did not add this lane.',
        };
      } catch (error) {
        return {
          ok: false,
          message: declined(error) ? 'Keplr declined the request. Nothing was added.' : `Keplr: ${reason(error)}`,
        };
      } finally {
        this.busy = false;
      }
    },
  },
});
