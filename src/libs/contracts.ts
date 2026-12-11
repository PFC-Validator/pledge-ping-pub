import { decodeAddress } from '@/libs/address';
import { get } from '@/libs/http';

// Whether an address is one a contract can hold. A contract is given an address made from 32 bytes, where an
// account's or a validator's is made from 20, so one of those is not asked of the chain: it would refuse it.
export function couldBeContract(address: string): boolean {
  try {
    return decodeAddress(address).data.length === 32;
  } catch {
    return false;
  }
}

// What a contract calls itself, by its address: read once for an address, and kept for the visit. A contract the
// chain does not know, or one that was not returned, has no name here.
const names = new Map<string, Promise<string>>();

export function contractLabel(api: string, address: string): Promise<string> {
  if (!api || !address) return Promise.resolve('');
  const key = `${api}|${address}`;
  let read = names.get(key);
  if (!read) {
    read = get(`${api}/cosmwasm/wasm/v1/contract/${address}`)
      .then((answer: { contract_info?: { label?: string } }) => answer?.contract_info?.label || '')
      .catch(() => '');
    names.set(key, read);
  }
  return read;
}
