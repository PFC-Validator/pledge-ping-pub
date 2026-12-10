import type { GovProposal, Tally } from '@/types';

// This chain's API names a proposal `id` and counts its votes as `yes_count` and so on. The types carry the older
// names, so both are read.
type Counted = Partial<Tally> & {
  yes_count?: string;
  no_count?: string;
  abstain_count?: string;
  no_with_veto_count?: string;
};
type Proposal = GovProposal & { id?: string; messages?: Message[] };

export interface Message {
  '@type': string;
  [key: string]: unknown;
}

export function idOf(proposal?: GovProposal): string {
  return String((proposal as Proposal | undefined)?.id || proposal?.proposal_id || '');
}

// A proposal's messages, as this chain carries them. An older proposal is one message of its own.
export function messagesOf(proposal?: GovProposal): Message[] {
  const source = proposal as Proposal | undefined;
  if (source?.messages?.length) return source.messages;
  return proposal?.content ? [proposal.content as Message] : [];
}

// What kind of proposal it is, from its messages: "SoftwareUpgrade", "UpdateAdmin", "CommunityPoolSpend".
export function typeOf(proposal?: GovProposal): string {
  const types = messagesOf(proposal).map((message) => message['@type'].split('.').pop()?.replace(/^Msg/, '') || '');
  return Array.from(new Set(types)).join(', ');
}

export interface Counts {
  yes: number;
  no: number;
  abstain: number;
  veto: number;
}

export function countsOf(tally?: Counted): Counts {
  const count = (key: 'yes' | 'no' | 'abstain', legacy: string | undefined, current: string | undefined) =>
    Number(legacy ?? current ?? 0);
  return {
    yes: count('yes', tally?.yes, tally?.yes_count),
    no: count('no', tally?.no, tally?.no_count),
    abstain: count('abstain', tally?.abstain, tally?.abstain_count),
    veto: Number(tally?.no_with_veto ?? tally?.no_with_veto_count ?? 0),
  };
}

// Each option's share of the votes cast, in percent. All zero before a vote is cast.
export function sharesOf(tally?: Counted): Counts {
  const counts = countsOf(tally);
  const total = counts.yes + counts.no + counts.abstain + counts.veto;
  const share = (count: number) => (total ? (count / total) * 100 : 0);
  return { yes: share(counts.yes), no: share(counts.no), abstain: share(counts.abstain), veto: share(counts.veto) };
}

// The votes cast as a share of the bonded tokens, in percent. Null until both are known.
export function turnoutOf(tally?: Counted, bonded?: string | number): number | null {
  const counts = countsOf(tally);
  const staked = Number(bonded);
  if (!staked || !Number.isFinite(staked)) return null;
  return ((counts.yes + counts.no + counts.abstain + counts.veto) / staked) * 100;
}

export interface Thresholds {
  quorum: number;
  threshold: number;
  veto: number;
}

// How a tally stands against the module's thresholds, in a line. A tally with no votes has nothing to say; while
// the vote is open the quorum is still being collected.
export function verdictOf(
  tally: Counted | undefined,
  bonded: string | number | undefined,
  limits: Thresholds,
  voting: boolean,
): string | null {
  const shares = sharesOf(tally);
  const turnout = turnoutOf(tally, bonded);
  if (shares.yes + shares.no + shares.abstain + shares.veto === 0 || turnout === null) return null;
  const quorum = limits.quorum * 100;
  const threshold = limits.threshold * 100;
  const veto = limits.veto * 100;
  const lead = voting ? 'As it stands, it ' : 'It ';
  if (shares.veto > veto) return `${lead}fails: more than ${veto.toFixed(2)}% voted no with veto.`;
  if (shares.yes <= threshold) return `${lead}fails: yes is at or below ${threshold.toFixed(2)}% of the votes cast.`;
  if (turnout < quorum) {
    return voting
      ? `${lead}passes the vote, but ${quorum.toFixed(2)}% of the staked tokens must vote for it to count. ${turnout.toFixed(2)}% has.`
      : `${lead}fell short: less than ${quorum.toFixed(2)}% of the staked tokens voted.`;
  }
  return `${lead}meets every threshold.`;
}
