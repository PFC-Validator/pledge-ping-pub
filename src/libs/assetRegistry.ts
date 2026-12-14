// The IBC hash commits to the entire transfer path. The factory denomination
// includes its issuer. These exact keys are from the bundled Terra registry.
type Asset = { symbol: string; decimals: number; coin?: string; name?: string };
const phoenixAssets = new Map<string, Asset>([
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
