import { fromBase64, toBase64 } from '@cosmjs/encoding';

// Enough protobuf to talk to a node about the chain's state: to write a query as a node takes it, and to read what
// it answers, in the shape the pages read an API's answers in. A message is a list of fields, each by number.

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
  return bytesField(number, new TextEncoder().encode(text));
}

// A field of a whole number, as a message is written by hand where a message of several types is carried as it
// came rather than written from its parts.
export function countField(number: number, held: bigint): number[] {
  return whole(number, held);
}

// Use the same varint length as the schema encoder. Contract votes exceed 127 bytes.
export function bytesField(number: number, body: Uint8Array): Uint8Array {
  return Uint8Array.from(sized(number, body));
}

/* ---------- by a schema ---------- */

// What a field holds, and as what the pages read it.
export type Kind =
  // Text.
  | 'text'
  // Bytes, as base64.
  | 'bytes'
  | 'flag'
  // A whole number, as text: the large ones are more than a number holds, and an API gives them all as text.
  | 'count'
  // A whole number small enough for a number.
  | 'number'
  // A moment, as an API writes it.
  | 'time'
  // A length of time, as "1814400s".
  | 'span'
  // A decimal, as an API writes it: to eighteen places. A node that keeps it as a whole number of them, as Terra's
  // chains do, is read as that.
  | 'dec'
  // Bytes that hold a message written as JSON, as the JSON itself.
  | 'json'
  // One of a named set, by its number: the names in the set's order, or each by the number the set gives it, where
  // the set does not count in order.
  | { names: readonly string[] | Record<number, string> }
  // Any number of one kind. `absent` marks a list an API leaves out where the message carries none of it, as this
  // chain's governance module's list of weighted options is.
  | { many: Kind; absent?: true }
  // A message of which one field is set: the field it carries is read, and no other.
  | { one: Shape }
  // A message. `zero` marks one an API prints with every field at its empty value where the message it is in does
  // not carry it, rather than as null.
  | { message: Shape; zero?: true }
  // One of several messages, by the name of its type.
  | { oneOf: Record<string, Shape> }
  // A message.
  | Shape;

// A message's fields, each by its number: its name, as an API gives it, and what it holds.
export type Shape = Record<number, readonly [name: string, kind: Kind]>;

// What a coin is, on every chain.
export const COIN: Shape = { 1: ['denom', 'text'], 2: ['amount', 'text'] };
// How a query asks for a page, and what its answer says of the page it gives.
export const PAGE: Shape = {
  1: ['key', 'bytes'],
  2: ['offset', 'count'],
  3: ['limit', 'count'],
  4: ['count_total', 'flag'],
  5: ['reverse', 'flag'],
};
export const PAGED: Shape = { 1: ['next_key', 'bytes'], 2: ['total', 'count'] };
// The fields of a moment and of a length of time.
const CLOCK: Shape = { 1: ['seconds', 'count'], 2: ['nanos', 'number'] };
// The wrapping of a message of one of several types.
const WRAPPED: Shape = { 1: ['type_url', 'text'], 2: ['value', 'bytes'] };

// One field as it is written on the wire.
interface Wire {
  number: number;
  // A whole number, eight bytes, a length then that many bytes, or four bytes.
  way: 0 | 1 | 2 | 5;
  count: bigint;
  bytes: Uint8Array;
}

// Whether a kind is one whole number: a flag, a count, a number, or one of a named set.
const isWhole = (kind: Kind): boolean =>
  typeof kind === 'string' ? kind === 'flag' || kind === 'count' || kind === 'number' : 'names' in kind;

function wires(bytes: Uint8Array): Wire[] {
  const out: Wire[] = [];
  let at = 0;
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
    const way = Number(tag & 7n) as Wire['way'];
    const number = Number(tag >> 3n);
    if (way === 0) out.push({ number, way, count: varint(), bytes: new Uint8Array() });
    else if (way === 1 || way === 5) {
      const size = way === 1 ? 8 : 4;
      out.push({ number, way, count: 0n, bytes: bytes.slice(at, at + size) });
      at += size;
    } else if (way === 2) {
      const size = Number(varint());
      out.push({ number, way, count: 0n, bytes: bytes.slice(at, at + size) });
      at += size;
    } else {
      throw new Error(`protobuf wire type ${way}`);
    }
  }
  return out;
}

// Eight or four bytes, as the whole number they hold.
const fixed = (bytes: Uint8Array) => bytes.reduce((value, byte, at) => value | (BigInt(byte) << BigInt(8 * at)), 0n);
// A list of whole numbers written together: one length, then the numbers one after another, with no field numbers.
function packed(bytes: Uint8Array): bigint[] {
  const out: bigint[] = [];
  let at = 0;
  while (at < bytes.length) {
    let value = 0n;
    let shift = 0n;
    for (;;) {
      const byte = bytes[at++];
      value |= BigInt(byte & 0x7f) << shift;
      if (!(byte & 0x80)) break;
      shift += 7n;
    }
    out.push(signed(value));
  }
  return out;
}
// A whole number of sixty-four bits, as it was signed.
const signed = (value: bigint) => (value >= 1n << 63n ? value - (1n << 64n) : value);

// What one field's writing holds: a whole number for a kind that is one, and its bytes for the rest.
const held = (kind: Kind, wire: Wire): bigint | Uint8Array => {
  if (wire.way === 0) return signed(wire.count);
  if (wire.way === 1 || wire.way === 5) return fixed(wire.bytes);
  return wire.bytes;
};

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const pad = (value: number, width: number) => String(value).padStart(width, '0');

// A moment, as an API writes it: to a thousandth of a second where that says it all, and to a millionth or a
// billionth where it does not.
function moment(bytes: Uint8Array): string {
  const clock = read(CLOCK, bytes) as { seconds: string; nanos: number };
  const nanos = Math.abs(clock.nanos);
  const fraction = nanos % 1e6 === 0 ? pad(nanos / 1e3, 3) : nanos % 1e3 === 0 ? pad(nanos / 1e3, 6) : pad(nanos, 9);
  return `${new Date(Number(clock.seconds) * 1000).toISOString().slice(0, 19)}${nanos ? `.${fraction}` : ''}Z`;
}

// A decimal, as an API writes it: to eighteen places. One written without a point is a whole number of the
// smallest part, as Terra's chains keep theirs.
function decimal(written: string): string {
  const minus = written.startsWith('-') ? '-' : '';
  const [whole = '0', part] = written.replace(/^-/, '').split('.');
  const digits = (part === undefined ? whole.padStart(19, '0') : whole + part.padEnd(18, '0')).padStart(19, '0');
  return `${minus}${digits.slice(0, -18)}.${digits.slice(-18)}`;
}

// A length of time, as an API writes it.
function span(bytes: Uint8Array): string {
  const clock = read(CLOCK, bytes) as { seconds: string; nanos: number };
  const nanos = Math.abs(clock.nanos);
  const minus = clock.seconds.startsWith('-') || clock.nanos < 0 ? '-' : '';
  return `${minus}${Math.abs(Number(clock.seconds))}${nanos ? `.${pad(nanos, 9)}` : ''}s`;
}

// A message of one of several types, as the pages read it: named by its type. One whose type is not known here,
// or that does not read as its type says, is named and nothing more: it does not lose the answer it is in.
function either(kinds: Record<string, Shape>, bytes: Uint8Array): Record<string, unknown> | null {
  const found = wires(bytes);
  for (const number of [1, 2]) {
    if (found.filter((wire) => wire.number === number).length > 1) throw new Error('Ambiguous protobuf Any');
  }
  const named = text(found.find((wire) => wire.number === 1)?.bytes || new Uint8Array());
  if (!named) return null;
  const shape = kinds[named];
  const fields: Record<string, unknown> = {};
  if (shape) {
    try {
      Object.assign(fields, read(shape, found.find((wire) => wire.number === 2)?.bytes || new Uint8Array()));
    } catch (error) {
      // Named alone.
    }
  }
  return { '@type': named, ...fields };
}

// A message of which one field is set, as an API prints it: the field it carries, and no other.
function single(shape: Shape, bytes: Uint8Array): Record<string, unknown> {
  const carried = new Set(wires(bytes).map((wire) => wire.number));
  const out = read(shape, bytes);
  for (const [number, [name]] of Object.entries(shape)) {
    if (!carried.has(Number(number))) delete out[name];
  }
  return out;
}

// What one value holds for a kind.
function value(kind: Kind, raw: bigint | Uint8Array): unknown {
  if (typeof kind === 'string') {
    const bytes = raw instanceof Uint8Array ? raw : new Uint8Array();
    switch (kind) {
      case 'text':
        return text(bytes);
      case 'bytes':
        return toBase64(bytes);
      case 'flag':
        return raw !== 0n;
      case 'count':
        return String(raw);
      case 'number':
        return Number(raw);
      case 'time':
        return moment(bytes);
      case 'span':
        return span(bytes);
      case 'dec':
        return decimal(text(bytes));
      default: {
        // The JSON a node holds, where it holds that; the text of it, where it holds something else.
        try {
          return JSON.parse(text(bytes));
        } catch (error) {
          return text(bytes);
        }
      }
    }
  }
  if ('names' in kind) return kind.names[Number(raw)] ?? Number(raw);
  if ('one' in kind) return single(kind.one, raw as Uint8Array);
  if ('oneOf' in kind) return either(kind.oneOf, raw as Uint8Array);
  if ('message' in kind) return read(kind.message, raw as Uint8Array);
  return read(kind, raw as Uint8Array);
}

// A message with every field at its empty value.
function zeroed(shape: Shape): Record<string, unknown> {
  return Object.fromEntries(Object.entries(shape).map(([, [name, kind]]) => [name, empty(kind)]));
}

// What a field reads as where a message does not carry it, as an API gives the empty value of each.
function empty(kind: Kind): unknown {
  if (typeof kind === 'string') {
    if (kind === 'text') return '';
    if (kind === 'flag') return false;
    if (kind === 'count') return '0';
    if (kind === 'number') return 0;
    if (kind === 'dec') return decimal('');
    return null;
  }
  if ('names' in kind) return kind.names[0];
  if ('many' in kind) return [];
  if ('message' in kind) return kind.zero ? zeroed(kind.message) : null;
  return null;
}

// A message as the pages read an API's answer: every field the shape names, by its name, each at its empty value
// where the message does not carry it. A field the shape does not name is passed over.
export function read(shape: Shape, bytes: Uint8Array): Record<string, unknown> {
  const found = new Map<number, Wire[]>();
  for (const wire of wires(bytes)) {
    if (!(wire.number in shape)) continue;
    const group = found.get(wire.number);
    if (group) group.push(wire);
    else found.set(wire.number, [wire]);
  }
  const out: Record<string, unknown> = {};
  for (const [number, [name, kind]] of Object.entries(shape)) {
    const got = found.get(Number(number)) || [];
    if (typeof kind !== 'string' && 'many' in kind) {
      // A list of whole numbers may come written together: one length, then the numbers.
      const together = isWhole(kind.many) && got.length === 1 && got[0].way === 2;
      const list = (together ? packed(got[0].bytes) : got.map((wire) => held(kind.many, wire))).map((one) => value(kind.many, one));
      if (list.length || !kind.absent) out[name] = list;
    } else if (got.length > 1 && typeof kind !== 'string' && !('names' in kind)) {
      // Protobuf merges singular embedded messages in wire order. Reading the concatenated
      // bodies preserves repeated fields such as fee.amount as well as the final scalar values.
      const merged = new Uint8Array(got.reduce((sum, wire) => sum + wire.bytes.length, 0));
      let at = 0;
      for (const wire of got) {
        if (wire.way !== 2) throw new Error('Expected an embedded message');
        merged.set(wire.bytes, at);
        at += wire.bytes.length;
      }
      out[name] = value(kind, merged);
    } else {
      out[name] = got.length ? value(kind, held(kind, got[got.length - 1])) : empty(kind);
    }
  }
  return out;
}

/* ---------- writing ---------- */

// A number of any length, written one byte of seven bits at a time.
function varint(written: bigint): number[] {
  const out: number[] = [];
  for (let left = written; ; left >>= 7n) {
    out.push(Number(left & 0x7fn) | (left >> 7n ? 0x80 : 0));
    if (!(left >> 7n)) return out;
  }
}
// A field's tag.
const tag = (number: number, way: number) => varint(BigInt((number << 3) | way));
// A field of a whole number.
const whole = (number: number, heldValue: bigint) => [...tag(number, 0), ...varint(BigInt.asUintN(64, heldValue))];
// A field of a length and then that many bytes.
const sized = (number: number, body: Uint8Array) => [...tag(number, 2), ...varint(BigInt(body.length)), ...body];

// One value as it is written for a kind, or nothing where it is the kind's empty value.
function put(number: number, kind: Kind, heldValue: unknown): number[] {
  if (typeof kind === 'string') {
    if (kind === 'text' || kind === 'bytes' || kind === 'dec') {
      const body =
        kind === 'text' || kind === 'dec'
          ? new TextEncoder().encode(String(heldValue ?? ''))
          : typeof heldValue === 'string'
            ? fromBase64(heldValue)
            : new Uint8Array(heldValue as Uint8Array);
      return body.length ? sized(number, body) : [];
    }
    if (kind === 'time' || kind === 'span') {
      return heldValue && typeof heldValue === 'object' ? sized(number, write(CLOCK, heldValue as Record<string, unknown>)) : [];
    }
    if (kind === 'json') {
      const body = new TextEncoder().encode(heldValue === undefined ? '' : JSON.stringify(heldValue));
      return body.length > 2 ? sized(number, body) : [];
    }
    const count = typeof heldValue === 'boolean' ? (heldValue ? 1n : 0n) : BigInt(String(heldValue ?? 0));
    return count ? whole(number, count) : [];
  }
  if ('names' in kind) {
    const named = String(heldValue);
    const at = Array.isArray(kind.names) ? kind.names.indexOf(named) : Object.keys(kind.names).find((count) => kind.names[Number(count)] === named);
    const count = at !== undefined && at !== -1 ? BigInt(at) : BigInt(named);
    return count ? whole(number, count) : [];
  }
  if ('one' in kind) return heldValue && typeof heldValue === 'object' ? sized(number, write(kind.one, heldValue as Record<string, unknown>)) : [];
  if ('message' in kind) return heldValue && typeof heldValue === 'object' ? sized(number, write(kind.message, heldValue as Record<string, unknown>)) : [];
  if ('oneOf' in kind) {
    // A message of one of several types: the name of its type, then the message.
    if (!heldValue || typeof heldValue !== 'object') return [];
    const { '@type': named, ...fields } = heldValue as Record<string, unknown>;
    const shape = named ? kind.oneOf[String(named)] : undefined;
    return sized(number, write(WRAPPED, { type_url: named, value: write(shape || {}, fields) }));
  }
  return heldValue && typeof heldValue === 'object' ? sized(number, write(kind, heldValue as Record<string, unknown>)) : [];
}

// A message as a request is sent: the fields the value gives, each without its empty value. A field the shape
// does not name is not written.
export function write(shape: Shape, value: Record<string, unknown>): Uint8Array {
  const out: number[] = [];
  for (const [number, [name, kind]] of Object.entries(shape)) {
    const given = value[name];
    if (given === undefined || given === null) continue;
    if (typeof kind !== 'string' && 'many' in kind) {
      for (const one of given as unknown[]) out.push(...put(Number(number), kind.many, one));
    } else {
      out.push(...put(Number(number), kind, given));
    }
  }
  return Uint8Array.from(out);
}
