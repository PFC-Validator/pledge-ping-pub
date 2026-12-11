import { operatorAddressToAccount } from '@/libs/address';
import type { GovVote, Validator } from '@/types';

export type Option = 'yes' | 'no' | 'abstain' | 'veto';
export type Lobby = Option | 'none';
export type ValidatorVoteFilter = 'cast' | Lobby;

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

// Match each validator to the voting account derived from its operator address.
export function seatsOf(validators: Validator[], votes: Map<string, GovVote>) {
  const total = validators.reduce((sum, validator) => sum + Number(validator.tokens || 0), 0);
  return validators.map((validator) => {
    const vote = votes.get(voterOf(validator));
    return {
      validator,
      recorded: !!vote,
      weights: weightsOf(vote),
      share: total ? Number(validator.tokens || 0) / total : 0,
    };
  });
}
