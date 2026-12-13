import { executeVote, type Ballot } from './daoVote';
import { encodeSecp256k1Pubkey, pubkeyToAddress } from '@cosmjs/amino';
import { fromBase64 } from '@cosmjs/encoding';
import type { ChainConfig } from '@/types/chaindata';
import type { Coin } from '@/types';
import { bytesField, countField, fieldText, fields, read, stringField, write } from './proto';
import { AUTH_INFO, FEE, MODE_INFO, TX_BODY, VOTE_OPTIONS } from './state';

// A vote as the chain takes it: the governance module's own message, in a transaction of one message. Keplr signs
// two parts of it and the explorer sends the whole. Nothing here talks to Keplr or to a node; these are the bytes,
// and they are written with the codec the explorer reads the chain with.

// The four options as the codec names each, in the order the vote floor sets them out, and what each is called on
// a page. The chain's own name for the veto is understood where it is met with, as an API gives it.
export const OPTIONS = ['VOTE_OPTION_YES', 'VOTE_OPTION_NO', 'VOTE_OPTION_ABSTAIN', 'VOTE_OPTION_VETO'] as const;
export const OPTION_NAMES: Record<string, string> = {
  VOTE_OPTION_YES: 'Yes',
  VOTE_OPTION_NO: 'No',
  VOTE_OPTION_ABSTAIN: 'Abstain',
  VOTE_OPTION_VETO: 'No with veto',
  VOTE_OPTION_NO_WITH_VETO: 'No with veto',
};
// That every option is one the codec can write: each is among the names it reads the options under.
if (OPTIONS.some((option) => !VOTE_OPTIONS.includes(option))) {
  throw new Error('An option is named otherwise than the codec names it');
}

// The gas a vote is given. The votes cast on Phoenix's #4865 used from 62,555 to 70,243, so this is near three
// times the most of them, and it is the most a vote can be charged for.
export const GAS_LIMIT = 200_000;
// Recent Phoenix DAO DAO votes consumed 368k–388k gas before additional hooks.
export const DAO_GAS_LIMIT = 750_000;

// What a unit of gas costs on a chain, in the staking token's smallest part: the lowest step its file gives Keplr,
// and where it gives none, the least transaction fee the file names. Zero where the file says neither.
export function gasPriceOf(chain?: ChainConfig): number {
  const step = Number(chain?.keplrPriceStep?.low);
  if (Number.isFinite(step) && step > 0) return step;
  const named = Number(chain?.minTxFee);
  return Number.isFinite(named) && named > 0 ? named / 1e6 : 0;
}

// The most a vote can cost on a chain: the gas limit at that price, a whole number of the smallest part.
export function feeOf(chain?: ChainConfig, limit = GAS_LIMIT): Coin {
  // Worked out in millionths first: the price is a decimal that does not divide exactly, and the fee is a whole
  // number.
  const millionths = Math.round(limit * gasPriceOf(chain) * 1e6);
  return { denom: chain?.assets?.[0]?.base || '', amount: String(Math.ceil(millionths / 1e6)) };
}

// The name a transaction gives the kind of key an account signs with.
export const SECP256K1 = '/cosmos.crypto.secp256k1.PubKey';

// A compressed secp256k1 key: 33 bytes, starting 02 or 03.
const compressed = (bytes: Uint8Array) => bytes.length === 33 && (bytes[0] === 2 || bytes[0] === 3);

// An account's key from what a wallet hands a page for it. Keplr hands the key alone, compressed (its published
// code gives `pubKey.toBytes()`). One under the name of its type, as a transaction carries it, is understood too,
// for a wallet that stands in for Keplr and gives so. Unless it is a compressed secp256k1 key, this says what came.
export function bareKey(given?: Uint8Array): Uint8Array {
  const bytes = given instanceof Uint8Array ? given : Uint8Array.from(given ?? []);
  if (compressed(bytes)) return bytes;
  try {
    const found = fields(bytes);
    const held = found.find(([number]) => number === 2)?.[1];
    const key = held instanceof Uint8Array ? fields(held).find(([number]) => number === 1)?.[1] : undefined;
    if (fieldText(found, 1) === SECP256K1 && key instanceof Uint8Array && compressed(key)) return key;
  } catch (error) {
    // Not a message under the name of a type: what came is said below.
  }
  const start = bytes.length ? `, starting ${bytes[0].toString(16).padStart(2, '0')}` : '';
  throw new Error(`${bytes.length} bytes${start}`);
}

// The address a key signs for, in the prefix a chain's addresses take. Keplr works an address out of a key the
// same way, so this says whether a key is the connected address's own.
export function addressOfKey(key: Uint8Array, prefix: string): string {
  return pubkeyToAddress(encodeSecp256k1Pubkey(key), prefix);
}

// The key as a transaction carries it: alone, under the name of its type.
function underItsType(key: Uint8Array): Uint8Array {
  return Uint8Array.from([...stringField(1, SECP256K1), ...bytesField(2, bytesField(1, key))]);
}

// What Keplr signs for a vote. `publicKey` is the signer's, as the wallet hands it: see `bareKey`.
export interface VoteToSign {
  proposalId: string;
  voter: string;
  // One of `OPTIONS`, so one the codec can write.
  option: (typeof OPTIONS)[number];
  accountNumber: string;
  sequence: string;
  fee: Coin;
  publicKey: Uint8Array;
}

export interface VoteParts {
  // What the vote says.
  bodyBytes: Uint8Array;
  // What it costs, whose key signs it, in what way, and at which sequence.
  authInfoBytes: Uint8Array;
}

// The signer's part of the auth info: its key under the name of its type, the way it signed, and the sequence it
// signed at. A sequence of nothing is left out, as the chain writes the part itself before it checks a signature:
// Keplr signs these bytes, and they have to be the bytes the chain signs over again.
function signerInfo(publicKey: Uint8Array, sequence: string): Uint8Array {
  const at = BigInt(sequence);
  return Uint8Array.from([
    ...bytesField(1, underItsType(bareKey(publicKey))),
    ...bytesField(2, write(MODE_INFO, { single: { mode: 'SIGN_MODE_DIRECT' } })),
    ...(at ? countField(3, at) : []),
  ]);
}

// The two parts of a vote, as the bytes Keplr signs and the transaction carries.
export function voteParts(vote: VoteToSign): VoteParts {
  return transactionParts(vote, {
    '@type': '/cosmos.gov.v1.MsgVote', proposal_id: vote.proposalId, voter: vote.voter, option: vote.option,
  }, GAS_LIMIT);
}

type SignerInfo = Pick<VoteToSign, 'sequence' | 'publicKey' | 'fee'>;

export function daoParts(vote: SignerInfo, ballot: Ballot): VoteParts {
  return transactionParts(vote, executeVote(ballot), DAO_GAS_LIMIT);
}

function transactionParts(vote: SignerInfo, message: object, limit: number): VoteParts {
  return {
    bodyBytes: write(TX_BODY, { messages: [message] }),
    authInfoBytes: Uint8Array.from([
      ...bytesField(1, signerInfo(vote.publicKey, vote.sequence)),
      ...bytesField(2, write(FEE, { amount: [vote.fee], gas_limit: limit })),
    ]),
  };
}

// The signed vote, as it is sent: the two parts as the bytes Keplr signed, each under its number, and the signature.
export function voteTransaction(parts: VoteParts, signature: Uint8Array): Uint8Array {
  return Uint8Array.from([
    ...bytesField(1, parts.bodyBytes),
    ...bytesField(2, parts.authInfoBytes),
    ...bytesField(3, signature),
  ]);
}

// The vote as Keplr says it signed it. Keplr's window may set another fee or a memo, and the signature is over what
// it signed, so that is what has to be sent. It is still the vote the page built while it carries that one message
// and no other; anything else is not the vote, and this says what came in its place. The fee it carries comes with
// it, as the window set it.
export function signedVote(
  signed: { bodyBytes?: Uint8Array | string; authInfoBytes?: Uint8Array | string } | undefined,
  vote: Pick<VoteToSign, 'proposalId' | 'voter' | 'option'>,
): { parts: VoteParts; fee: Coin; memo: string } | { refused: string } {
  // The two parts come as bytes. Text in their place is taken as base64, as a wallet standing in for Keplr may
  // give.
  const bytes = (given?: Uint8Array | string) =>
    typeof given === 'string' ? fromBase64(given) : Uint8Array.from(given ?? []);
  let parts: VoteParts;
  let body: Record<string, any>;
  let fee: Record<string, any> | undefined;
  try {
    parts = { bodyBytes: bytes(signed?.bodyBytes), authInfoBytes: bytes(signed?.authInfoBytes) };
    body = read(TX_BODY, parts.bodyBytes);
    fee = read(AUTH_INFO, parts.authInfoBytes).fee as Record<string, any> | undefined;
  } catch (error) {
    // Text that is not base64, or bytes that are not read as a transaction's two parts.
    return { refused: 'nothing the explorer can read as a transaction' };
  }
  if (!parts.bodyBytes.length || !parts.authInfoBytes.length) return { refused: 'less than a whole transaction' };
  const messages = (body.messages || []) as Record<string, unknown>[];
  const [message, ...others] = messages;
  if (!message) return { refused: 'no message at all' };
  if (others.length) return { refused: `${messages.length} messages where the review showed one` };
  if (message['@type'] !== '/cosmos.gov.v1.MsgVote') {
    return { refused: `a message of another kind, ${String(message['@type'])}` };
  }
  // Another vote than the one the review showed: on another proposal, by another address, or for another option.
  if (
    String(message.proposal_id) !== vote.proposalId ||
    message.voter !== vote.voter ||
    message.option !== vote.option
  ) {
    const forOption = OPTION_NAMES[String(message.option)] || String(message.option);
    return { refused: `another vote, ${forOption} on #${message.proposal_id}` };
  }
  const coin = fee?.amount?.[0];
  if (!coin) return { refused: 'a vote with no fee in it' };
  return { parts, fee: { denom: String(coin.denom), amount: String(coin.amount) }, memo: String(body.memo || '') };
}

// Contract votes must match the entire reviewed transaction, including fee and absence of funds.
export function signedDaoVote(signed: VoteParts | undefined, expected: VoteParts, fee: Coin) {
  const same = (a: Uint8Array | undefined, b: Uint8Array) =>
    a?.length === b.length && b.every((byte, index) => a[index] === byte);
  if (!same(signed?.bodyBytes, expected.bodyBytes) || !same(signed?.authInfoBytes, expected.authInfoBytes)) {
    return { refused: 'the contract message or transaction fee changed' } as const;
  }
  return { parts: expected, fee };
}
