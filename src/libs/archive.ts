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

export type FlowDirection = 'in' | 'out';

export interface FlowTotal {
  group: string;
  denom: string;
  amount: string;
  transfer_count: number;
}

export interface FlowMonth {
  month: string;
  denom: string;
}

export interface FlowTransfer {
  hash: string;
  transfer_index: number;
  block_time: string;
  amount: string;
  denom: string;
}

export interface VoteSubmission {
  key: string;
  voter: string;
  option: string;
  time: string;
  hash: string;
}

interface VoteMessage {
  '@type'?: string;
  proposal_id?: string;
  voter?: string;
  option?: number | string;
}

const simpleVote = new Set(['/cosmos.gov.v1.MsgVote', '/cosmos.gov.v1beta1.MsgVote']);
const voteOptions: Record<string, string> = {
  '1': 'Yes', '2': 'Abstain', '3': 'No', '4': 'No with veto',
  VOTE_OPTION_YES: 'Yes', VOTE_OPTION_ABSTAIN: 'Abstain', VOTE_OPTION_NO: 'No',
  VOTE_OPTION_NO_WITH_VETO: 'No with veto',
};

function flowQuery(address: string, direction: FlowDirection, height: number, selection?: FlowMonth) {
  if (!archiveAddress(address) || !heightOK(height)) throw new Error('Invalid transfer query');
  const query = new URLSearchParams({ address, direction, max_height: String(height) });
  if (selection) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(selection.month)) throw new Error('Invalid month');
    const from = selection.month + '-01T00:00:00Z';
    const until = new Date(from);
    until.setUTCMonth(until.getUTCMonth() + 1);
    query.set('from', from);
    query.set('until', until.toISOString().replace('.000Z', 'Z'));
    query.set('denom', selection.denom);
  }
  return query;
}

function pageOf<T>(rows: T[], next: string, previous: string) {
  if (!Array.isArray(rows) || typeof next !== 'string' || (next && next === previous)) {
    throw new Error('Invalid archive page');
  }
  return { rows, next };
}

const hashPattern = /^[a-fA-F0-9]{64}$/;
const cursorPattern = /^[1-9][0-9]{0,18}:[0-9]{1,10}$/;
const heightOK = (n: number) => Number.isSafeInteger(n) && n > 0;
export const archiveAddress = (address: string) => /^terra1[a-z0-9]{38,58}$/.test(address);

async function request<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, {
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
export type ArchiveSource = 'current' | 'legacy';
export function archiveFor(edition: string, chain: string, source: ArchiveSource = 'current') {
  const phoenix = edition === 'phoenix' && chain === 'terra';
  const pledge = edition === 'pledge' && ['pledge-1', 'pledge-2', 'pledge-3'].includes(chain);
  if (!phoenix && !pledge) return null;
  if (source !== 'current' && !(phoenix && source === 'legacy')) return null;
  const chainID = phoenix ? 'phoenix-1' : 'pledgeway-rehearsal-1';
  const prefix = source === 'legacy' ? '/archive/legacy/'
    : pledge && chain !== 'pledge-1' ? `/archive/${chain}/` : '/archive/';
  const read = <T>(path: string, signal: AbortSignal) => request<T>(prefix + path, signal);
  return {
    async coverage(signal: AbortSignal) {
      const data = await read<{ ranges: HeightRange[] }>('coverage', signal);
      if (!Array.isArray(data.ranges) || !data.ranges.every((r, i, all) =>
        heightOK(r.start_height) && heightOK(r.end_height) && r.start_height <= r.end_height &&
        (!i || r.start_height > all[i - 1].end_height))) throw new Error('Invalid archive coverage');
      return data.ranges;
    },
    async flowTotals(address: string, direction: FlowDirection, height: number, selection: FlowMonth | undefined, after: string, signal: AbortSignal) {
      const query = flowQuery(address, direction, height, selection);
      query.set('group_by', selection ? 'counterparty' : 'month');
      query.set('limit', '25');
      if (after) query.set('after', after);
      const data = await read<{ totals: FlowTotal[]; next: string }>(`transfer-totals?${query}`, signal);
      if (!data.totals.every(row => typeof row.group === 'string' && typeof row.denom === 'string' &&
        typeof row.amount === 'string' && /^\d+$/.test(row.amount) && Number.isSafeInteger(row.transfer_count))) {
        throw new Error('Invalid transfer totals');
      }
      return pageOf(data.totals, data.next, after);
    },
    async transfers(address: string, direction: FlowDirection, height: number, selection: FlowMonth, partner: string, before: string, signal: AbortSignal) {
      const query = flowQuery(address, direction, height, selection);
      query.set('counterparty', partner);
      query.set('limit', '25');
      if (before) query.set('before', before);
      const data = await read<{ transfers: FlowTransfer[]; next: string }>(`transfers?${query}`, signal);
      if (!data.transfers.every(row => hashPattern.test(row.hash) && row.denom === selection.denom &&
        typeof row.amount === 'string' && /^\d+$/.test(row.amount))) throw new Error('Invalid transfers');
      return pageOf(data.transfers, data.next, before);
    },
    async votes(proposal: string, voter: string, before: string, signal: AbortSignal) {
      if (!/^[1-9]\d{0,19}$/.test(proposal) || (voter && !archiveAddress(voter))) throw new Error('Invalid vote search');
      const query = new URLSearchParams({ proposal_id: proposal, status: 'success', expand: 'messages', limit: '25' });
      if (voter) query.set('address', voter);
      if (before) query.set('before', before);
      const data = await read<{ transactions: { hash: string; block_time: string; messages: VoteMessage[] }[]; next: string }>(`transactions?${query}`, signal);
      const rows: VoteSubmission[] = [];
      for (const tx of data.transactions) {
        if (!hashPattern.test(tx.hash) || !Array.isArray(tx.messages)) throw new Error('Invalid vote transaction');
        // Within a transaction the last submitted message is the newest.
        for (let i = tx.messages.length - 1; i >= 0; i--) {
          const msg = tx.messages[i];
          if (!msg || !simpleVote.has(msg['@type'] || '') || String(msg.proposal_id) !== proposal ||
            !msg.voter || (voter && voter !== msg.voter)) continue;
          rows.push({ key: tx.hash + ':' + i, hash: tx.hash, time: tx.block_time, voter: msg.voter,
            option: voteOptions[String(msg.option)] || String(msg.option ?? 'Unknown') });
        }
      }
      return pageOf(rows, data.next, before);
    },
    async senderCalls(contract: string, sender: string, before: string, signal: AbortSignal) {
      if (!archiveAddress(contract) || !archiveAddress(sender)) throw new Error('Invalid caller search');
      const query = new URLSearchParams({ address: sender, role: 'sender', contract, status: 'success', expand: 'messages', limit: '25' });
      if (before) query.set('before', before);
      type Call = { '@type'?: string; contract?: string; sender?: string };
      const data = await read<{ transactions: { hash: string; block_time: string; messages: Call[] }[]; next: string }>(
        `transactions?${query}`, signal);
      const matching = data.transactions.filter(tx => {
        if (!hashPattern.test(tx.hash) || !Array.isArray(tx.messages)) throw new Error('Invalid contract transaction');
        // An address can send one message in a transaction while another address calls this contract.
        return tx.messages.some(msg => msg?.['@type'] === '/cosmwasm.wasm.v1.MsgExecuteContract' &&
          msg.contract === contract && msg.sender === sender);
      });
      return pageOf(matching.map(tx => ({ hash: tx.hash, time: tx.block_time })), data.next, before);
    },
    async adoption(contract: string, signal: AbortSignal) {
      if (!archiveAddress(contract)) throw new Error('Invalid contract');
      const data = await read<{ contract: string; unique_senders: number; cohorts: { month: string; senders: number }[] }>(
        `contract-cohorts?contract=${contract}`, signal);
      if (data.contract !== contract || !Number.isSafeInteger(data.unique_senders) || data.unique_senders < 0 ||
        !Array.isArray(data.cohorts) || !data.cohorts.every(row =>
          /^\d{4}-(0[1-9]|1[0-2])$/.test(row.month) && Number.isSafeInteger(row.senders) && row.senders >= 0) ||
        data.cohorts.reduce((sum, row) => sum + row.senders, 0) !== data.unique_senders) throw new Error('Invalid contract cohorts');
      return data;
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
