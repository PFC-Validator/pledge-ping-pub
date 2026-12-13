import type { Core, Multisig, daoClient } from './daoDirectory';

export type Choice = 'yes' | 'no' | 'abstain' | { option_id: number };
export interface Ballot {
  sender: string;
  module: string;
  proposalId: number;
  choice: Choice;
}
export interface Proposal {
  title: string;
  description: string;
  status: string;
  start_height: number;
  expiration: { at_height?: number; at_time?: string; never?: object };
  allow_revoting: boolean;
  choices?: { index: number; title: string; description: string; msgs: unknown[] }[];
  msgs?: unknown[];
  votes: unknown;
}
export interface Entry {
  id: number;
  proposal: Proposal;
}
export type Module = Core['proposal_modules'][number];
type Query = ReturnType<typeof daoClient>['query'];

export function executeVote(ballot: Ballot) {
  const { sender, module, proposalId, choice } = ballot;
  if (!Number.isSafeInteger(proposalId) || proposalId <= 0) throw Error('Invalid proposal ID');
  let vote: Choice;
  if (typeof choice === 'object' && Number.isInteger(choice.option_id) && choice.option_id >= 0 && choice.option_id <= 0xffffffff) {
    vote = { option_id: choice.option_id };
  } else if (choice === 'yes' || choice === 'no' || choice === 'abstain') vote = choice;
  else throw Error('Invalid vote');
  return {
    '@type': '/cosmwasm.wasm.v1.MsgExecuteContract',
    sender, contract: module, msg: { vote: { proposal_id: proposalId, vote } },
  };
}

export function optionsOf(p: Proposal, type: string): { label: string; value: Choice }[] {
  if (type === 'crates.io:dao-proposal-single' && !p.choices) {
    return [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }, { label: 'Abstain', value: 'abstain' }];
  }
  if (type === 'crates.io:dao-proposal-multiple' && Array.isArray(p.choices) && p.choices.length &&
      p.choices.every((c, i) => c.index === i && typeof c.title === 'string')) {
    return p.choices.map((c) => ({ label: `${c.index + 1}. ${c.title}`, value: { option_id: c.index } }));
  }
  throw Error('This voting format is unsupported.');
}

export async function eligibility(query: Query, row: Multisig, mod: Module, entry: Entry, voter: string) {
  const id = entry.id;
  const height = entry.proposal.start_height;
  const [core, current, kind, config, power, previous, member] = await Promise.all([
    query<Core>(row.address, { dump_state: {} }),
    query<Entry>(mod.address, { proposal: { proposal_id: id } }),
    query<{ info: { contract: string } }>(mod.address, { info: {} }),
    query<{ dao: string }>(mod.address, { config: {} }),
    query<{ power: string; height: number }>(row.address, { voting_power_at_height: { address: voter, height } }),
    query<{ vote: { voter: string; vote: Choice } | null }>(mod.address, { get_vote: { proposal_id: id, voter } }),
    query<{ weight: number | null }>(row.group || '', { member: { addr: voter } }),
  ]);
  if (!core.pause_info?.unpaused || core.voting_module !== row.voting || config.dao !== row.address ||
      !core.proposal_modules.some((m) => m.status === 'enabled' && m.address === mod.address && m.prefix === mod.prefix)) {
    throw Error('This DAO or proposal module is no longer enabled.');
  }
  const p = current.proposal;
  if (current.id !== id || p.status !== 'open') throw Error('Voting has closed.');
  const contents = (value: Proposal) => JSON.stringify([value.start_height, value.title, value.description, value.expiration,
    value.allow_revoting, value.msgs, value.choices?.map((c) => [c.index, c.title, c.description, c.msgs])]);
  if (contents(p) !== contents(entry.proposal)) throw Error('Proposal changed. Refresh before voting.');
  if (!Number.isSafeInteger(member.weight) || !member.weight || member.weight < 0 ||
      power.height !== height || !/^[1-9]\d*$/.test(power.power)) {
    throw Error('Voting requires current membership and voting power at the proposal’s start block.');
  }
  if (previous.vote !== null && previous.vote?.voter !== voter) throw Error('Unable to verify prior vote.');
  if (previous.vote && p.allow_revoting !== true) throw Error('You already voted. This proposal does not allow revoting.');
  const options = optionsOf(p, kind.info.contract);
  const prior = previous.vote && options.find((o) => JSON.stringify(o.value) === JSON.stringify(previous.vote?.vote));
  if (previous.vote && !prior) throw Error('Unrecognized previous vote.');
  return { power: power.power, prior: prior?.label, options: options.filter((o) => o !== prior) };
}
