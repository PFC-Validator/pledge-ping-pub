import { fromBase64, fromBech32, toBase64, toBech32, toHex } from '@cosmjs/encoding';
import { Ripemd160, sha256 } from '@cosmjs/crypto';

// Decodes a bech32 address. The encoding package asks the base library for no length limit by passing Infinity,
// which the base library has rejected since its 2.3.0; the standard's own limit of 90 characters is passed instead.
export function decodeAddress(address: string) {
  return fromBech32(address, 90);
}

export function operatorAddressToAccount(operAddress?: string) {
  if (!operAddress) return '';
  const { prefix, data } = decodeAddress(operAddress);
  if (prefix === 'iva') {
    // handle special cases
    return toBech32('iaa', data);
  }
  if (prefix === 'crocncl') {
    // handle special cases
    return toBech32('cro', data);
  }
  return toBech32(prefix.replace('valoper', ''), data);
}

export function consensusPubkeyToHexAddress(consensusPubkey?: { '@type': string; key: string }) {
  if (!consensusPubkey) return '';
  let raw = '';
  if (consensusPubkey['@type'] === '/cosmos.crypto.ed25519.PubKey') {
    const pubkey = fromBase64(consensusPubkey.key);
    if (pubkey) return toHex(sha256(pubkey)).slice(0, 40).toUpperCase();
  }

  if (consensusPubkey['@type'] === '/cosmos.crypto.secp256k1.PubKey') {
    const pubkey = fromBase64(consensusPubkey.key);
    if (pubkey) return toHex(new Ripemd160().update(sha256(pubkey)).digest());
  }
  return raw;
}

// not work as expected, will fix later or remove
export function consumerKeyToBase64Address(consumerKey?: Record<string, string>) {
  if (!consumerKey) return '';
  let raw = '';
  if (consumerKey.ed25519) {
    const pubkey = fromBase64(consumerKey.ed25519);
    if (pubkey) return toBase64(sha256(pubkey)).slice(0, 40);
  }

  if (consumerKey.secp256k1) {
    const pubkey = fromBase64(consumerKey.secp256k1);
    if (pubkey)
      return toBase64(new Ripemd160().update(sha256(pubkey)).digest());
  }
  return raw;
}

export function pubKeyToValcons(consensusPubkey: { '@type': string; key: string }, prefix: string) {
  if (consensusPubkey && consensusPubkey.key) {
    const pubkey = fromBase64(consensusPubkey.key);
    if (pubkey) {
      const addressData = sha256(pubkey).slice(0, 20);
      return toBech32(prefix, addressData);
    }
  }
  return '';
}

export function valconsToBase64(address: string) {
  if (address) return toBase64(decodeAddress(address).data);
  return '';
}

export function toETHAddress(cosmosAddress: string) {
  return `0x${toHex(decodeAddress(cosmosAddress).data)}`;
}

export function addressEnCode(prefix: string, pubkey: Uint8Array) {
  return toBech32(prefix, pubkey);
}
