// pledge-wallet/registry/deployments. All three rehearsal lanes share a chain ID.
export function walletRegistry(lane: string, chainId?: string) {
  if (lane === 'terra' && chainId === 'phoenix-1') {
    return { chain: 'terra2', address: 'terra1zymz4ys6wnmhwa2939hfjd73qfsr8ccv9z50wrmpj8n2q02z397sjylq8f' };
  }
  if (lane === 'pledge-2' && chainId === 'pledgeway-rehearsal-1') {
    return { chain: 'pledge-2', address: 'terra17884sxgxfcyz22f2k9hnvwqs4w0ckrdjpmkpdpxhcv7ukzpcpgmq0twqq2' };
  }
}

type Unit = { denom: string; exponent: number };
type RecordData = { base: string; name: string; display: string; symbol: string; denom_units: Unit[] };
type Directory = Map<string, { symbol: string; name: string; decimals: number }>;
type Query = (address: string, message: object) => Promise<unknown>;

// assetlist is the contract's canonical projection. Basic submissions are only
// available through listings with trust_all enabled. Never import price keys.
async function load(registry: NonNullable<ReturnType<typeof walletRegistry>>, smart: Query) {
  const assets: Directory = new Map();
  const chain_name = registry.chain;
  let limit = 100;
  for (let offset = 0; offset < 1000;) {
    let page;
    try {
      page = await smart(registry.address, { assetlist: { chain_name, offset, limit } }) as { chain_name: string; assets: RecordData[] };
    } catch (error) {
      // A response cannot exceed 96 KiB. Retry a large page with fewer records.
      if (limit <= 25) throw error;
      limit = 25;
      continue;
    }
    if (page?.chain_name !== chain_name || !Array.isArray(page.assets) || page.assets.length > limit) {
      throw Error('Invalid wallet asset list');
    }
    for (const row of page.assets) {
      if (!row || typeof row.base !== 'string' || typeof row.name !== 'string' || row.name.length > 128 ||
          typeof row.symbol !== 'string' || !row.symbol.trim() || row.symbol.length > 32 || !Array.isArray(row.denom_units)) continue;
      const display = row.denom_units.find((unit) => unit?.denom === row.display);
      if (!display || !Number.isInteger(display.exponent) || display.exponent < 0 || display.exponent > 30 ||
          !row.denom_units.some((unit) => unit?.denom === row.base && unit.exponent === 0)) continue;
      if (assets.has(row.base)) throw Error('Duplicate wallet asset');
      assets.set(row.base, { symbol: row.symbol, name: row.name, decimals: display.exponent });
    }
    if (page.assets.length < limit) return assets;
    offset += limit;
  }
  throw Error('Wallet asset limit exceeded');
}

const pending = new Map<string, { expires: number; read: Promise<Directory> }>();
export async function walletAssets(lane: string, chainId: string | undefined, endpoint: string, smart: Query) {
  const registry = walletRegistry(lane, chainId);
  if (!registry || !endpoint) return;
  const key = registry.address + '|' + endpoint;
  const cached = pending.get(key);
  if (cached && cached.expires > Date.now()) return cached.read;
  const read = load(registry, smart).catch((error) => {
    pending.delete(key);
    throw error;
  });
  pending.set(key, { expires: Date.now() + 600_000, read });
  return read;
}
