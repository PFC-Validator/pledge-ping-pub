import numeral from 'numeral';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import utc from 'dayjs/plugin/utc';
import { formatSeconds } from '@/libs/utils';

// The formatter store sets dayjs up for the whole app. These helpers may be the first to ask dayjs for a time,
// so they make sure of the two plugins they use.
dayjs.extend(relativeTime);
dayjs.extend(utc);

const integer = new Intl.NumberFormat('en-US');

// A count or a height, with its separators: 24095235 reads "24,095,235".
export function int(value?: number | string): string {
  const number = Number(value);
  return value !== undefined && value !== '' && Number.isFinite(number) ? integer.format(number) : '—';
}

// A rate the chain carries as a decimal, as a percentage: 0.05 reads "5.00%".
export function percent(value?: string | number, fmt = '0.00%'): string {
  const number = Number(value);
  return value !== undefined && value !== null && value !== '' && Number.isFinite(number)
    ? numeral(number).format(fmt)
    : '—';
}

// A value already in percent, set to two places: 56.3645 reads "56.36%".
export function pct(value: number, digits = 2): string {
  return `${Number(value).toFixed(digits)}%`;
}

// A module parameter as a page shows it: coins by their first amount, in the unit the chain carries them, a span
// of seconds in words, a rate below one as a percentage, and a count with its separators.
export function paramValue(value: unknown): string {
  if (Array.isArray(value)) {
    const coin = value[0] as { amount?: string | number; denom?: string } | undefined;
    return coin?.amount ? `${int(String(coin.amount))} ${coin.denom || ''}`.trim() : '—';
  }
  const text = String(value ?? '');
  if (/^\d+s$/.test(text)) return formatSeconds(text);
  if (typeof value === 'boolean' || !text) return text || '—';
  const number = Number(value);
  if (!Number.isFinite(number)) return text;
  return number > 0 && number < 1 ? percent(number) : int(number);
}

// A parameter's name as a page shows it: underscores read as spaces.
export function paramName(name: string): string {
  return name.replace(/_/g, ' ');
}

// An address as a table shows it: the first characters, an ellipsis, the last four.
export function short(address?: string): string {
  if (!address) return '';
  return address.length > 16 ? `${address.slice(0, 10)}…${address.slice(-4)}` : address;
}

// A hash as a table shows it.
export function shortHash(hash?: string): string {
  if (!hash) return '';
  return hash.length > 20 ? `${hash.slice(0, 12)}…` : hash;
}

// A span the chain carries in seconds, as a number and a unit: 1814400 reads as "21" and "days".
export function span(seconds?: string): { value: string; unit: string } {
  const text = formatSeconds(seconds);
  const match = /^([\d.]+)\s*(.*)$/.exec(text);
  if (!match) return { value: '—', unit: '' };
  const unit = { s: 'sec', mins: 'min', hours: 'hours', days: 'days' }[match[2]] || match[2];
  return { value: match[1], unit };
}

// How long ago a time was, or how long until it is: "7s ago", "in 3 days".
export function ago(time?: string | number | Date): string {
  return time ? dayjs(time).fromNow() : '';
}

// A time as a clock reading, in UTC.
export function clock(time?: string | number | Date): string {
  return time ? `${dayjs(time).utc().format('YYYY-MM-DD HH:mm:ss')} UTC` : '';
}

// A day and an hour, in UTC, for something weeks away: "Jan 17, 14:00 UTC".
export function dayTime(time?: string | number | Date): string {
  return time ? `${dayjs(time).utc().format('MMM D, HH:mm')} UTC` : '';
}

// A quantity in tokens or coins, with its separators and without trailing zeros; a zero reads "0".
export function amount(value?: number | string, fmt = '0,0.[00]'): string {
  const number = Number(value);
  return value !== undefined && value !== null && value !== '' && Number.isFinite(number) ? numeral(number).format(fmt) : '—';
}
