import { sha256 } from '@cosmjs/crypto';
import { fromBase64, toHex } from '@cosmjs/encoding';

export function newPageRequest(param: {
  key?: Uint8Array;
  limit?: number;
  offset?: number;
  countTotal?: boolean;
  reverse?: boolean;
}) {
  return param;
}

// Whether a commit entry is for the block. The API names the flag, and so does the explorer's reading of a node:
// "BLOCK_ID_FLAG_COMMIT" is a signature for the block, "BLOCK_ID_FLAG_NIL" a vote for nothing, and
// "BLOCK_ID_FLAG_ABSENT" no answer in time, which the chain keeps as an entry of its own.
export function isCommit(flag: unknown): boolean {
  return flag === 2 || flag === '2' || flag === 'BLOCK_ID_FLAG_COMMIT';
}

// Whether a commit entry is a vote for nothing: the validator answered, and not for the block.
export function isNil(flag: unknown): boolean {
  return flag === 3 || flag === '3' || flag === 'BLOCK_ID_FLAG_NIL';
}

// A long list has only the first, current and last page groups, regardless of the remote total.
export function visiblePages(total: number, limit: number, current: number): number[] {
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(limit) || limit <= 0 || total <= limit) return [];
  const last = Math.ceil(total / limit);
  if (last <= 10) return Array.from({ length: last }, (_, i) => i + 1);
  const middle = [current - 1, current, current + 1].filter((n) => Number.isSafeInteger(n) && n > 3 && n < last - 2);
  return [1, 2, 3, ...middle, last - 2, last - 1, last];
}

export function websiteUrl(value?: string): string | undefined {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
  } catch {
    // Keep an invalid address visible as plain text.
  }
}

// A seven-day hourly series normally has 169 points. Omit invalid
// histories instead of reporting a partial week as its full range.
export function weeklyPrices(prices?: [number, number][]): number[] {
  if (!Array.isArray(prices) || prices.length > 512 ||
      !prices.every((row) => Array.isArray(row) && Number.isFinite(row[1]))) return [];
  return prices.map(([, price]) => price);
}

export function hashTx(raw: Uint8Array) {
  return toHex(sha256(raw)).toUpperCase();
}

export function verifiedTxBytes(item: { hash: string; tx: string }): Uint8Array {
  const bytes = fromBase64(item.tx);
  if (!bytes.length || hashTx(bytes) !== item.hash.toUpperCase()) throw new Error('Transaction hash mismatch');
  return bytes;
}
