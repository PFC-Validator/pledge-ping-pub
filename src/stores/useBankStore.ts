import { defineStore } from 'pinia';

import { useBlockchain } from './useBlockchain';
import { useStakingStore } from './useStakingStore';
import type { Coin, DenomTrace } from '@/types';

export const useBankStore = defineStore('bankstore', {
  state: () => {
    return {
      supply: {} as Coin,
      balances: {} as Record<string, Coin[]>,
      totalSupply: { supply: [] as Coin[] },
      ibcDenoms: {} as Record<string, DenomTrace>,
    };
  },
  getters: {
    blockchain() {
      return useBlockchain();
    },
    staking() {
      return useStakingStore();
    },
  },
  actions: {
    // The shell empties the store when a lane is opened; this reads the supply, in the staking token once the
    // staking parameters are known, or else in the token the lane's config names first.
    initial() {
      const denom = this.staking.params.bond_denom || this.blockchain.current?.assets[0].base;
      if (denom) {
        const client = this.blockchain.rpc;
        client.getBankSupplyByDenom(denom).then((res) => {
          // The lane, or its endpoint, was changed while the supply was being read: what answered is another's.
          if (res.amount && client === this.blockchain.rpc) this.supply = res.amount;
        }).catch(() => {
          // Leave supply unknown if the chain is unreachable.
        });
      }
    },
    async fetchSupply(denom: string) {
      return this.blockchain.rpc.getBankSupplyByDenom(denom);
    },
    async fetchDenomTrace(denom: string) {
      const hash = denom.replace('ibc/', '');
      let trace = this.ibcDenoms[hash];
      if (!trace) {
        trace = (await this.blockchain.rpc.getIBCAppTransferDenom(hash)).denom_trace;
        this.ibcDenoms[hash] = trace;
      }
      return trace;
    },
  },
});
