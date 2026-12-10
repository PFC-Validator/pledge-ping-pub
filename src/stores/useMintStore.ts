import { defineStore } from 'pinia';
import { useBlockchain } from './useBlockchain';

export const useMintStore = defineStore('mintStore', {
  state: () => {
    return {
      // Empty until the lane has answered: a lane that did not is not one that mints nothing.
      inflation: '',
    };
  },
  getters: {
    blockchain() {
      return useBlockchain();
    },
  },
  actions: {
    initial() {
      this.fetchInflation();
    },
    async fetchInflation() {
      const client = this.blockchain?.rpc;
      try {
        const res = await client?.getMintInflation().catch(() => {
          if (client === this.blockchain.rpc) this.inflation = '';
        });
        // The lane, or its endpoint, was changed while this was being read: what answered is another's.
        if (client !== this.blockchain.rpc) return;
        if (res) {
          this.inflation = res.inflation;
        }
      } catch (e) {
        console.log(e);
      }
    },
  },
});
