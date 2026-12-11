// Run with Node 22 to refresh the small logo index without a registry request on every page.
import { writeFile } from 'node:fs/promises';

const root = 'https://raw.githubusercontent.com/cosmos/chain-registry/master/';
const response = await fetch(root + 'terra2/assetlist.json');
if (!response.ok) throw new Error(`Terra registry returned HTTP ${response.status}`);
const { assets } = await response.json();
const logos = new Map();
for (const { base, logo_URIs } of assets) {
  const url = logo_URIs?.png || logo_URIs?.svg;
  if (!url?.startsWith(root) || !/^(cw20:|ibc\/|factory\/)/.test(base)) continue;
  logos.set(base.replace(/^cw20:/, ''), url.slice(root.length));
}
if (!logos.size) throw new Error('No Terra logos found');

// Phoenix also receives these via IBC. The Terra list omits these two paths.
// Keep the Axelar and Noble routes for USDC distinct.
logos.set('ibc/B3504E092456BA618CC28AC671A71FB08C6CA0FD0BE7C8A5B5A3E2DD933CC9E4', 'axelar/images/usdc.svg');
logos.set('ibc/0EFC7B44625187BFB60AF09FF28A25FA49B68B959A505CC5313DF0498D8CF528', 'stride/images/strd.svg');

const file = new URL('../src/data/terra-logos.json', import.meta.url);
await writeFile(file, JSON.stringify(Object.fromEntries([...logos].sort()), null, 2) + '\n');
