// Enough protobuf to read what a node answers to a bank query. A message is a list of fields, each by number.

export type Field = [number, bigint | Uint8Array];

export function fields(bytes: Uint8Array): Field[] {
  const out: Field[] = [];
  let at = 0;
  // A number of any length, read one byte of seven bits at a time.
  const varint = () => {
    let value = 0n;
    let shift = 0n;
    for (;;) {
      const byte = bytes[at++];
      value |= BigInt(byte & 0x7f) << shift;
      if (!(byte & 0x80)) return value;
      shift += 7n;
    }
  };
  while (at < bytes.length) {
    const tag = varint();
    const number = Number(tag >> 3n);
    const wire = Number(tag & 7n);
    if (wire === 0) {
      out.push([number, varint()]);
    } else if (wire === 1 || wire === 2 || wire === 5) {
      const size = wire === 2 ? Number(varint()) : wire === 1 ? 8 : 4;
      out.push([number, bytes.slice(at, at + size)]);
      at += size;
    } else {
      throw new Error(`protobuf wire type ${wire}`);
    }
  }
  return out;
}

// A message's text field, or an empty string when it has none.
export function fieldText(message: Field[], number: number): string {
  const value = message.find(([n]) => n === number)?.[1];
  return value instanceof Uint8Array ? new TextDecoder().decode(value) : '';
}

// A message that carries one string in a field, as a request is sent.
export function stringField(number: number, text: string): Uint8Array {
  const body = new TextEncoder().encode(text);
  const length = [];
  for (let size = body.length; size > 0; size = Math.floor(size / 128)) length.push(size % 128);
  return Uint8Array.from([(number << 3) | 2, ...length.reverse(), ...body]);
}

// A message's number field, as a request is sent.
export function bytesField(number: number, body: Uint8Array): Uint8Array {
  const length = [];
  for (let size = body.length; size > 0; size = Math.floor(size / 128)) length.push(size % 128);
  return Uint8Array.from([(number << 3) | 2, ...length.reverse(), ...body]);
}
