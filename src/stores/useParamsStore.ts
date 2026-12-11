import { defineStore } from 'pinia';
import { useBaseStore } from './useBaseStore';
import { useBlockchain } from './useBlockchain';
import { percent, formatNumber, formatTokenAmount } from '@/libs/utils';
import type { GovParams } from '@/types';
import type { CosmosRestClient } from '@/libs/client';
export interface stakingItem {
  unbonding_time: string;
  max_validators: number;
  max_entries: number;
  historical_entries: number;
  bond_denom: string;
  min_commission_rate: string;
  min_self_delegation: string;
}

export const useParamStore = defineStore('paramstore', {
  state: () => ({
    latestTime: '',
    chain: {
      title: '',
      class: 'border-primary',
      items: [
        {
          subtitle: 'height',
          icon: 'BoxIcon',
          color: 'light-success',
          value: '-',
        },
        {
          subtitle: 'bonded_and_supply',
          icon: 'DollarSignIcon',
          color: 'light-danger',
          value: '-',
        },
        {
          subtitle: 'bonded_ratio',
          icon: 'PercentIcon',
          color: 'light-warning',
          value: '-',
        },
        {
          subtitle: 'inflation',
          icon: 'TrendingUpIcon',
          color: 'light-primary',
          value: '-',
        },
      ],
    },
    mint: {
      title: 'Mint Parameters',
      items: [] as Array<any>,
    },
    staking: {
      title: 'Staking Parameters',
      items: [] as Array<any>,
    },
    distribution: {
      title: 'Distribution Parameters',
      items: [] as Array<any>,
    },
    slashing: {
      title: 'Slashing Parameters',
      items: [] as Array<any>,
    },
    gov: {
      title: 'Governance Parameters',
      items: [] as Array<any>,
    },
    appVersion: {
      title: 'Application Version',
      items: {},
    },
    nodeVersion: {
      title: 'Node Information',
      items: {},
    },
  }),
  getters: {
    blockchain() {
      return useBlockchain();
    },
  },
  actions: {
    initial() {
      this.handleBaseBlockLatest();
      // this.handleMintParam()
      this.handleStakingParams();
      this.handleSlashingParams();
      this.handleDistributionParams();
      this.handleGovernanceParams();
      this.handleAbciInfo();
    },
    async handleBaseBlockLatest() {
      try {
        // The latest block, which the shell reads from the lane's node.
        const block = await useBaseStore().fetchLatest();
        const header = block?.block?.header;
        if (!header?.height) throw new Error('No latest block');
        const height = this.chain.items.findIndex((x) => x.subtitle === 'height');
        this.chain.title = `Chain ID: ${header.chain_id}`;
        this.chain.items[height].value = header.height;
        this.latestTime = header.time;
      } catch (error) {
        console.warn(error);
      }
    },
    async handleStakingParams() {
      const res = await this.getStakingParams();
      const bond_denom = res?.params.bond_denom;
      this.staking.items = Object.entries(res.params)
        .map(([key, value]) => ({ subtitle: key, value: value }))
        .filter((item: any) => {
          if (!['min_commission_rate', 'min_self_delegation'].includes(item.subtitle)) return item;
        });
      Promise.all([this.getStakingPool(), this.getBankTotal(bond_denom)]).then((resArr) => {
        const pool = resArr[0]?.pool;
        const amount = resArr[1]?.amount?.amount;
        const assets = this.blockchain.current?.assets;
        const bondedAndSupply = this.chain.items.findIndex((x) => x.subtitle === 'bonded_and_supply');
        this.chain.items[bondedAndSupply].value = `${formatNumber(
          formatTokenAmount(assets, pool.bonded_tokens, 2, bond_denom, false),
          true,
          0
        )}/${formatNumber(formatTokenAmount(assets, amount, 2, bond_denom, false), true, 0)}`;
        const bondedRatio = this.chain.items.findIndex((x) => x.subtitle === 'bonded_ratio');
        this.chain.items[bondedRatio].value = `${percent(Number(pool.bonded_tokens) / Number(amount))}%`;
      });
    },
    async handleMintParam() {
      const excludes = this.blockchain.current?.excludes;
      if (excludes && excludes.indexOf('mint') > -1) {
        return;
      }
      // this.getMintingInflation().then(res => {
      //     const chainIndex = this.chain.items.findIndex(x => x.subtitle === 'inflation')
      //     this.chain.items[chainIndex].value = `${percent(res)}%`
      // })
      const res = await this.getMintParam();
      this.mint.items = Object.entries(res?.params || {}).map(([key, value]) => ({ subtitle: key, value: value }));
    },
    async handleSlashingParams() {
      const res = await this.getSlashingParams();
      this.slashing.items = Object.entries(res.params).map(([key, value]) => ({
        subtitle: key,
        value: value,
      }));
    },
    async handleDistributionParams() {
      const res = await this.getDistributionParams();
      this.distribution.items = Object.entries(res.params).map(([key, value]) => ({ subtitle: key, value: value }));
    },
    async handleGovernanceParams() {
      const excludes = this.blockchain.current?.excludes;
      if (excludes && excludes.indexOf('governance') > -1) {
        return;
      }
      // This chain's API answers the tally request with an error and carries every parameter in one object; another
      // chain answers each request on its own.
      const resArr = await Promise.allSettled([
        this.getGovParamsVoting(),
        this.getGovParamsDeposit(),
        this.getGovParamsTally(),
      ]);
      const [voting, deposit, tally] = resArr.map((result) =>
        (result.status === 'fulfilled' ? result.value : null) as (GovParams & { params?: Record<string, unknown> }) | null,
      );
      const govParams = {
        ...(voting?.params || voting?.voting_params),
        ...(deposit?.params || deposit?.deposit_params),
        ...(tally?.params || tally?.tally_params),
      };
      this.gov.items = Object.entries(govParams).map(([key, value]) => ({
        subtitle: key,
        value: value,
      }));
    },
    async handleAbciInfo() {
      const res = await this.fetchAbciInfo();

      // Only an API says the SDK's version, so where none answered there is none to keep.
      if (res.application_version?.cosmos_sdk_version) {
        localStorage.setItem(`sdk_version_${this.blockchain.chainName}`, res.application_version.cosmos_sdk_version);
      }

      this.appVersion.items = Object.entries(res.application_version).map(([key, value]) => ({
        subtitle: key,
        value: value,
      }));
      this.nodeVersion.items = Object.entries(res.default_node_info).map(([key, value]) => ({
        subtitle: key,
        value: value,
      }));
    },
    // Everything the lane is asked for goes through here. A lane, or its endpoint, can be changed while a
    // request is out; what answers then is another's, and is refused rather than kept.
    async read<T>(request: (client: CosmosRestClient) => Promise<T>): Promise<T> {
      const client = this.blockchain.rpc;
      const res = await request(client);
      if (client !== this.blockchain.rpc) throw new Error('The lane was changed while it was being read');
      return res;
    },
    async getMintParam() {
      return this.read((client) => client.getMintParam());
    },
    async getStakingParams() {
      return this.read((client) => client.getStakingParams());
    },
    async getStakingPool() {
      return this.read((client) => client.getStakingPool());
    },
    async getBankTotal(denom: string) {
      return this.read((client) => client.getBankSupplyByDenom(denom));
    },
    async getSlashingParams() {
      return this.read((client) => client.getSlashingParams());
    },
    async getDistributionParams() {
      return this.read((client) => client.getDistributionParams());
    },
    async getGovParamsVoting() {
      return this.read((client) => client.getGovParamsVoting());
    },
    async getGovParamsDeposit() {
      return this.read((client) => client.getGovParamsDeposit());
    },
    async getGovParamsTally() {
      return this.read((client) => client.getGovParamsTally());
    },
    async fetchAbciInfo() {
      return this.read((client) => client.getBaseNodeInfo());
    },
  },
});
