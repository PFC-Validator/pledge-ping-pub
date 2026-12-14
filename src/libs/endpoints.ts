import type { Endpoint } from '@/types/chaindata';

// A saved address is a preference. Only the current chain file supplies the endpoint and provider.
export function selectEndpoint(chain: string, endpoints: Endpoint[], storage: Pick<Storage, 'getItem' | 'removeItem'>) {
  const key = `endpoint-${chain}`;
  // Older builds cached the last API's SDK version without recording its origin.
  storage.removeItem(`sdk_version_${chain}`);
  const saved = storage.getItem(key);
  if (saved !== null) {
    try {
      const address = JSON.parse(saved)?.address;
      const current = endpoints.find((item) => item.address === address);
      if (current) return current;
    } catch {
      // Discard unreadable preferences just like retired addresses.
    }
    storage.removeItem(key);
  }
  return endpoints[Math.floor(Math.random() * endpoints.length)];
}
