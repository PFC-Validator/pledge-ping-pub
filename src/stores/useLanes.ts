import { defineStore } from 'pinia';
import { get } from '@/libs/http';
import { nodeOf, nodesOf } from '@/libs/node';
import { isCommit } from '@/libs/misc';
import { LANES, laneOf, railTabs, type Lane, type RailTab } from '@/libs/lanes';
import type { ChainConfig } from '@/types/chaindata';
import type { Block } from '@/types';
import { useBaseStore } from './useBaseStore';
import { useBlockchain } from './useBlockchain';
import { useDashboard } from './useDashboard';

const REFRESH_INTERVAL = 6000;

// What the last poll of a lane returned, from its node where it names one and from its API otherwise. `failed` is
// set when the answer did not carry a block.
export interface LaneReading {
  height: string;
  time: string;
  appHash: string;
  chainId: string;
  // Validators that signed the block, and the size of the active set at that height.
  signed: string[];
  activeSet: number;
  // Mean time between the last two polled blocks, in milliseconds. Zero until two were seen.
  blockMs: number;
  failed: boolean;
}

// The software a lane runs, read once from its node info.
export interface LaneRelease {
  version: string;
  commit: string;
  sdk: string;
  comet: string;
}

export interface LaneView extends Lane {
  chain?: ChainConfig;
  reading?: LaneReading;
  release?: LaneRelease;
  // The lane answered the last poll with a block.
  live: boolean;
}

// A tab of the rail, with how its chain is doing.
export interface RailTabView extends RailTab {
  reading?: LaneReading;
  // True for a lane that was announced before it has endpoints.
  staged?: boolean;
  // The chain answered the last poll with a block.
  live: boolean;
}

let timer: ReturnType<typeof setInterval> | null = null;

// The head of every chain the rail lists, for the lane rail, the lane switcher and the lineage page. The
// current chain is read from the block the app already polls; the others are polled here, once per interval.
export const useLanes = defineStore('lanes', {
  state: () => {
    return {
      refreshing: false,
      overview: false,
      retries: {} as Record<string, { delay: number; after: number }>,
      readings: {} as Record<string, LaneReading>,
      releases: {} as Record<string, LaneRelease>,
    };
  },
  getters: {
    lanes(state): LaneView[] {
      const chains = useDashboard().chains;
      return LANES.filter((lane) => chains[lane.chainName]).map((lane) => {
        const reading = state.readings[lane.chainName];
        return {
          ...lane,
          chain: chains[lane.chainName],
          reading,
          release: state.releases[lane.chainName],
          live: !!reading && !reading.failed,
        };
      });
    },
    liveCount(): number {
      return this.lanes.filter((lane) => lane.live).length;
    },
    // The rail's tabs, each with how its chain is doing. A lane's own view above is richer, and only a lane has one.
    tabs(state): RailTabView[] {
      return railTabs(useDashboard().chains).map((tab) => {
        const reading = state.readings[tab.chainName];
        return { ...tab, staged: laneOf(tab.chainName)?.staged, reading, live: !!reading && !reading.failed };
      });
    },
  },
  actions: {
    async refresh(manual = false) {
      if (document.hidden || this.refreshing) return;
      this.refreshing = true;
      try {
        await this.readLanes(manual);
      } finally {
        this.refreshing = false;
      }
    },
    async readLanes(manual = false) {
      const chains = useDashboard().chains;
      const base = useBaseStore();
      const blockchain = useBlockchain();

      await Promise.all(
        railTabs(chains).map(async (tab) => {
          const lane = { chainName: tab.chainName };
          const current = !this.overview && blockchain.chainName === lane.chainName;
          const retry = this.retries[tab.chainName];
          if (!current && !manual && retry && Date.now() < retry.after) return;
          const endpoint = current
            ? blockchain.endpoint?.address
            : chains[lane.chainName]?.endpoints?.rest?.[0]?.address;
          try {
            let block = null as Block | null;
            if (current && base.connected) {
              block = base.latest;
            } else {
              // The lane's latest block is read from one of its nodes where it names one, and from its API where
              // none answers or none is named.
              if (nodesOf(chains[lane.chainName]).length) {
                block = await nodeOf(lane.chainName, chains[lane.chainName]).block().catch(() => null);
              }
              if (!block) {
                if (!endpoint) throw new Error('no endpoint');
                block = await get(`${endpoint}/cosmos/base/tendermint/v1beta1/blocks/latest`);
              }
            }
            const header = block?.block?.header;
            // A malformed 200 would otherwise be stored as a reading. See useBaseStore.fetchLatest.
            if (!header?.height || !header?.chain_id) throw new Error('malformed blocks/latest payload');
            const signatures = block?.block?.last_commit?.signatures || [];
            // A validator absent from the list did not sign. See isCommit for how a signature is told apart.
            const signed = signatures
              .filter((signature) => isCommit(signature.block_id_flag))
              .map((signature) => signature.validator_address);
            const previous = this.readings[lane.chainName];
            const rose = previous?.height && Number(header.height) > Number(previous.height);
            const blockMs =
              rose && previous
                ? (Date.parse(header.time) - Date.parse(previous.time)) / (Number(header.height) - Number(previous.height))
                : previous?.blockMs || 0;
            this.readings[lane.chainName] = {
              height: header.height,
              time: header.time,
              appHash: header.app_hash || '',
              chainId: header.chain_id,
              signed,
              activeSet: signatures.length,
              blockMs,
              failed: false,
            };
            delete this.retries[tab.chainName];
            if (!this.releases[lane.chainName]) await this.readRelease(lane.chainName, endpoint);
          } catch (error) {
            const delay = Math.min(60000, (retry?.delay || REFRESH_INTERVAL) * 2);
            this.retries[tab.chainName] = { delay, after: Date.now() + delay };
            this.readings[lane.chainName] = {
              height: '',
              time: '',
              appHash: '',
              chainId: '',
              signed: [],
              activeSet: 0,
              blockMs: 0,
              failed: true,
            };
          }
        }),
      );
    },
    // The software a lane runs, read once, the first time the lane answers. A node says the application's version
    // and its own; the commit, the SDK and the Go version are said by its API alone, which is asked for them where
    // one is named.
    async readRelease(chainName: string, endpoint?: string) {
      const release = { version: '', commit: '', sdk: '', comet: '' };
      const node = nodeOf(chainName, useDashboard().chains[chainName]);
      const [info, status] = await Promise.all([
        node.call<{ response?: { version?: string } }>('abci_info').catch(() => null),
        node.call<{ node_info?: { version?: string } }>('status').catch(() => null),
      ]);
      release.version = info?.response?.version || '';
      release.comet = status?.node_info?.version || '';
      if (endpoint) {
        try {
          const fromApi = await get(`${endpoint}/cosmos/base/tendermint/v1beta1/node_info`);
          const app = fromApi?.application_version;
          // An API's version is that of the binary that serves it, which is the node's where both are of one release.
          release.version = release.version || app?.version || '';
          release.commit = app?.git_commit || '';
          release.sdk = app?.cosmos_sdk_version || '';
          release.comet = release.comet || fromApi?.default_node_info?.version || '';
        } catch (error) {
          // What the API alone says stays unknown; the pages show a dash for it.
        }
      }
      if (release.version) this.releases[chainName] = release;
    },
    start() {
      if (timer !== null) return;
      this.refresh();
      timer = setInterval(() => this.refresh(), REFRESH_INTERVAL);
    },
    stop() {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    },
  },
});
