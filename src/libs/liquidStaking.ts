// Pledge v2.23 x/liquidstaking. Both bank denoms use six decimal places.
const unit = 1_000_000n;
export function units(value: string) {
  if (!/^\d{1,24}(?:\.\d{0,6})?$/.test(value)) return;
  const [whole, part = ''] = value.split('.');
  return BigInt(whole) * unit + BigInt(part.padEnd(6, '0'));
}

export function display(amount: bigint) {
  const fraction = String(amount % unit)
    .padStart(6, '0')
    .replace(/0+$/, '');
  return (
    (amount / unit).toLocaleString('en-US') + (fraction ? '.' + fraction : '')
  );
}

function integer(value: unknown) {
  if (typeof value !== 'string' || !/^\d{1,78}$/.test(value))
    throw new Error('Invalid module amount');
  return BigInt(value);
}
function flag(value: unknown) {
  if (typeof value !== 'boolean') throw new Error('Missing module status');
  return value;
}

interface Target {
  validator: string;
  eligible: boolean;
  target: string;
  delegated: string;
  weight: string;
  reason?: string;
}
interface Snapshot {
  pool: {
    bond_denom: string;
    receipt_denom: string;
    backing: string;
    supply: string;
    pause: { paused: boolean; reason: string };
    pending_rewards: string;
    queued_shares: string;
  };
  params: {
    deposits_disabled: boolean;
    min_initial_deposit: string;
    min_locked_shares: string;
    max_epoch_mint_floor: string;
    max_epoch_mint_bps: number;
  };
  epoch: {
    number: string;
    next_boundary: string;
    supply_at_boundary: string;
    minted: string;
  };
  targets: Target[];
}

export function poolState({ pool, params, epoch, targets }: Snapshot) {
  if (
    pool.bond_denom !== 'uluna' ||
    pool.receipt_denom !== 'uxluna' ||
    !Array.isArray(targets)
  )
    throw new Error('Unexpected liquid staking pool');
  const supply = integer(pool.supply);
  const backing = integer(pool.backing);
  const paused = flag(pool.pause.paused);
  const disabled = flag(params.deposits_disabled);
  const minimum = integer(params.min_initial_deposit);
  const lock = integer(params.min_locked_shares);
  const bps = params.max_epoch_mint_bps;
  const next = Date.parse(epoch.next_boundary);
  if (
    minimum <= lock ||
    !Number.isInteger(bps) ||
    bps < 0 ||
    bps > 10000 ||
    !Number.isFinite(next)
  )
    throw new Error('Invalid pool parameters');
  const floor = integer(params.max_epoch_mint_floor);
  const bySupply = (integer(epoch.supply_at_boundary) * BigInt(bps)) / 10000n;
  const limit = bySupply > floor ? bySupply : floor;
  const remaining = limit - integer(epoch.minted);
  const rows = targets.map((t) => {
    if (!/^terravaloper1[a-z0-9]{38}$/.test(t.validator))
      throw new Error('Invalid validator');
    return {
      address: t.validator,
      eligible: flag(t.eligible),
      reason: t.reason,
      delegated: integer(t.delegated),
      target: integer(t.target),
      weight: integer(t.weight),
    };
  });
  const eligible = rows.filter((t) => t.eligible && t.weight > 0n);
  const inconsistent = (supply === 0n) !== (backing === 0n);
  const blocker = paused
    ? pool.pause.reason || 'The module is paused.'
    : disabled
      ? 'Deposits are disabled by the chain.'
      : inconsistent
        ? 'Pool backing and supply need reconciliation.'
        : !eligible.length
          ? 'No eligible validator can accept a deposit this epoch.'
          : remaining <= 0n
            ? 'The epoch mint limit has been reached.'
            : '';
  return {
    supply,
    backing,
    minimum,
    lock,
    inconsistent,
    paused,
    blocker,
    rows,
    eligible: eligible.length,
    remaining: remaining > 0n ? remaining : 0n,
    next,
    epoch: integer(epoch.number),
    pending: integer(pool.pending_rewards),
    queued: integer(pool.queued_shares),
  };
}
export type PoolState = ReturnType<typeof poolState>;

export function preview(pool: PoolState, text: string) {
  const amount = units(text.trim());
  if (!amount)
    return { error: 'Enter a positive amount with up to six decimal places.' };
  if (pool.inconsistent) return { error: pool.blocker };
  if (!pool.supply && amount < pool.minimum)
    return {
      error:
        'The first deposit requires at least ' +
        display(pool.minimum) +
        ' LUNA.',
    };
  // The first mint includes the permanent lock. Later mints use the current pool ratio.
  // Consensus compounds rewards and uses exact delegation values before issuing shares.
  const gross = pool.supply ? (amount * pool.supply) / pool.backing : amount;
  const shares = gross - (pool.supply ? 0n : pool.lock);
  if (shares <= 0n)
    return { error: 'This amount would round down to zero shares.' };
  if (gross > pool.remaining)
    return {
      error: 'This exceeds the remaining mint allowance for this epoch.',
    };
  return { amount, shares };
}

export async function loadPool(endpoint: string, signal: AbortSignal) {
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(10000)]);
  const [pool, params, epoch, targets] = await Promise.all(
    ['pool', 'params', 'epoch', 'targets'].map(async (key) => {
      const response = await fetch(
        endpoint + '/phoenix/liquidstaking/v1/' + key,
        {
          signal: timeout,
          credentials: 'omit',
          cache: 'no-store',
        }
      );
      if (!response.ok) throw new Error('Liquid staking query failed');
      return response.json();
    })
  );
  return poolState({
    pool,
    params: params.params,
    epoch: epoch.epoch,
    targets: targets.targets,
  });
}
