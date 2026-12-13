import { markRaw } from 'vue';
import { defineStore } from 'pinia';
import type { ChainConfig, Endpoint } from '@/types/chaindata';
import { laneOf } from '@/libs/lanes';
import { useLanes } from './useLanes';
import { useDashboard } from './useDashboard';
import type { NavLink } from '@/layouts/types';
import { useRouter } from 'vue-router';
import { CosmosRestClient } from '@/libs/client';
import { NodeClient, nodesOf } from '@/libs/node';
import {
  useBankStore,
  useBaseStore,
  useDistributionStore,
  useGovStore,
  useMintStore,
  useParamStore,
  useStakingStore,
  useWalletStore,
} from '.';
import { useBlockModule } from '@/modules/[chain]/block/block';
import { DEFAULT } from '@/libs';
import { projects } from '@/data/ecosystem';
import type { Block } from '@/types';

// The tab order of the module pages. A module that is not named goes after these, in the order of its route.
const TAB_ORDER = [
  'dashboard',
  'staking',
  'alliances',
  'treasury',
  'governance',
  'dao-dao',
  'community-pool',
  'blocks',
  'tx',
  'uptime',
  'parameters',
  'ibc',
  'assets',
  'supply',
  'consensus',
  'cosmwasm',
  'ecosystem',
];
const tabPosition = (key: string) => {
  const index = TAB_ORDER.indexOf(key);
  return index === -1 ? TAB_ORDER.length : index;
};

// The label of the module tab, by the key its route meta names. The dashboard is the lane's overview.
const MODULE_LABEL: Record<string, string> = {
  dashboard: 'module.overview',
};

export const useBlockchain = defineStore('blockchain', {
  state: () => {
    return {
      status: {} as Record<string, string>,
      rest: '',
      chainName: '',
      endpoint: {} as Endpoint,
      connErr: '',
    };
  },
  getters: {
    awaitingLaunch(): boolean {
      return !!laneOf(this.chainName)?.staged && !useLanes().readings[this.chainName]?.height;
    },
    current(): ChainConfig | undefined {
      const chain = this.dashboard.chains[this.chainName];
      // update chain config with dynamic updated sdk version
      const sdkversion = localStorage.getItem(`sdk_version_${this.chainName}`);
      if (sdkversion && chain?.versions) {
        chain.versions.cosmosSdk = sdkversion;
      }
      return chain;
    },
    logo(): string {
      return this.current?.logo || '';
    },
    defaultHDPath(): string {
      const cointype = this.current?.coinType || '118';
      return `m/44'/${cointype}/0'/0/0`;
    },
    dashboard() {
      return useDashboard();
    },
    isConsumerChain() {
      // @ts-ignore
      return this.current && this.current.providerChain;
    },
    // The chain's module pages, as module tabs. A route is a module when its meta names an i18n key and the
    // chain's feature list includes it. They follow the tab order of the console; a module not named there
    // follows in the order of its route. The treasury page needs an address to open, so the lane names one. The
    // ecosystem page needs a list of projects, which an edition may not keep.
    modules(): NavLink[] {
      const router = useRouter();
      const routes = router?.getRoutes() || [];
      return routes
        .filter((x) => x.meta.i18n) // defined menu name
        .filter((x) => !this.current?.features || this.current.features.includes(String(x.meta.i18n))) // filter none-custom module
        .filter((x) => String(x.meta.i18n) !== 'treasury' || !!this.current?.treasury)
        .filter((x) => String(x.meta.i18n) !== 'ecosystem' || projects.length > 0)
        .map((x) => ({
          title: MODULE_LABEL[String(x.meta.i18n)] || `module.${x.meta.i18n}`,
          key: String(x.meta.i18n),
          to: { path: x.path.replace(':chain', this.chainName) },
          i18n: true,
          order: Number(x.meta.order || 100),
        }))
        .sort(
          (a, b) =>
            tabPosition(a.key) - tabPosition(b.key) || a.order - b.order || a.title.localeCompare(b.title),
        );
    },
  },
  actions: {
    async initial() {
      // Every store is emptied before anything is awaited, so that nothing of the lane opened before stays under
      // this one while it is being read, and a read that fails keeps the rest from being left as they were.
      useWalletStore().$reset();
      const staking = this.isConsumerChain ? undefined : useStakingStore();
      const bank = useBankStore();
      const base = useBaseStore();
      const gov = useGovStore();
      const mint = useMintStore();
      const blocks = useBlockModule();
      const distribution = useDistributionStore();
      const params = useParamStore();
      if (this.awaitingLaunch) staking?.$reset();
      bank.$reset();
      // A patch given as an object is merged into what is there, so the blocks are replaced one by one.
      base.$patch((state) => {
        state.earliest = {} as Block;
        state.latest = {} as Block;
        state.connected = false;
      });
      gov.$reset();
      mint.$reset();
      blocks.clearRecentBlocks();
      distribution.$reset();
      params.$reset();

      base.initial();
      // Continue the block polls, but wait for the first reading before loading module data.
      if (this.awaitingLaunch) return;
      const stakingRead = staking?.init();
      gov.initial();
      mint.initial();
      distribution.initial();
      // The supply is asked for in the staking token, so it waits for the staking parameters.
      await stakingRead?.catch(() => undefined);
      bank.initial();
    },

    randomEndpoint(chainName: string): Endpoint | undefined {
      const end = localStorage.getItem(`endpoint-${chainName}`);
      if (end) {
        return JSON.parse(end);
      } else {
        const all = this.current?.endpoints?.rest;
        if (all) {
          const rn = Math.random();
          const endpoint = all[Math.floor(rn * all.length)];
          return endpoint;
        }
      }
    },

    async randomSetupEndpoint() {
      const endpoint = this.randomEndpoint(this.chainName);
      if (endpoint) await this.setRestEndpoint(endpoint);
    },

    async setRestEndpoint(endpoint: Endpoint) {
      this.connErr = '';
      this.endpoint = endpoint;
      const api = CosmosRestClient.newStrategy(endpoint.address, this.current);
      const node = new NodeClient(this.chainName, nodesOf(this.current), this.current?.bech32ConsensusPrefix || 'cosmosvalcons', api);
      // The chain's nodes and its API are opened together, so that what is read belongs to the same opening. A node
      // is asked first, for the chain's state as for its blocks, and the API stands behind it.
      api.node = node;
      this.rpc = api;
      this.node = markRaw(node);
      localStorage.setItem(`endpoint-${this.chainName}`, JSON.stringify(endpoint));
    },
    async setCurrent(name: string) {
      // Ensure chains are loaded due to asynchronous calls.
      if (this.dashboard.length === 0) {
        await this.dashboard.initial();
      }

      // Find the case-sensitive name for the chainName, else simply use the parameter-value.
      const caseSensitiveName =
        Object.keys(this.dashboard.chains).find((x) => x.toLowerCase() === name.toLowerCase()) || name;

      // Update chainName if needed
      if (caseSensitiveName !== this.chainName) {
        this.chainName = caseSensitiveName;
      }
    },
    supportModule(mod: string) {
      return !this.current?.features || this.current.features.includes(mod);
    },
  },
});
