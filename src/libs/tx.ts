import { verifiedTxBytes } from './misc';
import { read } from './proto';
import { coinOf, liquidName } from './liquidMessages';
import { TRANSACTION } from './state';
import { useFormatter } from '@/stores';
import { clock, int } from '@/libs/format';
import type { Found, NodeTx } from '@/libs/node';
import type { Tx, TxResponse } from '@/types';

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

// Use the detail view's protobuf schema for summaries too. Scalar fields take their
// final value and repeated fragments of the fee are read as one message.
export function rowOfBytes(height: string, hash: string, bytes: Uint8Array): TxRow {
  const tx = read(TRANSACTION, bytes) as unknown as Tx;
  return {
    height,
    hash,
    messages: summaryOf(tx.body?.messages || []),
    fee: useFormatter().formatTokens(tx.auth_info?.fee?.amount, true, '0,0.[00]'),
    ok: null,
  };
}

export function rowOfNode(item: NodeTx, time?: string): TxRow {
  const ok = Number(item.tx_result?.code || 0) === 0;
  try {
    return { ...rowOfBytes(item.height, item.hash, verifiedTxBytes(item)), ok, time };
  } catch {
    return { height: item.height, hash: item.hash, messages: 'Undecoded', fee: '—', ok: null, time };
  }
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
  // Verona frequently wraps registration and fee sponsorship in separate Authz executions.
  // The nested type survives even when the local decoder cannot read its fields.
  if ((message['@type'] || message.typeUrl) === '/cosmos.authz.v1beta1.MsgExec' &&
      'msgs' in message && Array.isArray(message.msgs)) {
    return message.msgs.map(inner => {
      const type = inner?.['@type'] || inner?.typeUrl;
      if (type === '/abstractaccount.v1.MsgRegisterAccount') return 'Register abstract account';
      if (type === '/cosmos.feegrant.v1beta1.MsgGrantAllowance') return 'Grant fee allowance';
      return typeof type === 'string' ? type.split('.').pop()?.replace(/^Msg/, '') : 'Unknown';
    }).join(', ');
  }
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
    const name = `${liquidName(type) || type.substring(type.lastIndexOf('.') + 1).replace('Msg', '')}${action ? ` · ${action}` : ''}`;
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
    if (key === 'msgs' && message['@type'] === '/cosmos.authz.v1beta1.MsgExec' && actionOf(message)) continue;
    if (key === 'wasm_byte_code' && typeof value === 'string') {
      out.push({ label: 'Wasm', value: 'Binary upload' });
      continue;
    }
    // A deposit without a deadline carries a zero there.
    if (key === 'deadline_height' && value === '0') continue;
    const coin = coinOf(message['@type'], key, value);
    if (coin) {
      out.push({ label: key.replace('_', ' '), value: coins([coin]) });
    } else if (Array.isArray(value) && value.length && typeof value[0] === 'object' && 'denom' in (value[0] as object)) {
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
