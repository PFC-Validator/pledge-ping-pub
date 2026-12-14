import { fromBase64, toHex } from '@cosmjs/encoding';
import { sha256 } from '@cosmjs/crypto';

export function verifiedWasm(data: string, checksum: string) {
  const bytes = fromBase64(data);
  if (bytes.length < 8 || toHex(bytes.slice(0, 4)) !== '0061736d') throw new Error('Invalid Wasm header');
  if (toHex(sha256(bytes)) !== checksum.toLowerCase()) throw new Error('Checksum mismatch');
  return bytes;
}

type Event = { type: string; attributes: { key: string; value: string }[] };
type Message = { sender?: string; contract?: string; msg?: unknown; '@type'?: string };

// A transaction may address several contracts through several top-level messages.
// Only associate an event with a message if its index is unambiguous.
export function contractCalls(address: string, events: Event[], messages: Message[]) {
  const groups = new Map<number, { matching: Event[]; mentions: Event[] }>();
  for (const event of events) {
    // Wasm adds the origin address. A second occurrence makes the origin ambiguous.
    const origins = event.attributes.filter(({ key }) => key === '_contract_address');
    if (origins.length > 1) continue;
    const fields = event.attributes.filter(({ value }) => value === address);
    if (!fields.length) continue;
    const raw = event.attributes.find(({ key }) => key === 'msg_index')?.value;
    const index = raw && /^\d+$/.test(raw) ? Number(raw) : messages.length === 1 ? 0 : -1;
    const group = groups.get(index) || { matching: [], mentions: [] };
    if (origins[0]?.value === address && ['execute', 'instantiate', 'migrate', 'wasm'].includes(event.type)) group.matching.push(event);
    else group.mentions.push(event);
    groups.set(index, group);
  }
  return [...groups].filter(([, group]) => group.matching.length).map(([index, { matching, mentions }]) => {
    const message = messages[index];
    const actions = new Set<string>();
    const codes = new Set<string>();
    for (const event of matching) {
      for (const { key, value } of event.attributes) {
        if (key === 'action' && value) actions.add(value);
        if (key === 'code_id' && /^\d+$/.test(value) && ['instantiate', 'migrate'].includes(event.type)) codes.add(value);
      }
    }
    const types = [...new Set(matching.map((event) => event.type))];
    return {
      index, message, events: matching, mentions,
      actions: actions.size ? [...actions] : types,
      codes: [...codes],
      migrated: types.includes('migrate'),
      direct: message?.contract === address,
    };
  });
}
