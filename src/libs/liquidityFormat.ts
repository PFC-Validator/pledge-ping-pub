export const usd = (v: number) => '$' + Math.round(v).toLocaleString('en-US');
export const number = (v: number) => Math.round(v).toLocaleString('en-US');
export const pct = (v: number) => v.toFixed(1) + '%';
export const signed = (v: number, format: (n: number) => string = number) =>
  (format(Math.abs(v)) === format(0) ? '' : v < 0 ? '−' : '+') + format(Math.abs(v));
export const tone = (v: number) => (v === 0 ? '' : v > 0 ? 'positive' : 'negative');
export const day = (d: string, year = false) =>
  new Date(d).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: year ? 'numeric' : undefined,
    timeZone: 'UTC',
  });
export const appName = (dex: string) =>
  (({ astroport: 'Astroport', skeletonswap: 'SkeletonSwap', credia: 'Credia' }) as Record<string, string>)[dex] ?? dex;
export const groupName = (group: string) =>
  group === 'bluechip' ? 'Blue chip' : group.charAt(0).toUpperCase() + group.slice(1);
