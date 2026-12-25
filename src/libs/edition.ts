import verona from '../../editions/verona.json';
import phoenix from '../../editions/phoenix.json';
import pledge from '../../editions/pledge.json';

// What one build of the explorer is. All editions are the same code with another set of chains, wordmark and
// vocabulary. The build picks one by `VITE_EDITION` (see editions/), and the chains are read from the folder
// the edition names.
export interface Edition {
  edition: string;
  // The folder under chains/ that holds one file per chain.
  chains: string;
  // The first word of the wordmark. The second is "Explorer".
  name: string;
  title: string;
  description: string;
  icon: string;
  iconAlt: string;
  // The mark beside the wordmark, when the edition has one of its own: Phoenix carries Terra's. An edition
  // without one carries Pledgeway's, which is drawn.
  mark?: string;
  // The name set beside the mark in the footer.
  brand: string;
  // What a page calls the network it reads. A Pledge lane is one of three rehearsals of one chain; Phoenix is
  // a chain.
  noun: string;
  // Whether the home page compares the edition's chains. Without it, the home page is the one chain's overview.
  lineage: boolean;
  // Whether every chain of the edition shares one chain-id, so that a wallet holds one entry for all of them.
  sharedChainId: boolean;
  // Whether the chains are rehearsals forked from another network, so that what they carried from the fork is
  // said as such.
  rehearsal: boolean;
  readOnly?: boolean;
  // The sites linked from the top bar.
  sites: { label: string; href: string }[];
}

const EDITIONS: Record<string, Edition> = {
  pledge: pledge,
  phoenix: phoenix,
  verona,
};

export const edition: Edition = EDITIONS[import.meta.env.VITE_EDITION || 'pledge'] || pledge;

// The wordmark: "Pledge Explorer", "Terra Explorer".
export const wordmark = `${edition.name} Explorer`;

// The noun as it starts a sentence or heads a column: "Lane", "Chain".
export const Noun = edition.noun[0].toUpperCase() + edition.noun.slice(1);

// Why a block can be empty. A rehearsal network sees little traffic.
export const emptyBlocks = edition.rehearsal
  ? 'Most blocks on a rehearsal lane are empty.'
  : 'Many blocks carry no transaction.';
