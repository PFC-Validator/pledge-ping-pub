import { fromBase64, toBase64, toHex } from '@cosmjs/encoding';
import { Ripemd160, sha256 } from '@cosmjs/crypto';
import { decodeAddress } from '@/libs/address';
import type { Validator } from '@/types';

// A validator's initials, for the mark it gets when it has no logo: the first letter of each of its first two words.
export function monogram(moniker?: string): string {
  const words = (moniker || '').replace(/[^A-Za-z0-9 ]/g, ' ').split(' ').filter(Boolean);
  return (words.slice(0, 2).map((word) => word[0]).join('') || '?').toUpperCase();
}

// The same address in the form an RPC node names validators and proposers by: twenty bytes in hex.
export function consensusHex(validator: Validator): string {
  const key = consensusAddress(validator);
  return key ? toHex(fromBase64(key)).toUpperCase() : '';
}

// The address a validator signs with, as a block's last commit carries it. It is the hash of the validator's
// consensus key, whichever kind of key the lane runs: the hash of an Ed25519 key and of a hybrid lane's paired
// key are found the same way.
export function consensusAddress(validator: Validator): string {
  const type = validator?.consensus_pubkey?.['@type'];
  const key = validator?.consensus_pubkey?.key;
  if (!key) return '';
  let digest = sha256(fromBase64(key));
  if (type === '/cosmos.crypto.secp256k1.PubKey') digest = new Ripemd160().update(digest).digest();
  return toBase64(digest.slice(0, 20));
}

// The validator with an operator address.
export function byOperator(validators: Validator[], address?: string): Validator | undefined {
  return validators.find((v) => v.operator_address === address);
}

// The validator that signs with a consensus address. A block carries the address in base64 and the slashing module
// in the chain's own format; both are accepted.
export function byConsensus(validators: Validator[], address?: string): Validator | undefined {
  if (!address) return undefined;
  // The base64 form of twenty bytes always ends in padding, and the chain's own format never carries any.
  const key = address.includes('=') ? address : toBase64(decodeAddress(address).data);
  return validators.find((v) => consensusAddress(v) === key);
}
