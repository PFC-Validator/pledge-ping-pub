import { defineStore } from 'pinia';
import { useBaseStore } from './useBaseStore';
import { useBlockchain } from './useBlockchain';
import type { Endpoint } from '@/types/chaindata';

const TICK = 1000;
// How long a lane may stay silent before the shell says so, and how long an endpoint is given before the lane's
// next one is tried. The grace outlasts the next poll of the latest block: one request for an old block can miss
// while the endpoint is fine.
const PATIENCE = 4000;
const GRACE = 8000;

// What the explorer is doing about an endpoint that does not answer.
export type EndpointStatus = 'ok' | 'trying' | 'exhausted';

let timer: ReturnType<typeof setInterval> | null = null;
// The endpoints tried since the lane stopped answering, and when it was last heard from.
let tried: string[] = [];
let since = 0;
let moving = false;

// A lane is read from one of its API endpoints, and on a first visit the endpoint is picked at random. When the
// one in use stops answering, the explorer moves to the lane's next endpoint and loads every store again from
// there. Each endpoint gets one try per outage. Once all of them have stayed silent the lane is left on the last
// one, and the rail offers the endpoints by hand.
export const useEndpoint = defineStore('endpoint', {
  state: () => {
    return {
      status: 'ok' as EndpointStatus,
      // True once the lane has been silent for longer than the shell waits before saying so.
      silent: false,
    };
  },
  actions: {
    // Called once a chain, or one of its endpoints, has been opened: everything is counted again from there.
    opened() {
      tried = [useBlockchain().endpoint?.address || ''];
      since = 0;
      this.status = 'ok';
      this.silent = false;
    },
    // Reads the lane from another endpoint by hand. Every store is emptied and loaded again from it.
    async choose(item: Endpoint) {
      const blockchain = useBlockchain();
      await blockchain.setRestEndpoint(item);
      // Counted as being asked from here, and not as having stayed silent for as long as the last one did.
      this.opened();
      await blockchain.initial();
    },
    async check() {
      if (document.hidden) return;
      const blockchain = useBlockchain();
      const base = useBaseStore();
      const address = blockchain.endpoint?.address || '';
      if (base.connected) {
        tried = [address];
        since = 0;
        this.status = 'ok';
        this.silent = false;
        return;
      }
      if (!since) since = Date.now();
      const waited = Date.now() - since;
      this.silent = waited >= PATIENCE;
      if (waited < GRACE || moving) return;

      const rest = blockchain.current?.endpoints?.rest || [];
      const next = rest.find((item) => !tried.includes(item.address));
      if (!next) {
        this.status = 'exhausted';
        return;
      }
      tried.push(next.address);
      since = 0;
      moving = true;
      this.status = 'trying';
      try {
        await blockchain.setRestEndpoint(next);
        await blockchain.initial();
      } finally {
        moving = false;
      }
    },
    start() {
      if (timer !== null) return;
      timer = setInterval(() => void this.check(), TICK);
    },
    stop() {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    },
  },
});
