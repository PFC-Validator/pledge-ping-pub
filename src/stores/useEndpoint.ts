import { defineStore } from 'pinia';
import { useBaseStore } from './useBaseStore';
import { useBlockchain } from './useBlockchain';
import type { Endpoint } from '@/types/chaindata';

const TICK = 1000;
// How long a lane may stay silent before the shell says so, and how long an endpoint is given before the lane's
// next one is tried. The grace outlasts the next reading of the latest block: one request can miss while the node
// is fine.
const PATIENCE = 4000;
const GRACE = 8000;
// How often the API in use is asked whether it answers, and how long it is given to.
const ASKING = 6000;
const ANSWER_IN = 8000;

// What the explorer is doing about an endpoint that does not answer.
export type EndpointStatus = 'ok' | 'trying' | 'exhausted';

let timer: ReturnType<typeof setInterval> | null = null;
// The endpoints tried since the lane stopped answering, and when it was last heard from.
let tried: string[] = [];
let since = 0;
let moving = false;
// When the API in use was last asked whether it answers, and whether an asking is out.
let asked = 0;
let asking = false;

// A lane is read from one of its API endpoints, and on a first visit the endpoint is picked at random. When the
// one in use stops answering, the explorer moves to the lane's next endpoint and loads every store again from
// there. Each endpoint gets one try per outage. Once all of them have stayed silent the lane is left on the last
// one, and the rail offers the endpoints by hand.
//
// A lane is heard from in two ways. Its node says it is there each time it gives the latest block, and its API
// each time it is asked for one small thing. The node's are tried in turn by the node client itself (libs/node.ts);
// the API's are what is changed here.
export const useEndpoint = defineStore('endpoint', {
  state: () => {
    return {
      status: 'ok' as EndpointStatus,
      // True once the lane has been silent for longer than the shell waits before saying so.
      silent: false,
      // True when the API in use did not answer the last time it was asked.
      apiOut: false,
    };
  },
  actions: {
    // Called once a chain, or one of its endpoints, has been opened: everything is counted again from there.
    opened() {
      tried = [useBlockchain().endpoint?.address || ''];
      since = 0;
      asked = 0;
      this.status = 'ok';
      this.silent = false;
      this.apiOut = false;
    },
    // Reads the lane from another endpoint by hand. Every store is emptied and loaded again from it.
    async choose(item: Endpoint) {
      const blockchain = useBlockchain();
      await blockchain.setRestEndpoint(item);
      // Counted as being asked from here, and not as having stayed silent for as long as the last one did.
      this.opened();
      await blockchain.initial();
    },
    // Asks the API in use for one small thing, now and then. The latest block is read from the lane's node, so
    // nothing else would say whether the API answers until a page asked it for something.
    async ask() {
      const blockchain = useBlockchain();
      const client = blockchain.rpc;
      if (!client || asking || Date.now() - asked < ASKING) return;
      asked = Date.now();
      asking = true;
      try {
        // An API that says nothing for a while is taken as one that is silent, and is not waited on.
        await Promise.race([
          client.ping(),
          new Promise<never>((_, refuse) => setTimeout(() => refuse(new Error('The API did not answer in time')), ANSWER_IN)),
        ]);
        if (client === blockchain.rpc) this.apiOut = false;
      } catch (error) {
        if (client === blockchain.rpc) this.apiOut = true;
      } finally {
        asking = false;
      }
    },
    async check() {
      if (document.hidden) return;
      const blockchain = useBlockchain();
      const base = useBaseStore();
      const address = blockchain.endpoint?.address || '';
      await this.ask();
      if (base.connected && !this.apiOut) {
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

      // An API that is not answering is changed for the lane's next one. A node that is not answering is left to
      // the node client, which asks the lane's nodes in turn: there is nothing to change here for it.
      const rest = blockchain.current?.endpoints?.rest || [];
      const next = this.apiOut ? rest.find((item) => !tried.includes(item.address)) : undefined;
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
