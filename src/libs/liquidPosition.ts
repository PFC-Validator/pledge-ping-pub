// What an address has in Pledge v2.23's x/liquidstaking: the xLUNA it holds, and every exit it asked for.
//
// An exit waits in the open batch until the next epoch boundary, earning and cancellable. The boundary closes the
// batch: its shares are burned and its stake starts to unbond. The chain then divides the batch between its
// records a page at a time, which for a large batch takes a few blocks. When every unbonding entry has arrived the
// batch can be claimed, by anyone and at any time, and always pays the recorded address.

export type Stage = 'queued' | 'unbonding' | 'ready' | 'paid';

export interface Exit {
  batch: string;
  stage: Stage;
  shares: bigint;
  // In LUNA. Exact once the exit is ready or paid; before that it is what the exit stands for now, which a
  // slashing can still reduce and, while it is queued, rewards still raise.
  amount: bigint;
  exact: boolean;
  // When a queued exit starts to unbond.
  closes?: number;
  // When its LUNA is due.
  due?: number;
  // The batch is still being divided between its records, so this one's part is an estimate.
  dividing: boolean;
}

export interface Position {
  // xLUNA the address has on hand, and what the pool holds behind it.
  held: bigint;
  worth: bigint;
  exits: Exit[];
  // LUNA still on its way, and LUNA that can be claimed now.
  coming: bigint;
  ready: bigint;
  // Set when the module is paused: exits stop closing until it is cleared. A ready exit can still be claimed.
  paused: boolean;
}

interface PoolAnswer { backing: string; supply: string; receipt_denom: string; pause: { paused: boolean } }
interface EpochAnswer { next_boundary: string }
export interface RecordAnswer {
  batch_id: string; shares: string; principal_start: string; principal_end: string; paid: boolean; paid_amount: string;
}
export interface BatchAnswer {
  batch: { id: string; status: string; principal: string; proceeds: string; backing_at_close: string; supply_at_close: string };
  entries: { completion_time: string }[];
}
export interface PositionAnswers {
  pool: PoolAnswer;
  epoch: EpochAnswer;
  allocation: { pending: boolean; allocation?: { batch_id: string } };
  unbonding: string;
  held: string;
  records: RecordAnswer[];
  // The batch of every exit that has not been paid, by its number.
  batches: Record<string, BatchAnswer>;
}

function whole(value: unknown): bigint {
  if (typeof value !== 'string' || !/^\d{1,78}$/.test(value)) throw new Error('Invalid module amount');
  return BigInt(value);
}
const share = (amount: bigint, of: bigint, total: bigint) => (total > 0n ? (amount * of) / total : 0n);

// The chain's own span of time, "1814400s", in milliseconds.
export function spanOf(value?: string): number {
  const match = /^(\d{1,10})(?:\.\d+)?s$/.exec(value || '');
  if (!match) throw new Error('Invalid unbonding time');
  return Number(match[1]) * 1000;
}

// When an exit asked for now starts to unbond, and when its LUNA is due. A boundary the chain is late for is
// taken to be now.
export function exitTimes(boundary: number, unbonding: number, now = Date.now()) {
  const closes = Math.max(boundary, now);
  return { closes, due: closes + unbonding };
}

export function positionOf(answers: PositionAnswers, now = Date.now()): Position {
  const { pool, epoch, allocation, records, batches } = answers;
  if (pool.receipt_denom !== 'uxluna') throw new Error('Unexpected liquid staking pool');
  const backing = whole(pool.backing);
  const supply = whole(pool.supply);
  const boundary = Date.parse(epoch.next_boundary);
  if (!Number.isFinite(boundary)) throw new Error('Invalid epoch');
  const next = exitTimes(boundary, spanOf(answers.unbonding), now);

  const exits = records.map((record): Exit => {
    const shares = whole(record.shares);
    const exit = { batch: record.batch_id, shares, exact: false, dividing: false };
    if (record.paid) return { ...exit, stage: 'paid', amount: whole(record.paid_amount), exact: true };
    const found = batches[record.batch_id];
    if (!found) throw new Error('Exit batch was not returned');
    const { batch, entries } = found;
    if (batch.status === 'BATCH_STATUS_OPEN') {
      return { ...exit, stage: 'queued', amount: share(shares, backing, supply), ...next };
    }
    // Until its page is written a record has no part of the principal: what it stands for is worked out from the
    // totals the batch closed with.
    const dividing = allocation.pending && allocation.allocation?.batch_id === batch.id;
    const start = whole(record.principal_start);
    const end = whole(record.principal_end);
    const principal = dividing && end === start
      ? share(shares, whole(batch.backing_at_close), whole(batch.supply_at_close))
      : end - start;
    if (batch.status === 'BATCH_STATUS_UNBONDING') {
      const times = entries.map((entry) => Date.parse(entry.completion_time)).filter(Number.isFinite);
      return { ...exit, stage: 'unbonding', amount: principal, due: times.length ? Math.max(...times) : undefined, dividing };
    }
    if (batch.status !== 'BATCH_STATUS_CLAIMABLE') throw new Error('Unknown batch status');
    // Claims wait for the division too.
    if (dividing) return { ...exit, stage: 'unbonding', amount: principal, dividing };
    // The chain pays floor(V×end/P) − floor(V×start/P), so that a batch pays out exactly what it received.
    const total = whole(batch.principal);
    const proceeds = whole(batch.proceeds);
    return { ...exit, stage: 'ready', amount: share(proceeds, end, total) - share(proceeds, start, total), exact: true };
  });
  // The one that needs the reader first, then the rest by when their LUNA is due, then what is over.
  const rank: Record<Stage, number> = { ready: 0, unbonding: 1, queued: 2, paid: 3 };
  exits.sort((a, b) => rank[a.stage] - rank[b.stage] || (a.stage === 'paid' ? -1 : 1) * (Number(a.batch) - Number(b.batch)));
  const sum = (...stages: Stage[]) =>
    exits.reduce((total, exit) => (stages.includes(exit.stage) ? total + exit.amount : total), 0n);
  const held = whole(answers.held);
  return {
    held,
    worth: share(held, backing, supply),
    exits,
    coming: sum('queued', 'unbonding'),
    ready: sum('ready'),
    paused: pool.pause.paused === true,
  };
}

// What redeeming an amount of xLUNA now would pay at the pool's present rate.
export function redeemPreview(pool: { supply: bigint; backing: bigint; lock: bigint; inconsistent: boolean }, shares?: bigint) {
  if (!shares) return { error: 'Enter a positive amount with up to six decimal places.' };
  if (pool.inconsistent) return { error: 'Pool backing and supply need reconciliation.' };
  if (!pool.supply) return { error: 'The pool has not issued any xLUNA yet.' };
  // The first deposit locked these for good.
  if (shares > pool.supply - pool.lock) return { error: 'This is more xLUNA than can be redeemed from the pool.' };
  const amount = share(shares, pool.backing, pool.supply);
  return amount ? { shares, amount } : { error: 'This amount would round down to zero LUNA.' };
}

const MODULE = '/phoenix/liquidstaking/v1/';

export async function loadPosition(endpoint: string, address: string, signal: AbortSignal): Promise<Position> {
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  const get = async (path: string) => {
    const response = await fetch(endpoint + path, { signal: timeout, credentials: 'omit', cache: 'no-store' });
    if (!response.ok) throw new Error('Liquid staking query failed');
    return response.json();
  };
  const everyRecord = async () => {
    const records: RecordAnswer[] = [];
    let key = '';
    for (let page = 0; page < 20; page++) {
      const answer = await get(
        `${MODULE}redemptions/${address}?pagination.limit=100${key ? `&pagination.key=${encodeURIComponent(key)}` : ''}`,
      );
      if (!Array.isArray(answer.records)) throw new Error('Exits were not returned');
      records.push(...answer.records);
      key = answer.pagination?.next_key || '';
      if (!key) return records;
    }
    throw new Error('Too many exits to read');
  };
  const [pool, epoch, allocation, staking, balance, records] = await Promise.all([
    get(MODULE + 'pool'),
    get(MODULE + 'epoch'),
    get(MODULE + 'allocation'),
    get('/cosmos/staking/v1beta1/params'),
    get(`/cosmos/bank/v1beta1/balances/${address}/by_denom?denom=uxluna`),
    everyRecord(),
  ]);
  const batches: Record<string, BatchAnswer> = {};
  const open = [...new Set(records.filter((record) => !record.paid).map((record) => record.batch_id))];
  for (let at = 0; at < open.length; at += 6) {
    await Promise.all(open.slice(at, at + 6).map(async (id) => {
      if (!/^\d+$/.test(id)) throw new Error('Invalid batch');
      batches[id] = await get(`${MODULE}batches/${id}`);
    }));
  }
  return positionOf({
    pool,
    epoch: epoch.epoch,
    allocation,
    unbonding: staking.params?.unbonding_time,
    held: balance.balance?.amount || '0',
    records,
    batches,
  });
}
