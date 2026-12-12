import { fromBase64, fromHex, toBase64, toBech32, toHex } from '@cosmjs/encoding';
import type { Block, TendermintValidator, TxResponse } from '@/types';
import { nodeCall, type NodeEvent } from './rpc';

// A chain's nodes, read over their RPC. The API stands between a browser and its node for everything it serves; for
// blocks, transactions and the modules' state it only passes on what the node says. These are read from the node
// itself, and put in the shape the pages read the API's answers in.
//
// A node is asked first. Where none of the chain's nodes answers a browser, the API is asked for the same, which it
// passes on from its own node.
//
// What is left to the API alone is what only it serves: the commit, the SDK and the Go version of the application's
// build; the contracts' state, which this chain's module keeps in a JSON of its own; and the few staking queries
// this chain's node does not answer. A transaction with a message of a kind libs/state.ts does not name is asked of
// it too, where it answers.

// How many validators a node is asked for at once, and how many transactions.
const VALIDATORS = 100;
const TRANSACTIONS = 25;

// The names the pages know a commit entry's flag by. A node gives its number: 1 is no answer in time, 2 a signature
// for the block, and 3 a vote for nothing.
const FLAGS: Record<number, string> = {
  0: 'BLOCK_ID_FLAG_UNKNOWN',
  1: 'BLOCK_ID_FLAG_ABSENT',
  2: 'BLOCK_ID_FLAG_COMMIT',
  3: 'BLOCK_ID_FLAG_NIL',
};

// The type of a validator's key as the pages name it, by what a node calls it.
const KEYS: Record<string, string> = {
  'tendermint/PubKeyEd25519': '/cosmos.crypto.ed25519.PubKey',
  'tendermint/PubKeySecp256k1': '/cosmos.crypto.secp256k1.PubKey',
  'tendermint/PubKeyBn254': '/cosmos.crypto.bn254.PubKey',
};

// A number of bytes in hex, as a node writes a hash or an address.
const HEX = /^(?:[0-9A-Fa-f]{2})+$/;
const bytes = (value: unknown) => (typeof value === 'string' && HEX.test(value) ? toBase64(fromHex(value)) : value);
// The fields of a block that hold a hash or an address. The pages match these against addresses they work out
// from validators' keys, which are in base64, so they are put in base64 too.
const holds = (field: string) => field === 'hash' || field.endsWith('_hash') || field === 'proposer_address' || field === 'validator_address';

function asRead(field: string, value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => asRead('', item));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [name, inner] of Object.entries(value as Record<string, unknown>)) {
      if (name === 'parts') out.part_set_header = asRead(name, inner);
      else if (name === 'block_id_flag') out[name] = FLAGS[Number(inner)] ?? inner;
      else out[name] = holds(name) ? bytes(inner) : asRead(name, inner);
    }
    return out;
  }
  return value;
}

export function readBlock(result: unknown): Block {
  return asRead('', result) as Block;
}

// A transaction as a node keeps it in its index: its hash, the height that carries it, the transaction itself in
// base64, and what it ended with.
export interface NodeTx {
  hash: string;
  height: string;
  tx: string;
  tx_result?: {
    code?: number;
    codespace?: string;
    gas_wanted?: string | number;
    gas_used?: string | number;
    log?: string;
    info?: string;
    data?: string;
    events?: NodeEvent[];
  };
}

// A transaction as a search finds it: in a node's index, as its own bytes, or as the API passes it on, decoded.
export type Found = { node: NodeTx } | { api: TxResponse };

// What an API passes on from its own node, in the shape a node gives it over its RPC. A search of an API's is the
// first hundred of what its node's index holds, whatever page is asked for.
export interface Relay {
  block(height?: number | string): Promise<Block>;
  validatorset(height?: number | string): Promise<ValidatorSet>;
  txs(query: string, page: number, per: number): Promise<{ txs: TxResponse[]; total: number }>;
}

// A validator set as the pages read it: by voting power, the largest first.
export interface ValidatorSet {
  block_height: string;
  validators: TendermintValidator[];
  total: number;
}

// The set in that order. A node pages its validators by the address they are under, not by power.
export const byPower = (validators: TendermintValidator[], blockHeight: string, total: number): ValidatorSet => {
  validators.sort((a, b) => Number(b.voting_power || 0) - Number(a.voting_power || 0) || a.address.localeCompare(b.address));
  return { block_height: blockHeight, validators, total };
};

export class NodeClient {
  // The node asked last, by its place in the list, so that the one that answered is the one asked next.
  private at = 0;
  // How a node takes a query's request bytes: as base64, as most do, or as hex. Terra's nodes take hex alone, and
  // read a base64 text made of hex digits alone as hex. It is learnt from the first query, by one written so that
  // it cannot be read both ways. Nothing, until then.
  private form: 'base64' | 'hex' | '' = '';
  // The validator sets read, by height, for as long as a page takes to ask for them more than once.
  private sets = new Map<string, { at: number; set: ValidatorSet }>();
  constructor(
    // The chain the nodes belong to. A client is made for each opening of a chain, so a read that comes back after
    // another chain, or another endpoint, was opened can be told from one of the chain open now.
    readonly chain: string,
    // The chain's nodes. The first is asked first; when one does not answer, the next is, in a circle.
    readonly addresses: string[],
    // The prefix of a validator's consensus address on the chain, as "terravalcons".
    readonly consensus: string,
    // The lane's API, asked where none of the nodes answers. A lane that is only watched names none: its nodes are
    // all that is read of it.
    readonly relay?: Relay,
  ) {}

  async call<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (!this.addresses.length) throw new Error('The chain names no node for the browser');
    let refused: unknown = new Error('No node answered');
    for (let i = 0; i < this.addresses.length; i++) {
      const node = (this.at + i) % this.addresses.length;
      try {
        const result = await nodeCall<T>(this.addresses[node], method, params);
        this.at = node;
        return result;
      } catch (error) {
        refused = error;
      }
    }
    throw refused;
  }

  // The latest block, or the one at a height.
  async block(height?: number | string): Promise<Block> {
    try {
      const result = await this.call<Record<string, unknown>>('block', height ? { height: String(height) } : {});
      return readBlock(result);
    } catch (error) {
      return this.rescue((api) => api.block(height), error);
    }
  }

  // The state of the chain's modules, as a node holds it. `reads` turns the answer into what the caller reads.
  async query<T>(path: string, request: Uint8Array, reads: (bytes: Uint8Array) => T, height = 0): Promise<T> {
    if (!this.form) await this.learnForm();
    const answer = await this.call<{ response?: { code?: number | string; log?: string; value?: string; height?: string } }>('abci_query', {
      path,
      data: this.form === 'hex' ? toHex(request) : toBase64(request),
      height: String(height),
      prove: false,
    });
    const response = answer.response;
    // A query the chain refuses names why: an account it does not hold, a path it does not know.
    if (!response || Number(response.code || 0) !== 0) {
      throw new Error(response?.log || `The node did not answer the query (code ${response?.code})`);
    }
    if (height && Number(response.height) !== height) throw new Error('Unexpected query height');
    return reads(fromBase64(response.value || ''));
  }

  // Which way the nodes take a query's request bytes. The request made to learn it is nothing a chain can read, so
  // a node says only whether it could take the text at all.
  private async learnForm() {
    const unusable = toBase64(new Uint8Array([0xff, 0xff, 0xff]));
    try {
      await this.call('abci_query', { path: '/cosmos.mint.v1beta1.Query/Inflation', data: unusable, height: '0', prove: false });
      this.form = 'base64';
    } catch (error) {
      // The call itself was refused, as a node that takes hex refuses this text: an answer to the query, refused
      // or not, would have come back as one.
      if ((error as { code?: number }).code === -32602) this.form = 'hex';
      else throw error;
    }
  }

  // The API's answer, where none of the nodes gave one. Where no API is named either, the nodes' refusal stands.
  private async rescue<T>(read: (api: Relay) => Promise<T>, refused: unknown): Promise<T> {
    if (!this.relay) throw refused;
    return read(this.relay);
  }

  // When a block was made, without the block: a node gives a block's header alone, where a block carries its
  // signatures and its transactions too. Not a time, as NaN, where the node holds no such block.
  async time(height: number | string): Promise<number> {
    let when: string | undefined;
    try {
      const result = await this.call<{ block_metas?: { header?: { time?: string } }[] }>('blockchain', {
        minHeight: String(height),
        maxHeight: String(height),
      });
      when = result.block_metas?.[0]?.header?.time;
    } catch (error) {
      // Where none of the nodes answers, the API passes the whole block on, whose header says when it was made.
      when = (await this.rescue((api) => api.block(height), error))?.block?.header?.time;
    }
    return Date.parse(when || '');
  }

  // The validator set at a height, or the latest one: every validator, by voting power.
  async validatorset(height?: number | string): Promise<ValidatorSet> {
    const key = String(height || '');
    const kept = this.sets.get(key);
    if (kept && Date.now() - kept.at < 5000) return kept.set;
    let set: ValidatorSet;
    try {
      set = await this.readValidatorset(height);
    } catch (error) {
      set = await this.rescue((api) => api.validatorset(height), error);
    }
    this.sets.set(key, { at: Date.now(), set });
    return set;
  }

  // The set as the nodes give it: a page at a time, by which address a validator is under, so the pages are read
  // to the end and ordered here.
  private async readValidatorset(height?: number | string): Promise<ValidatorSet> {
    const validators: TendermintValidator[] = [];
    let blockHeight = '';
    let total = 0;
    for (let page = 1; page <= 50; page++) {
      const result = await this.call<{ block_height?: string; validators?: unknown[]; total?: string | number }>('validators', {
        ...(height ? { height: String(height) } : {}),
        page: String(page),
        per_page: String(VALIDATORS),
      });
      blockHeight = result.block_height || blockHeight;
      total = Number(result.total || 0);
      const got = result.validators || [];
      validators.push(...got.map((item) => validatorOf(item, this.consensus)));
      // A node that says there are more than it gives is not asked for the rest forever.
      if (!got.length || validators.length >= total) break;
    }
    return byPower(validators, blockHeight, total);
  }

  // The transactions a node's index holds for a query: "tx.height>=123", "tx.hash='ABC…'", or
  // "message.sender='terra…'" where the node indexes events. The newest come first, `per` to a page. Nothing, where
  // none of the nodes answered: the caller then asks the API for what it answers to the same search.
  async indexed(query: string, page = 1, per = TRANSACTIONS): Promise<{ items: NodeTx[]; total: number } | null> {
    try {
      const result = await this.call<{ txs?: NodeTx[]; total_count?: string | number }>('tx_search', {
        query,
        prove: false,
        page: String(page),
        per_page: String(per),
        order_by: 'desc',
      });
      return { items: result.txs || [], total: Number(result.total_count || 0) };
    } catch (error) {
      return null;
    }
  }

  // The same, with the API behind the nodes. Where no node answers, it is asked, which passes on the first hundred
  // of what its own node's index holds: the reading says so.
  async txs(query: string, page = 1, per = TRANSACTIONS): Promise<{ found: Found[]; total: number; relayed: boolean }> {
    const indexed = await this.indexed(query, page, per);
    if (indexed) return { found: indexed.items.map((node) => ({ node })), total: indexed.total, relayed: false };
    const passedOn = await this.rescue((api) => api.txs(query, page, per), new Error('No node answered'));
    return { found: passedOn.txs.map((api) => ({ api })), total: passedOn.total, relayed: true };
  }

  // A signed transaction, offered to a node. The node answers at once: with the hash the transaction goes by, and
  // with whether it took it. One that did not take it names why, and one that says nothing at all is not answered
  // for by the next, so each is asked in turn. A transaction is the same bytes every time it is offered, so one that
  // was taken by a node that then fell silent is known to the next by its hash.
  async broadcast(tx: Uint8Array): Promise<{ hash: string; code: number; log: string }> {
    const result = await this.call<{ hash?: string; code?: number; log?: string }>('broadcast_tx_sync', {
      tx: toBase64(tx),
    });
    return { hash: (result.hash || '').toUpperCase(), code: Number(result.code || 0), log: result.log || '' };
  }
}

// A validator as a node lists it: its address in hex, and its key by the name a node gives its type.
function validatorOf(item: unknown, consensus: string): TendermintValidator {
  const { address, pub_key, voting_power, proposer_priority } = item as {
    address: string;
    pub_key?: { type?: string; value?: string };
    voting_power: string;
    proposer_priority?: string;
  };
  let named = address;
  try {
    named = toBech32(consensus, fromHex(address));
  } catch (error) {
    // An address that is not in hex is left as the node wrote it.
  }
  const type = pub_key?.type || '';
  return {
    address: named,
    pub_key: { '@type': KEYS[type] || type, key: pub_key?.value || '' },
    voting_power,
    proposer_priority: proposer_priority || '0',
  };
}

// What a chain's file says that places its nodes and names its validators' addresses.
export interface Noded {
  endpoints?: { rpc?: { address: string }[] };
  bech32ConsensusPrefix?: string;
}

// The chain's nodes, by their addresses.
export function nodesOf(chain?: Noded): string[] {
  return (chain?.endpoints?.rpc || []).map((node) => node.address).filter((address) => !!address);
}

// A chain's client, kept from one reading to the next so that the node that answered is the one asked next. A chain
// that changes its nodes gets another client.
const clients = new Map<string, NodeClient>();
export function nodeOf(name: string, chain?: Noded): NodeClient {
  const addresses = nodesOf(chain);
  const key = `${name}|${addresses.join(',')}`;
  let client = clients.get(key);
  if (!client) {
    client = new NodeClient(name, addresses, chain?.bech32ConsensusPrefix || 'cosmosvalcons');
    clients.set(key, client);
  }
  return client;
}
