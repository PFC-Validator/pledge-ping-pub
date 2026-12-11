import { operatorAddressToAccount } from '@/libs/address';
import type { GovVote, Validator } from '@/types';

// The lobbies of a proposal: the four options a vote names, and the bench of the validators that have not voted.
// A proposal page stands every validator of the active set in one of them (`VoteFloor`), where the set's size
// does not decide how much room a lobby has.

export type Option = 'yes' | 'no' | 'abstain' | 'veto';
export type Lobby = Option | 'none';

export const LOBBIES: { key: Lobby; name: string }[] = [
  { key: 'yes', name: 'Yes' },
  { key: 'no', name: 'No' },
  { key: 'abstain', name: 'Abstain' },
  { key: 'veto', name: 'No with veto' },
  { key: 'none', name: 'Not voted' },
];

// How a vote is split between the options, as shares that add to one.
export type Weights = Partial<Record<Option, number>>;

// The lobby an option names, as the chain spells it: "VOTE_OPTION_NO_WITH_VETO" is the veto lobby. Null for one
// the floor does not know.
export function lobbyNamed(option?: string): Option | null {
  const name = String(option || '').replace(/^VOTE_OPTION_/, '').toLowerCase();
  if (name === 'yes' || name === 'no' || name === 'abstain') return name;
  return name === 'no_with_veto' || name === 'veto' ? 'veto' : null;
}

// How a vote is split. A vote of one option, which older chains carry without a weight, is all on that option.
export function weightsOf(vote?: GovVote | null): Weights {
  const out: Weights = {};
  const options = vote?.options?.length ? vote.options : vote?.option ? [{ option: vote.option, weight: '' }] : [];
  let total = 0;
  for (const { option, weight } of options) {
    const lobby = lobbyNamed(option);
    // A weight the chain does not give, or gives as something that is not a number, counts for a whole vote.
    const share = weight === '' || weight === undefined ? 1 : Number(weight);
    if (!lobby || !Number.isFinite(share) || share < 0) continue;
    out[lobby] = (out[lobby] || 0) + share;
    total += share;
  }
  // Weights are written to eighteen places, and what they add to is divided out again.
  if (total > 0 && Math.abs(total - 1) > 1e-9) {
    for (const key of Object.keys(out) as Option[]) out[key] = (out[key] as number) / total;
  }
  return out;
}

// The lobby a split vote stands in: the one it puts the most on, and the first of those that are level.
export function lobbyOf(weights: Weights): Option {
  let best: Option = 'yes';
  let most = -1;
  for (const { key } of LOBBIES) {
    if (key === 'none') continue;
    const weight = weights[key] || 0;
    if (weight > most) {
      most = weight;
      best = key;
    }
  }
  return best;
}

// The account a validator votes from, or an empty string for an operator address that does not decode.
export function voterOf(validator: Validator): string {
  try {
    return operatorAddressToAccount(validator.operator_address);
  } catch (error) {
    return '';
  }
}

// The validators by the account each votes from. A vote names a validator by that account, which is its operator
// address written under the chain's own prefix, and not by the operator address itself.
export function byVoter(validators: Validator[]): (voter?: string) => Validator | undefined {
  const table = new Map<string, Validator>();
  for (const validator of validators) {
    const account = voterOf(validator);
    if (account) table.set(account, validator);
  }
  return (voter) => (voter ? table.get(voter) : undefined);
}

export interface Seat {
  validator: Validator;
  // Where it stands, and how its vote is split where it split it. Both say "none" and null until it has voted.
  lobby: Lobby;
  weights: Weights | null;
  // Its share of the active set's voting power, and its place in the set, the most powerful first.
  share: number;
  rank: number;
}

// The active set, the most powerful first, each validator with the lobby it stands in for a proposal.
export function seatsOf(validators: Validator[], votes: Map<string, GovVote>): Seat[] {
  const total = validators.reduce((sum, v) => sum + Number(v.tokens || 0), 0);
  return validators.map((validator, at) => {
    const account = voterOf(validator);
    // A vote of an option the floor does not know stands for nothing, as one that was not cast does.
    const weights = account ? weightsOf(votes.get(account)) : {};
    const voted = Object.keys(weights).length > 0;
    return {
      validator,
      lobby: voted ? lobbyOf(weights) : 'none',
      weights: voted ? weights : null,
      share: total ? Number(validator.tokens || 0) / total : 0,
      rank: at + 1,
    };
  });
}

// How wide each lobby is, of a floor `width` wide. A lobby with a few validators must still be wide enough to be
// read, so each has a fixed share of the width and a share by how many validators stand in it, and none is narrower
// than `least`. Where that cannot be held, the lobbies cannot stand side by side at this width, and null is
// returned: they are then laid out one under another.
export function lobbyWidths(
  counts: Record<Lobby, number>,
  keys: Lobby[],
  width: number,
  least: number,
): Record<Lobby, number> | null {
  if (!(width >= keys.length * least)) return null;
  const total = keys.reduce((sum, key) => sum + counts[key], 0);
  const wide = {} as Record<Lobby, number>;
  let raised = 0;
  let above = 0;
  for (const key of keys) {
    // Where no validator stands anywhere, the share by count is shared out as the fixed one is.
    const byCount = total ? (0.5 * width * counts[key]) / total : (0.5 * width) / keys.length;
    const want = (0.5 / keys.length) * width + byCount;
    if (want < least) raised += least - want;
    else above += want - least;
    wide[key] = want;
  }
  // The lobbies under the least are raised to it, and each of the others gives up its share of what that takes.
  const share = 1 - raised / above;
  for (const key of keys) wide[key] = wide[key] < least ? least : least + (wide[key] - least) * (above ? share : 1);
  return wide;
}

// How many of a lobby's validators are named under its badges, the most powerful first. The rest are counted.
export function namedIn(count: number, width: number): number {
  // A name takes about the width of eleven letters of its size, and three lines of them are given.
  const room = 3 + Math.max(0, Math.floor(width / 84));
  // Where two or fewer would be left out, all are named.
  return count <= room + 2 ? count : Math.min(room, count);
}
