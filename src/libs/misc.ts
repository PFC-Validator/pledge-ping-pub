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

export function hashTx(raw: Uint8Array) {
  return toHex(sha256(raw)).toUpperCase();
}
