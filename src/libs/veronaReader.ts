import { read } from './verona.ts';
import { activity, type Row, type Activity } from './veronaActivity.ts';

type Window = {
  first: number;
  last: number;
  start: string;
  end: string;
  before: string;
  rows: Activity[];
  legacy: boolean;
  partial: boolean;
  gaps: boolean;
};
export async function snapshot(days: number, signal: AbortSignal): Promise<Window> {
  const reply = await read(
    '/graphql',
    signal,
    '{archive(limit:100){chainId firstHeight lastHeight coverage{startHeight endHeight} nextAfter} block{height time}}'
  );
  const { archive, block } = reply.data || {};
  if (
    reply.errors?.length ||
    archive?.chainId !== 'xion-mainnet-1' ||
    !Number.isSafeInteger(archive.firstHeight) ||
    !Number.isSafeInteger(archive.lastHeight) ||
    block?.height !== archive.lastHeight
  )
    throw Error('No matching Verona archive');
  const end = new Date(block.time).toISOString();
  const start = new Date(Date.parse(end) - days * 86400000).toISOString();
  const first = archive.firstHeight,
    last = archive.lastHeight;
  const anchor = await read('/graphql', signal, '{block(height:' + first + '){time}}');
  const gaps = archive.nextAfter != null || archive.coverage.length !== 1;
  const partial = !(Date.parse(anchor.data?.block?.time) <= Date.parse(start)) || gaps;
  return { first, last, start, end, before: '', rows: [], legacy: false, partial, gaps };
}

// Freeze both the height and the cursor. A moving tip must never duplicate a charged fee.
export async function extend(current: Window, signal: AbortSignal, pages = 10): Promise<Window> {
  let { before, legacy } = current;
  const rows = [...current.rows];
  for (let page = 0; page < pages; page++) {
    const cursor = before ? ',before:' + JSON.stringify(before) : '';
    const query = (field: string) =>
      '{archive{chainId} transactionHistory(limit:100,minHeight:' +
      current.first +
      ',maxHeight:' +
      current.last +
      ',from:"' +
      current.start +
      '"' +
      cursor +
      '){next items{height index hash code blockTime ' +
      field +
      '}}}';
    let reply = await read('/graphql', signal, query(legacy ? 'result' : 'veronaEvents'));
    if (
      !legacy &&
      reply.errors?.some((e: { message: string }) => e.message.includes('Cannot query field "veronaEvents"'))
    ) {
      legacy = true;
      reply = await read('/graphql', signal, query('result'));
    }
    const history = reply.data?.transactionHistory;
    if (
      reply.errors?.length ||
      reply.data?.archive?.chainId !== 'xion-mainnet-1' ||
      !Array.isArray(history?.items)
    )
      throw Error('Archive page unavailable');
    for (const row of history.items as Row[]) {
      if (row.height > current.last || row.height < current.first) throw Error('Archive height outside window');
      rows.push(activity(row));
    }
    if (!history.next) {
      before = '';
      break;
    }
    if (!/^\d+:\d+$/.test(history.next) || history.next === before) throw Error('Invalid history cursor');
    before = history.next;
  }
  return { ...current, before, legacy, rows };
}

export async function lcd(endpoint: string, path: string, signal: AbortSignal) {
  const r = await fetch(endpoint + path, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    credentials: 'omit',
  });
  if (!r.ok) throw Error('Chain API unavailable');
  return r.json();
}

export function units(amount: bigint) {
  const part = (amount % 1000000n).toString().padStart(6, '0').replace(/0+$/, '');
  return (amount / 1000000n).toLocaleString('en-US') + (part ? '.' + part : '');
}
export function short(addr: string) {
  return addr ? addr.slice(0, 10) + '…' + addr.slice(-6) : '—';
}
