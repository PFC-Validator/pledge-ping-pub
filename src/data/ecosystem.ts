import { edition } from '@/libs/edition';

// What runs on a chain, for a reader who wants to use it and not only read it. A short list, kept by hand in this
// file: one entry to a project, with what it is, the kind of thing it is, and where it opens. An edition with no
// list here has no ecosystem page. The explorer does not check what a project does: it names what is on the chain.
export interface Project {
  name: string;
  kind: string;
  about: string;
  href: string;
}

// Terra, Phoenix-1. The entries follow the directory Mintscan keeps of the chain, read on 2026-12-10; the words
// are this explorer's own.
const TERRA: Project[] = [
  { name: 'Phoenix dot money', kind: 'Directory', about: 'Terra’s own list of what runs on the chain, kept up to date.', href: 'https://phoenix.money/ecosystem' },
  { name: 'Astroport', kind: 'DeFi', about: 'The exchange most of Terra’s liquidity pools run on.', href: 'https://app.astroport.fi/swap' },
  { name: 'Skip Go', kind: 'DeFi', about: 'A router for trades and transfers across chains.', href: 'https://go.skip.build/' },
  { name: 'Coinhall', kind: 'DeFi', about: 'A trading terminal for Cosmos and for Solana.', href: 'https://coinhall.org/swap' },
  { name: 'Eris Protocol', kind: 'DeFi', about: 'Liquidity hubs that pay LUNA rewards, where ampLUNA is minted.', href: 'https://www.erisprotocol.com/terra/liquidity-hub' },
  { name: 'SkeletonSwap', kind: 'DeFi', about: 'A Terra exchange with a mind to liquidity from other chains.', href: 'https://skeletonswap.backbonelabs.io/terra/swap' },
  { name: 'Dungeon DEX', kind: 'DeFi', about: 'An exchange from Dungeon Chain, which also runs on Terra.', href: 'https://dex.dungeongames.io/terra2/swap' },
  { name: 'SolidCapa', kind: 'DeFi', about: 'Mints SOLID, a stablecoin covered by collateral and governed through CAPA.', href: 'https://app.solidcapa.com/dashboard' },
  { name: 'DAO DAO', kind: 'DeFi', about: 'Where Terra’s DAOs are run, as Phoenix Directive and Lion DAO are.', href: 'https://daodao.zone/' },
  { name: 'Alliance staking', kind: 'DeFi', about: 'Cosmos Rescue’s page for delegating alliance assets.', href: 'https://cosmosrescue.com/terra-delegations-top' },
  { name: 'Monerium', kind: 'DeFi', about: 'Mints EURe against SEPA transfers, to send on to Terra.', href: 'https://monerium.app/accounts' },
  { name: 'Luna Gravedigger', kind: 'Liquid staking', about: 'Liquid staking across chains: mint and unstake bLUNA.', href: 'https://app.backbonelabs.io/liquid-staking/gravedigger/phoenix-1' },
  { name: 'Stargate Finance', kind: 'Bridge', about: 'Moves USDT in and out of Cosmos through Kava.', href: 'https://stargate.finance/bridge' },
  { name: 'Kava to Terra', kind: 'Bridge', about: 'Moves USDT between Kava and Terra.', href: 'https://app.kava.io/transfer' },
  { name: 'WAN Bridge', kind: 'Bridge', about: 'Stablecoin transfers in and out of Cosmos, by Wanchain.', href: 'https://bridge.wanchain.org/AssetBridge' },
  { name: 'Streamweave', kind: 'Payments', about: 'Payments that run on: subscriptions, salaries and vesting.', href: 'https://streamweave.org/' },
  { name: 'BackBone Labs Marketplace', kind: 'NFT', about: 'A marketplace and launchpad for NFTs, across chains.', href: 'https://app.backbonelabs.io/nfts/marketplace/collections' },
  { name: 'Voxel Kitties', kind: 'NFT', about: 'Voxel cats born on Terra, with a staking vault.', href: 'https://voxelkitties.com/app' },
  { name: 'Boost DAO', kind: 'NFT', about: 'Ignite, a desk and a launchpad for tokens and for NFTs.', href: 'https://www.boostdao.io/ignite/permissionless-terra' },
  { name: 'Chainscope', kind: 'Analytics', about: 'Another explorer of Terra’s transactions, with more analysis.', href: 'https://chainsco.pe/terra2' },
  { name: 'Feather', kind: 'Dev tools', about: 'A toolkit for building a blockchain on Cosmos.', href: 'https://featherjs.pages.dev/' },
];

const LISTS: Record<string, Project[]> = {
  phoenix: TERRA,
};

// The list of the edition that was built. Empty for an edition with none.
export const projects: Project[] = LISTS[edition.edition] || [];

// The kinds of project in the list, each once, in the order they first come.
export const kindsOf = (list: Project[]): string[] => [...new Set(list.map((project) => project.kind))];
