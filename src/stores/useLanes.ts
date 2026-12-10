import { defineStore } from 'pinia';
import { get } from '@/libs/http';
import { isCommit } from '@/libs/misc';
import { LANES, type Lane } from '@/libs/lanes';
import type { ChainConfig } from '@/types/chaindata';
import type { Block } from '@/types';
import { useBaseStore } from './useBaseStore';
import { useBlockchain } from './useBlockchain';
import { useDashboard } from './useDashboard';

const REFRESH_INTERVAL = 6000;

// What the last poll of a lane's API returned. `failed` is set when the answer did not carry a block.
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

let timer: ReturnType<typeof setInterval> | null = null;

// The head of every lane, for the lane rail, the lane switcher and the lineage page. The current chain is read
// from the block the app already polls; the others are polled here, once per interval.
export const useLanes = defineStore('lanes', {
  state: () => {
    return {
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
  },
  actions: {
    async refresh() {
      if (document.hidden) return;
      const chains = useDashboard().chains;
      const base = useBaseStore();
      const blockchain = useBlockchain();

      await Promise.all(
        LANES.filter((lane) => chains[lane.chainName]).map(async (lane) => {
          const current = blockchain.chainName === lane.chainName;
          const endpoint = current
            ? blockchain.endpoint?.address
            : chains[lane.chainName]?.endpoints?.rest?.[0]?.address;
          try {
            let block = null as Block | null;
            if (current && base.connected) {
              block = base.latest;
            } else {
              if (!endpoint) throw new Error('no endpoint');
              block = await get(`${endpoint}/cosmos/base/tendermint/v1beta1/blocks/latest`);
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
            if (!this.releases[lane.chainName] && endpoint) await this.readRelease(lane.chainName, endpoint);
          } catch (error) {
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
    // The node info is one small document. It is read once, the first time a lane answers.
    async readRelease(chainName: string, endpoint: string) {
      try {
        const info = await get(`${endpoint}/cosmos/base/tendermint/v1beta1/node_info`);
        const app = info?.application_version;
        if (!app?.version) return;
        this.releases[chainName] = {
          version: app.version,
          commit: app.git_commit || '',
          sdk: app.cosmos_sdk_version || '',
          comet: info?.default_node_info?.version || '',
        };
      } catch (error) {
        // The lane's release stays unknown; the pages show a dash for it.
      }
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
