export interface VoteSet {
  round: number;
  prevotes: string[];
  prevotes_bit_array: string;
  precommits: string[];
  precommits_bit_array: string;
}

// Drop an oversized snapshot as a whole. Truncating votes would change
// the displayed fractions of voting power and the apparent leading block.
const maxPositions = 512;
export function validVoteSets(rounds: VoteSet[]): boolean {
  const valid = (votes?: string[]) => votes == null ||
    (Array.isArray(votes) && votes.length <= maxPositions &&
      votes.every((v) => v == null || (typeof v === 'string' && v.length <= 1024)));
  return Array.isArray(rounds) && rounds.length <= 64 && rounds.every((set) =>
    set && valid(set.prevotes) && valid(set.precommits) &&
    (set.prevotes_bit_array?.length || 0) <= 2048 && (set.precommits_bit_array?.length || 0) <= 2048);
}

export interface Position {
  height: number;
  round: number;
  step: number;
}

export interface ConsensusValidator {
  address: string;
  voting_power: string;
}

export interface PeerPosition extends Position {
  id: string;
}

export interface PeerSnapshot {
  local: Position;
  peers: PeerPosition[];
  validators: ConsensusValidator[];
}

type RpcPosition = { height?: string; round?: number; step?: number };
type PeerReport = {
  round_state?: RpcPosition & { validators?: { validators?: ConsensusValidator[] } };
  peers?: { node_address?: string; peer_state?: { round_state?: RpcPosition } }[];
};

export const PHASES = [
  { name: 'New height', steps: [1] },
  { name: 'New round', steps: [2] },
  { name: 'Propose', steps: [3] },
  { name: 'Prevote', steps: [4, 5] },
  { name: 'Precommit', steps: [6, 7] },
  { name: 'Commit', steps: [8] },
];

export function stepName(step: number): string {
  const phase = PHASES.find(({ steps }) => steps.includes(step));
  return phase ? phase.name + (step === 5 || step === 7 ? ' wait' : '') : step ? 'Step ' + step : '—';
}

function positionOf(raw?: RpcPosition): Position | null {
  const height = Number(raw?.height);
  const round = Number(raw?.round);
  const step = Number(raw?.step);
  return Number.isSafeInteger(height) && height > 0 && Number.isSafeInteger(round) && round >= 0 && step > 0
    ? { height, round, step }
    : null;
}

export function parsePeerSnapshot(report: PeerReport): PeerSnapshot | null {
  const local = positionOf(report.round_state);
  const validators = report.round_state?.validators?.validators || [];
  if (!local || !Array.isArray(validators) || validators.length > maxPositions) return null;
  const peers = new Map<string, PeerPosition>();
  for (const item of report.peers || []) {
    const id = item.node_address?.split('@')[0].toLowerCase();
    const position = positionOf(item.peer_state?.round_state);
    if (id && /^[a-f0-9]{40}$/.test(id) && position) peers.set(id, { id, ...position });
  }
  return { local, peers: [...peers.values()], validators };
}

export function comparePositions(a: Position, b: Position): number {
  return a.height - b.height || a.round - b.round || a.step - b.step;
}

export const NOT_SEEN = 'nil-Vote';
export type VoteMark = { type: 'block' | 'nil' | 'unseen' | 'unavailable' | 'received'; block?: string };

export function voteMark(value?: string): VoteMark {
  if (value === NOT_SEEN) return { type: 'unseen' };
  if (!value) return { type: 'unavailable' };
  // CometBFT reports a short block fingerprint after the vote type. A signed nil vote has a zero fingerprint.
  const block = /\)\s+([a-f0-9]{12})(?:\s|$)/i.exec(value)?.[1].toUpperCase();
  if (!block) return { type: 'received' };
  return /^0+$/.test(block) ? { type: 'nil' } : { type: 'block', block };
}

// Estimate same-block power from the observer's ordered validator set at this height. Nil votes never count.
export function leadingBlock(votes: string[], validators: ConsensusValidator[]) {
  if (!votes.length || validators.length !== votes.length) return null;
  const total = validators.reduce((sum, validator) => sum + Number(validator.voting_power), 0);
  if (!Number.isFinite(total) || total <= 0) return null;
  const byBlock = new Map<string, number>();
  for (const [index, raw] of votes.entries()) {
    const vote = voteMark(raw);
    if (vote.type === 'received' || vote.type === 'unavailable') return null;
    if (vote.block) byBlock.set(vote.block, (byBlock.get(vote.block) || 0) + Number(validators[index].voting_power));
  }
  const top = [...byBlock].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return { block: top?.[0], power: top ? top[1] / total * 100 : 0 };
}

export function observedPower(bitArray?: string): number | null {
  const match = /(\d+)\/(\d+)/.exec(bitArray || '');
  if (!match) return null;
  const votedPower = Number(match[1]);
  const totalPower = Number(match[2]);
  return totalPower > 0 && votedPower <= totalPower ? (votedPower / totalPower) * 100 : null;
}

// Estimate the recent cadence without letting one pause dominate the expected interval.
export function recentBlockInterval(headers: { height: string; time: string }[]) {
  const intervals: number[] = [];
  for (let index = 1; index < headers.length; index++) {
    const before = headers[index - 1];
    const after = headers[index];
    const blocks = Number(after.height) - Number(before.height);
    const elapsed = Date.parse(after.time) - Date.parse(before.time);
    if (blocks > 0 && elapsed > 0) intervals.push(elapsed / blocks);
  }
  intervals.sort((a, b) => a - b);
  const middle = Math.floor(intervals.length / 2);
  if (!intervals.length) return null;
  return intervals.length % 2 ? intervals[middle] : (intervals[middle - 1] + intervals[middle]) / 2;
}

export async function readConsensusRpc<T>(endpoint: string, method: string, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(4500);
  const response = await fetch(endpoint.replace(/\/+$/, '') + '/' + method, {
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
  });
  const reply = response.ok ? await response.json() as { result?: T } : null;
  if (!reply?.result) throw new Error('Consensus RPC did not return ' + method);
  return reply.result;
}
