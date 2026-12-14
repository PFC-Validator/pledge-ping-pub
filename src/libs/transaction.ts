import { fromBase64, toHex } from '@cosmjs/encoding';
import type { Tx, TxResponse } from '@/types';
import type { NodeTx } from './node';
import { read } from './proto.ts';
import { verifiedTxBytes } from './misc.ts';
import { readEvents } from './rpc.ts';
import { TRANSACTION } from './state.ts';

// A transaction as a node keeps it in its index, read as an API passes one on: what it says, and what it ended
// with. Its time is the caller's to say, as an index does not keep it.
//
// A message of a kind the schemas do not name, or one that does not read as its kind says, is read as the name of
// its type alone. Only the search view can supplement such messages with an API response.

// A block's time, as an API gives the time of a transaction in it: to the second, written without the fraction.
export const stamped = (time: number): string => (Number.isFinite(time) ? new Date(Math.floor(time / 1000) * 1000).toISOString().replace('.000Z', 'Z') : '');

// Whether a message is of a kind the schemas name, and so is read as more than the name of its type; and whether
// the ones an authorization carries inside it are too.
function known(message: Record<string, unknown>): boolean {
  if (Object.keys(message).length < 2) return false;
  return ((message.msgs as Record<string, unknown>[] | null) || []).every(known);
}

// What the chain's log of a transaction says, where the chain writes each message's events into it; nothing where
// it writes none.
function logged(log: string): unknown[] {
  try {
    const written = JSON.parse(log);
    return Array.isArray(written) ? written : [];
  } catch (error) {
    return [];
  }
}

export interface Read {
  // The transaction as the API passes one on.
  response: Record<string, unknown>;
  // Whether every message in it is of a kind the schemas name.
  whole: boolean;
}

// The transaction as the node keeps it, where its bytes read as a transaction at all.
export function readTx(item: NodeTx, time: string): Read | null {
  let tx: Record<string, unknown>;
  try {
    tx = read(TRANSACTION, verifiedTxBytes(item));
  } catch (error) {
    return null;
  }
  const messages = (tx.body as { messages?: Record<string, unknown>[] } | null)?.messages || [];
  const result = item.tx_result || {};
  const log = result.log || '';
  return {
    response: {
      height: item.height,
      txhash: item.hash,
      code: Number(result.code || 0),
      codespace: result.codespace || '',
      data: result.data ? toHex(fromBase64(result.data)).toUpperCase() : '',
      raw_log: log,
      logs: logged(log),
      info: result.info || '',
      gas_wanted: String(result.gas_wanted || 0),
      gas_used: String(result.gas_used || 0),
      // The transaction once more, as an API puts a copy of it inside the answer to it.
      tx: { '@type': '/cosmos.tx.v1beta1.Tx', ...tx },
      timestamp: time,
      events: readEvents(result.events).map((event) => ({
        type: event.type,
        attributes: event.attributes.map((attribute) => ({ key: attribute.key, value: attribute.value, index: false })),
      })),
    },
    whole: messages.every(known),
  };
}

// The transaction of a response, as an API gives it beside the response: the copy the response holds, without the
// name of its type.
export function carried(response: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(response.tx as Record<string, unknown>).filter(([name]) => name !== '@type'));
}

export interface TransactionDetail {
  tx: Tx;
  tx_response: TxResponse;
  whole: boolean;
}

// An API's decoded JSON cannot establish the digest of the original bytes.
// Both archive and node details use the same local decoder, even for partial reads.
export function readTxDetail(item: NodeTx, time: string, hash: string): TransactionDetail | null {
  if (item.hash?.toUpperCase() !== hash.toUpperCase()) return null;
  const result = readTx(item, time);
  if (!result) return null;
  return {
    tx: carried(result.response) as unknown as Tx,
    tx_response: result.response as unknown as TxResponse,
    whole: result.whole,
  };
}
