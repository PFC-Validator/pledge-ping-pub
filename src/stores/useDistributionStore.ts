import { defineStore } from 'pinia';
import { useBlockchain } from './useBlockchain';

export const useDistributionStore = defineStore('distributionStore', {
  state: () => {
    return {
      params: {} as {
        community_tax: string;
        base_proposer_reward: string;
        bonus_proposer_reward: string;
        withdraw_addr_enabled: boolean;
      },
    };
  },
  getters: {
    blockchain() {
      return useBlockchain();
    },
  },
  actions: {
    initial() {
      void this.fetchParams().catch(() => undefined);
    },
    async fetchParams() {
      const client = this.blockchain.rpc;
      const response = await client?.getDistributionParams();
      // The lane, or its endpoint, was changed while these were being read: what answered is another's.
      if (client !== this.blockchain.rpc) return this.params;
      if (response?.params) this.params = response.params;
      return this.params;
    },
    async fetchCommunityPool() {
      return this.blockchain.rpc?.getDistributionCommunityPool();
    },
  },
});
