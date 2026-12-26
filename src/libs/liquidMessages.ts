// The messages of x/liquidstaking as a page names them, and the coins they carry. The chain writes a count of
// shares as a bare number: this says what it is a count of.
const PREFIX = '/phoenix.liquidstaking.v1.';
const NAMES: Record<string, string> = {
  MsgDeposit: 'Stake LUNA for xLUNA',
  MsgRedeem: 'Redeem xLUNA',
  MsgCancelRedeem: 'Cancel xLUNA redemption',
  MsgClaim: 'Claim redeemed LUNA',
  MsgDonate: 'Donate LUNA to the xLUNA pool',
};
type Coin = { denom: string; amount: string };

// The name of a message of this module, or nothing for any other.
export function liquidName(type: unknown): string {
  const text = String(type || '');
  return text.startsWith(PREFIX) ? NAMES[text.slice(PREFIX.length)] || '' : '';
}

// A field that is one coin, whichever way the message writes it.
export function coinOf(type: unknown, key: string, value: unknown): Coin | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const { denom, amount } = value as Partial<Coin>;
    return typeof denom === 'string' && typeof amount === 'string' && denom ? { denom, amount } : undefined;
  }
  if (liquidName(type) && (key === 'shares' || key === 'min_shares') && /^\d+$/.test(String(value))) {
    return { denom: 'uxluna', amount: String(value) };
  }
  return undefined;
}
