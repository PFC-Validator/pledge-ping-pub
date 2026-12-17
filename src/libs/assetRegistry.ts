// The IBC hash commits to the entire transfer path. The factory denomination
// includes its issuer. Match the full denomination on its destination chain.
type Asset = { symbol: string; decimals: number; coin?: string; name?: string };
const phoenixAssets = new Map<string, Asset>([
  // Injective's native unit through Terra channel 255.
  ['ibc/25BC59386BB65725F735EFC0C369BB717AA8B5DAD846EAF9CBF5D0F18F207211', { symbol: 'INJ', decimals: 18 }],
  // Terra transfer traces, with decimals from Astroport's native coin registry.
  ['ibc/4B44179AC2F0BEE50C16A673B3B886398988692885B2848A1C8AEF27148B3961', { symbol: 'FUEL', decimals: 6 }],
  ['ibc/88386AC48152D48B34B082648DF836F975506F0B57DBBFC10A54213B1BF484CB', { symbol: 'WBTC', decimals: 8 }],
  ['ibc/0EF5630576C66968EF0787868CF09FD866FAD131BC148D24A148358A85F0EB62', { symbol: 'PAXG', decimals: 18 }],
  ['ibc/2C962DAB9F57FE0921435426AE75196009FAA1981BF86991203C8411F8980FDB', { symbol: 'USDC', decimals: 6, coin: 'usd-coin' }],
  ['ibc/B3504E092456BA618CC28AC671A71FB08C6CA0FD0BE7C8A5B5A3E2DD933CC9E4', { symbol: 'USDC.axl', decimals: 6, coin: 'usd-coin' }],
  ['ibc/E8481AD838C31D4FC12A504B10F9B4E2F830F8818D2735C2FFC707579B5FA60B', { symbol: 'USDC', decimals: 6, coin: 'usd-coin' }],
  ['ibc/9B19062D46CAB50361CE9B0A3E6D0A7A53AC9E7CB361F32A73CC733144A9A9E5', { symbol: 'USDt', decimals: 6, coin: 'tether' }],
  ['ibc/36A02FFC4E74DF4F64305130C3DFA1B06BEAC775648927AA44467C76A77AB8DB', { symbol: 'WHALE', decimals: 6 }],
  ['ibc/8D52B251B447B7160421ACFBD50F6B0ABE5F98D2C404B03701130F12044439A1', { symbol: 'EURe', decimals: 6 }],
  ['ibc/8D8A7F7253615E5F76CB6252A1E1BD921D5EDB7BBAAF8913FB1C77FF125D9995', { symbol: 'ASTRO', decimals: 6 }],
  ['ibc/A356EC90DC3AE43D485514DA7260EDC7ABB5CFAA0654CE2524C739392975AD3C', { symbol: 'wstETH', decimals: 18 }],
  ['ibc/FD9DBF0DB4D301313195159303811FD2FD72185C4B11A51659EFCD49D7FF1228', { symbol: 'stATOM', decimals: 6, coin: 'stride-staked-atom' }],
  ['factory/terra186rpfczl7l2kugdsqqedegl4es4hp624phfc7ddy8my02a4e8lgq5rlx7y/ampCAPA', { symbol: 'ampCAPA', name: 'Amplified CAPA', decimals: 6 }],
  ['factory/terra1vklefn7n6cchn0u962w3gaszr4vf52wjvd4y95t2sydwpmpdtszsqvk9wy/ampROAR', { symbol: 'ampROAR', name: 'Amplified ROAR', decimals: 6 }],
]);

export function listedAsset(chainId: string | undefined, denom: string): Asset | undefined {
  return chainId === 'phoenix-1' ? phoenixAssets.get(denom) : undefined;
}

// Astroport publishes precision by full bank denomination. Discover its registry
// through the factory, sharing the config read across simultaneous pool lookups.
type SmartQuery = (address: string, message: object) => Promise<unknown>;
const registries = new Map<string, Promise<string>>();
export async function contractDecimals(
  chainId: string | undefined, endpoint: string, factory: string, denom: string, smart: SmartQuery,
): Promise<number | undefined> {
  if (chainId !== 'phoenix-1' || !endpoint || listedAsset(chainId, denom)) return;
  const key = endpoint + '|' + factory;
  let registry = registries.get(key);
  if (!registry) {
    registry = smart(factory, { config: {} }).then((data) => {
      const address = (data as { coin_registry_address?: string } | null)?.coin_registry_address;
      if (!address || !/^terra1[a-z0-9]{38,60}$/.test(address)) throw new Error('Missing coin registry');
      return address;
    }).catch((error) => {
      registries.delete(key);
      throw error;
    });
    registries.set(key, registry);
  }
  const result = await smart(await registry, { native_token: { denom } });
  const decimals = typeof result === 'number' ? result : (result as { decimals?: number } | null)?.decimals;
  return typeof decimals === 'number' && Number.isInteger(decimals) && decimals >= 0 && decimals <= 38 ? decimals : undefined;
}

// The bank often returns an entire path or hex address as the symbol. Only
// show a readable ticker or the issuer's simple factory subdenom in that case.
export function bankSymbol(symbol = '', path = '') {
  const ticker = /^[a-zA-Z][a-zA-Z0-9._-]{0,19}$/;
  if (ticker.test(symbol) && !/^ibc$/i.test(symbol)) return symbol;
  const subdenom = /(?:^|\/)factory\/[^/]+\/([^/]+)$/.exec(path)?.[1];
  if (subdenom && ticker.test(subdenom)) return subdenom.toUpperCase();
}

// The archive only observes configured assets. Never use a ticker as a pricing key.
export async function archivedAsset(chainId: string | undefined, ref: string): Promise<Partial<Asset>> {
  if (chainId !== 'phoenix-1' || listedAsset(chainId, ref)) return {};
  const arg = ref.startsWith('terra1') ? 'cw20' : 'denom';
  const response = await fetch('https://graphql.phoenix.pfc.zone/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(3000),
    body: JSON.stringify({
      query: `query Asset($ref: String!) { tokenMetadata(${arg}: $ref) { symbol name decimals } }`,
      variables: { ref },
    }),
  });
  if (!response.ok) return {};
  const result = await response.json();
  const entry = result?.data?.tokenMetadata;
  if (!entry || result.errors?.length) return {};
  const asset: Partial<Asset> = {};
  if (typeof entry.symbol === 'string') asset.symbol = bankSymbol(entry.symbol);
  if (typeof entry.name === 'string' && entry.name.length <= 128) asset.name = entry.name;
  if (Number.isInteger(entry.decimals) && entry.decimals >= 0 && entry.decimals <= 38) asset.decimals = entry.decimals;
  return asset;
}

// A trace is evidence of origin, not of decimal precision. Preserve the base
// unit verbatim when there is no display symbol. Opaque addresses stay hashed.
export async function tracePath(denom: string, trace?: { path: string; base_denom: string }) {
  if (!trace?.path || !trace.base_denom) return;
  const path = trace.path + '/' + trace.base_denom;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(path));
  const hash = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('').toUpperCase();
  if (denom === 'ibc/' + hash) return path;
}
