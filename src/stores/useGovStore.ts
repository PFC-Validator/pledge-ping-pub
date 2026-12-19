import { defineStore } from 'pinia';
import { useBlockchain } from './useBlockchain';
import type { PageRequest, PaginatedProposals } from '@/types';
import { LoadingStatus } from './useDashboard';
import { useWalletStore } from './useWalletStore';
import { reactive } from 'vue';
import { idOf } from '@/libs/gov';
import type { Coin, GovParams } from '@/types';

// The module's parameters as the pages read them, grouped by what they govern. A lane that did not return them
// leaves them empty.
export interface GovRules {
  voting: { voting_period?: string; expedited_voting_period?: string };
  deposit: { min_deposit?: Coin[]; max_deposit_period?: string };
  tally: { quorum?: string; threshold?: string; veto_threshold?: string; expedited_threshold?: string };
}

export const useGovStore = defineStore('govStore', {
  state: () => {
    return {
      params: { deposit: {}, voting: {}, tally: {} } as GovRules,
      proposals: {} as Record<string, PaginatedProposals>,
      loading: {} as Record<string, LoadingStatus>,
    };
  },
  getters: {
    blockchain() {
      return useBlockchain();
    },
    walletstore() {
      return useWalletStore();
    },
  },
  actions: {
    // The shell empties the module when a lane is opened; this only reads it.
    initial() {
      this.fetchParams();
      const client = this.blockchain.rpc;
      void this.fetchProposals('2').catch(() => {
        if (client === this.blockchain.rpc) this.loading['2'] = LoadingStatus.Empty;
      });
    },
    async fetchProposals(status: string, pagination?: PageRequest) {
      this.loading[status] = LoadingStatus.Loading;
      const client = this.blockchain.rpc;
      const proposals = reactive(await client?.getGovProposals(status, pagination));
      // The lane, or its endpoint, was changed while the list was being read: what answered is another's.
      if (client !== this.blockchain.rpc) return this.proposals[status];

      //filter spam proposals
      if (proposals?.proposals) {
        proposals.proposals = proposals.proposals.filter((item) => {
          const title = item.title || '';
          return title.toLowerCase().indexOf('airdrop') === -1;
        });
      }

      if (status === '2') {
        proposals?.proposals?.forEach((item) => {
          this.fetchTally(idOf(item)).then((res) => {
            item.final_tally_result = res?.tally;
          });
          if (this.walletstore.currentAddress) {
            try {
              this.fetchProposalVotesVoter(idOf(item), this.walletstore.currentAddress)
                .then((res) => {
                  item.voterStatus = res?.vote?.option || 'VOTE_OPTION_NO_WITH_VETO';
                  // 'No With Veto';
                })
                .catch((reject) => {
                  item.voterStatus = 'VOTE_OPTION_NO_WITH_VETO';
                });
            } catch (error) {
              item.voterStatus = 'VOTE_OPTION_NO_WITH_VETO';
            }
          } else {
            item.voterStatus = 'VOTE_OPTION_NO_WITH_VETO';
          }
        });
      }

      this.loading[status] = LoadingStatus.Loaded;
      this.proposals[status] = proposals;
      //}
      return this.proposals[status];
    },
    async fetchParams() {
      const client = this.blockchain.rpc;
      try {
        // The three sets are asked for one at a time: a node answers only the set asked for, as this chain's API
        // does, so none of them can be had from another's answer.
        const [voting, deposit, tally] = await Promise.all([
          client?.getGovParamsVoting(),
          client?.getGovParamsDeposit(),
          client?.getGovParamsTally(),
        ]);
        // The lane, or its endpoint, was changed while these were being read: what answered is another's.
        if (client !== this.blockchain.rpc) return;
        const all = {
          ...(voting?.voting_params || {}),
          ...(deposit?.deposit_params || {}),
          ...(tally?.tally_params || {}),
        } as Record<string, unknown>;
        this.params = {
          voting: {
            voting_period: all.voting_period as string,
            expedited_voting_period: all.expedited_voting_period as string,
          },
          deposit: {
            min_deposit: all.min_deposit as Coin[],
            max_deposit_period: all.max_deposit_period as string,
          },
          tally: {
            quorum: all.quorum as string,
            threshold: all.threshold as string,
            veto_threshold: all.veto_threshold as string,
            expedited_threshold: all.expedited_threshold as string,
          },
        };
      } catch (error) {
        // The pages show a dash for what the lane did not return.
      }
    },
    async fetchTally(proposalId: string) {
      return await this.blockchain.rpc.getGovProposalTally(proposalId);
    },
    async fetchProposal(proposalId: string) {
      return this.blockchain.rpc.getGovProposal(proposalId);
    },
    async fetchProposalDeposits(proposalId: string) {
      return this.blockchain.rpc.getGovProposalDeposits(proposalId);
    },
    async fetchProposalVotes(proposalId: string, page?: PageRequest) {
      return this.blockchain.rpc.getGovProposalVotes(proposalId, page);
    },
    async fetchProposalVotesVoter(proposalId: string, voter: string) {
      return this.blockchain.rpc.getGovProposalVotesVoter(proposalId, voter);
    },
  },
});
