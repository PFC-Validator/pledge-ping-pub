import type { DecodedTxRaw } from '@cosmjs/proto-signing';
import { useFormatter } from '@/stores';
import { clock, int } from '@/libs/format';
import type { TxResponse } from '@/types';

// A transaction as the tables show it, whoever reports it: the API's own response, or a transaction decoded out of
// the block that carried it.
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
    messages: format.messages(response.tx?.body?.messages || []) || '',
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
    messages: format.messages(tx.body?.messages || []) || '',
    fee: format.formatTokens(tx.authInfo?.fee?.amount, true, '0,0.[00]'),
    ok: null,
  };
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
