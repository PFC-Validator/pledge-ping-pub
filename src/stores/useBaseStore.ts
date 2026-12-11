import { defineStore } from 'pinia';
import { useBlockchain } from '@/stores';
import { decodeTxRaw, type DecodedTxRaw } from '@cosmjs/proto-signing';
import dayjs from 'dayjs';
import type { Block } from '@/types';
import { hashTx } from '@/libs';
import { fromBase64 } from '@cosmjs/encoding';

// `"false"` is a truthy string, so compare explicitly.
const FETCH_ALL_BLOCKS = import.meta.env.VITE_FETCH_ALL_BLOCKS === 'true';
const RECENT_BLOCKS_LIMIT = Number(import.meta.env.VITE_RECENT_BLOCK_LIMIT) || 50;
type Theme = 'light' | 'dark';
const DEFAULT_THEME: Theme = import.meta.env.VITE_DEFAULT_THEME === 'light' ? 'light' : 'dark';

// The chain the run of recent blocks belongs to. The three Pledge lanes share one chain-id, so the chain-id
// cannot tell them apart; the chain the store is on can.
let recentsChain = '';

function initialTheme(): Theme {
  const storedTheme = window.localStorage.getItem('theme');
  return storedTheme === 'light' || storedTheme === 'dark' ? storedTheme : DEFAULT_THEME;
}

export const useBaseStore = defineStore('baseStore', {
  state: () => {
    return {
      earliest: {} as Block,
      latest: {} as Block,
      recents: [] as Block[],
      theme: initialTheme(),
      connected: false,
    };
  },
  getters: {
    blocktime(): number {
      if (this.earliest && this.latest) {
        if (this.latest.block?.header?.height !== this.earliest.block?.header?.height) {
          const diff = dayjs(this.latest.block?.header?.time).diff(this.earliest.block?.header?.time);
          const blocks = Number(this.latest.block.header.height) - Number(this.earliest.block.header.height);
          return Math.round(diff / blocks);
        }
      }
      return 1000; // better to start low and increase
    },
    blockchain() {
      return useBlockchain();
    },
    hasRpc(): boolean {
      return !!this.blockchain?.node;
    },
    currentChainId(): string {
      return this.latest.block?.header.chain_id || '';
    },
    txsInRecents() {
      const txs = [] as {
        height: string;
        hash: string;
        tx: DecodedTxRaw;
      }[];
      this.recents.forEach((b) =>
        b.block?.data?.txs.forEach((tx: string) => {
          if (tx) {
            const raw = fromBase64(tx);
            try {
              txs.push({
                height: b.block.header.height,
                hash: hashTx(raw),
                tx: decodeTxRaw(raw),
              });
            } catch (e) {
              console.error(e);
            }
          }
        })
      );
      return txs.sort((a, b) => {
        return Number(b.height) - Number(a.height);
      });
    },
  },
  actions: {
    async initial() {
      while (!this.hasRpc) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      this.fetchLatest();
    },
    async clearRecentBlocks() {
      this.recents = [];
    },
    async fetchLatest() {
      if (!this.hasRpc) return this.latest;
      // The lane, or its endpoint, can be changed while the block is being read. What answers then is another's,
      // and its arriving or failing says nothing about the lane open now.
      const client = this.blockchain.node;
      try {
        // The latest block is read from the lane's node itself: the API would only pass it on.
        const latest = await client?.block();
        // A malformed 200 - an error body, a rate-limit page, a truncated
        // response - would otherwise be stored as `latest`. The chain_id
        // comparison below would then see undefined against the previous chain,
        // wipe earliest/recents and reset the average block time to the 1000ms
        // placeholder. Treat it as a failed poll instead.
        //
        // chain_id is checked as well as height: it is specifically the missing
        // chain_id that trips that reset, so a partial payload carrying a height
        // but no chain_id would otherwise still cause the state loss this guards.
        const header = latest?.block?.header;
        if (!header?.height || !header?.chain_id) {
          throw new Error('malformed blocks/latest payload');
        }
        if (client !== this.blockchain.node) return this.latest;
        this.latest = latest;
        this.connected = true;
      } catch (error) {
        console.error('Error fetching latest block:', error);
        if (client !== this.blockchain.node) return this.latest;
        this.connected = false;
      }
      const laneChanged = recentsChain !== this.blockchain.chainName;
      if (
        laneChanged ||
        !this.earliest ||
        this.earliest?.block?.header?.chain_id != this.latest?.block?.header?.chain_id
      ) {
        //reset earliest and recents
        this.earliest = this.latest;
        this.recents = [];
        recentsChain = this.blockchain.chainName;
      }
      //check if the block exists in recents
      if (this.recents.findIndex((x) => x?.block_id?.hash === this.latest?.block_id?.hash) === -1) {
        const newBlocks = await this.fetchNewBlocks();
        const combined = [...this.recents, ...newBlocks];
        this.recents = combined.slice(-RECENT_BLOCKS_LIMIT);
      }
      return this.latest;
    },
    /**
     * Fetches all blocks since the last block in recents.
     * Only fetches blocks with height greater than this.recents[-1].block.header.height.
     * Returns an array of new blocks to be added to recents.
     */
    async fetchNewBlocks() {
      if (!this.latest?.block?.header?.height) return [];
      if (!FETCH_ALL_BLOCKS) return [this.latest];
      const oldHeight = Number(this.recents[this.recents.length - 1]?.block?.header?.height);
      const newHeight = Number(this.latest.block.header.height);
      let newBlocks = [];
      // Fetch all blocks between oldHeight+1 and less than newHeight
      for (let h = oldHeight + 1; h < newHeight; h++) {
        const block = await this.fetchBlock(h);
        if (!block?.block?.header?.height) continue; // skip if block not found
        newBlocks.push(block);
      }
      // Add the latest block
      newBlocks.push(this.latest);
      return newBlocks;
    },
    // The validators at a height, or the latest set, by voting power.
    async fetchValidatorByHeight(height?: number) {
      return this.blockchain.node?.validatorset(height);
    },
    async fetchLatestValidators() {
      return this.blockchain.node?.validatorset();
    },
    async fetchBlock(height?: number | string) {
      const client = this.blockchain.node;
      try {
        const block = await client?.block(height);
        if (client === this.blockchain.node) this.connected = true;
        return block;
      } catch (error) {
        console.error('Error fetching latest block:', error);
        if (client === this.blockchain.node) this.connected = false;
      }
      return {} as Block;
    },
    async fetchAbciInfo() {
      return this.blockchain.rpc.getBaseNodeInfo();
    },
    // async fetchNodeInfo() {
    //     return this.blockchain.rpc.no()
    // }
  },
});
