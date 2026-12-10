import { sha256 } from '@cosmjs/crypto';
import { toHex } from '@cosmjs/encoding';

export function newPageRequest(param: {
  key?: Uint8Array;
  limit?: number;
  offset?: number;
  countTotal?: boolean;
  reverse?: boolean;
}) {
  return param;
}

// Whether a commit signature is for the block. The API reports the flag by name: "BLOCK_ID_FLAG_COMMIT"
// is a signature and "BLOCK_ID_FLAG_NIL" a nil vote. A validator that did not answer has no entry at all.
export function isCommit(flag: unknown): boolean {
  return flag === 1 || flag === '1' || flag === 'BLOCK_ID_FLAG_COMMIT';
}

export function hashTx(raw: Uint8Array) {
  return toHex(sha256(raw)).toUpperCase();
}
