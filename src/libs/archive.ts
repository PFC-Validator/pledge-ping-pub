import type { NodeTx } from './node';
import type { NodeEvent } from './rpc';
import type { Block } from '@/types';

export interface HeightRange {
  start_height: number;
  end_height: number;
}

export interface Activity {
  hash: string;
  height: number;
  tx_index: number;
  block_time: string;
  result_code: number;
  roles: string[];
}

export interface HistoryPage {
  transactions: Activity[];
  next: string;
}

interface Transaction extends Omit<Activity, 'roles'> {
  raw_tx: string;
  result: NodeTx['tx_result'];
  gas_used: number;
  gas_wanted: number;
}

export interface Results {
  txs_results?: { gas_used?: string | number; gas_wanted?: string | number; code?: string | number }[];
  begin_block_events?: NodeEvent[];
  end_block_events?: NodeEvent[];
  finalize_block_events?: NodeEvent[];
}

interface ArchivedBlock {
  height: number;
  hash: string;
  header: Block['block']['header'];
  txs: string[];
  last_commit: Block['block']['last_commit'];
  block_results: Results;
}

const hashPattern = /^[a-fA-F0-9]{64}$/;
const cursorPattern = /^[1-9][0-9]{0,18}:[0-9]{1,10}$/;
const heightOK = (n: number) => Number.isSafeInteger(n) && n > 0;
export const archiveAddress = (address: string) => /^terra1[a-z0-9]{38,58}$/.test(address);

async function read<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(`/archive/${path}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(6500)]),
    credentials: 'omit',
    redirect: 'error',
  });
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Archive unavailable');
  }
  return response.json();
}

// The rehearsal lanes share a chain ID. Only the exact route in its own edition is eligible.
export function archiveFor(edition: string, chain: string) {
  const chainID = edition === 'phoenix' && chain === 'terra' ? 'phoenix-1'
    : edition === 'pledge' && chain === 'pledge-1' ? 'pledgeway-rehearsal-1' : null;
  if (!chainID) return null;
  return {
    async coverage(signal: AbortSignal) {
      const data = await read<{ ranges: HeightRange[] }>('coverage', signal);
      if (!Array.isArray(data.ranges) || !data.ranges.every((r, i, all) =>
        heightOK(r.start_height) && heightOK(r.end_height) && r.start_height <= r.end_height &&
        (!i || r.start_height > all[i - 1].end_height))) throw new Error('Invalid archive coverage');
      return data.ranges;
    },
    async history(address: string, before: string, signal: AbortSignal) {
      if (!archiveAddress(address) || (before && !cursorPattern.test(before))) throw new Error('Invalid archive search');
      const query = new URLSearchParams({ address, limit: '10' });
      if (before) query.set('before', before);
      const page = await read<HistoryPage>(`transactions?${query}`, signal);
      if (!Array.isArray(page.transactions) || page.transactions.length > 10 ||
        !page.transactions.every(t => hashPattern.test(t.hash) && heightOK(t.height) && Array.isArray(t.roles)) ||
        (page.next !== '' && !cursorPattern.test(page.next))) throw new Error('Invalid archive history');
      return page;
    },
    async transaction(hash: string, signal: AbortSignal) {
      if (!hashPattern.test(hash)) throw new Error('Invalid hash');
      const t = await read<Transaction>(`transactions/${hash}`, signal);
      if (t.hash !== hash.toUpperCase() || !heightOK(t.height) || !t.raw_tx) throw new Error('Unexpected transaction');
      const item: NodeTx = {
        hash: t.hash, height: String(t.height), tx: t.raw_tx,
        tx_result: { ...t.result, code: t.result_code, gas_used: t.gas_used, gas_wanted: t.gas_wanted },
      };
      return { item, time: t.block_time };
    },
    async block(height: number, signal: AbortSignal) {
      if (!heightOK(height)) throw new Error('Invalid height');
      const b = await read<ArchivedBlock>(`blocks/${height}`, signal);
      // An older API may omit transaction bytes. Never present that as an empty block.
      if (b.height !== height || Number(b.header.height) !== height || b.header.chain_id !== chainID ||
        !hashPattern.test(b.hash) || !Array.isArray(b.txs) || b.txs.length !== (b.block_results.txs_results?.length ?? 0)) {
        throw new Error('Incomplete archive block');
      }
      return {
        raw: { block_id: { hash: b.hash }, block: { header: b.header, data: { txs: b.txs }, last_commit: b.last_commit } },
        results: b.block_results,
      };
    },
  };
}
