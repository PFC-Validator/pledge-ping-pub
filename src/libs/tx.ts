import { fromBase64 } from '@cosmjs/encoding';
import { decodeTxRaw, type DecodedTxRaw } from '@cosmjs/proto-signing';
import { useFormatter } from '@/stores';
import { clock, int } from '@/libs/format';
import { fields } from '@/libs/proto';
import type { Found, NodeTx } from '@/libs/node';
import type { TxResponse } from '@/types';

// A transaction as the tables show it, whoever reports it: the API's own response, a transaction decoded out of the
// block that carried it, or one a node keeps in its index.
export interface TxRow {
  height: string;
  hash: string;
  messages: string;
  fee: string;
  // Whether the transaction succeeded. Null when the source does not say.
  ok: boolean | null;
  time?: string;
}

export function rowOfResponse(response: TxResponse): TxRow {
  const format = useFormatter();
  return {
    height: response.height,
    hash: response.txhash,
    messages: summaryOf(response.tx?.body?.messages || []),
    fee: format.formatTokens(response.tx?.auth_info?.fee?.amount, true, '0,0.[00]'),
    ok: Number(response.code) === 0,
    time: response.timestamp,
  };
}

export function rowOfDecoded(height: string, hash: string, tx: DecodedTxRaw): TxRow {
  const format = useFormatter();
  return {
    height,
    hash,
    messages: summaryOf(tx.body?.messages || []),
    fee: format.formatTokens(tx.authInfo?.fee?.amount, true, '0,0.[00]'),
    ok: null,
  };
}

// What a call on a contract asks it to do, read out of the message's own bytes, which is all a node's index carries:
// the message's third field. Nothing for any other message, or where it does not say.
const CONTRACT_CALLS = ['/cosmwasm.wasm.v1.MsgExecuteContract'];
export function askedOf(message: { typeUrl?: string; value: Uint8Array }): unknown {
  if (!message.typeUrl || !CONTRACT_CALLS.includes(message.typeUrl)) return undefined;
  try {
    const asked = fields(message.value).find(([number]) => number === 3)?.[1];
    return asked instanceof Uint8Array ? JSON.parse(new TextDecoder().decode(asked)) : undefined;
  } catch (error) {
    return undefined;
  }
}

// A transaction as a node keeps it in its index. What it ended with is the node's own account, its messages are
// decoded here, and its time is the caller's to say.
export function rowOfNode(item: NodeTx, time?: string): TxRow {
  const row: TxRow = { height: item.height, hash: item.hash, messages: '', fee: '', ok: Number(item.tx_result?.code || 0) === 0, time };
  try {
    const tx = decodeTxRaw(fromBase64(item.tx));
    row.messages = summaryOf((tx.body?.messages || []).map((message) => ({ typeUrl: message.typeUrl, msg: askedOf(message) })));
    row.fee = useFormatter().formatTokens(tx.authInfo?.fee?.amount, true, '0,0.[00]');
  } catch (error) {
    // A transaction that does not decode is listed by where it is.
  }
  return row;
}

// A transaction as a search found it (libs/node.ts). A node's index does not say when a transaction was made: that
// is read from its block, so the time is the caller's. The API passes a transaction's own time on.
export function rowOfFound(found: Found, time?: string): TxRow {
  return 'node' in found ? rowOfNode(found.node, time) : rowOfResponse(found.api);
}

// What a call on a contract asks it to do: the one thing its message names, as "swap" or "provide_liquidity".
// Nothing for any other message. A message comes either as the chain's own account of it, or decoded out of the
// block that carried it, which names its type and nothing else.
type Message = Record<string, unknown> | { typeUrl?: unknown; '@type'?: unknown; msg?: unknown };

export function actionOf(message: Message): string {
  const msg = message.msg;
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return '';
  const names = Object.keys(msg);
  return names.length ? names[0] : '';
}

// What a transaction's messages do, as a table shows them: each kind once, with how many of it there are, and for
// a call on a contract what it asks the contract to do.
export function summaryOf(messages: Message[]): string {
  const count: Record<string, number> = {};
  for (const message of messages) {
    const type = String(message['@type'] || message.typeUrl || 'unknown');
    const action = actionOf(message);
    const name = `${type.substring(type.lastIndexOf('.') + 1).replace('Msg', '')}${action ? ` · ${action}` : ''}`;
    count[name] = (count[name] || 0) + 1;
  }
  return Object.entries(count)
    .map(([name, times]) => (times > 1 ? `${name}×${times}` : name))
    .join(', ');
}

// The fields of a message that say what it does: its addresses, amounts and targets, but not its type or anything
// long. Coins are named by the caller, who knows the chain's units.
export function fieldsOf(
  message: Record<string, unknown>,
  coins: (amount: { denom: string; amount: string }[]) => string,
): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  for (const [key, value] of Object.entries(message)) {
    if (key === '@type') continue;
    if (key === 'wasm_byte_code' && typeof value === 'string') {
      out.push({ label: 'Wasm', value: 'Binary upload' });
      continue;
    }
    if (Array.isArray(value) && value.length && typeof value[0] === 'object' && 'denom' in (value[0] as object)) {
      out.push({ label: key, value: coins(value as { denom: string; amount: string }[]) });
    } else if (key === 'plan' && value && typeof value === 'object') {
      const plan = value as { name?: string; height?: string; time?: string };
      out.push({
        label: 'upgrade plan',
        value: `${plan.name || ''} at height ${plan.height ? int(plan.height) : '—'}${plan.time ? `, or at ${clock(plan.time)}` : ''}`,
      });
    } else if (Array.isArray(value)) {
      if (value.length) out.push({ label: key, value: `${value.length} ${key}` });
    } else if ((typeof value === 'string' || typeof value === 'number') && String(value)) {
      out.push({ label: key, value: String(value) });
    }
  }
  return out.slice(0, 4);
}
