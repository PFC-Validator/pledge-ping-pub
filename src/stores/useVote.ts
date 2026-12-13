import type { Ballot } from '@/libs/daoVote';
import { defineStore } from 'pinia';
import { fromBase64, toHex } from '@cosmjs/encoding';
import { sha256 } from '@cosmjs/crypto';
import { short, shortHash } from '@/libs/format';
import { keplr, type KeplrSigner } from '@/libs/keplr';
import { edition } from '@/libs/edition';
import {
  addressOfKey,
  DAO_GAS_LIMIT,
  daoParts,
  signedDaoVote,
  bareKey,
  feeOf,
  gasPriceOf,
  signedVote,
  voteParts,
  voteTransaction,
  type OPTIONS,
} from '@/libs/vote';
import type { Coin } from '@/types';
import type { ChainConfig } from '@/types/chaindata';
import { useBlockchain } from './useBlockchain';
import { declined, useKeplr } from './useKeplr';
import { useWalletStore } from './useWalletStore';

// Casting a vote, from its review to the block that carries it. This is the one place the explorer asks for a
// signature. Keplr signs in its own window and the key stays there. The explorer sends the signed vote to the chain
// being viewed and to nothing else, then waits for it by its hash.

// Where a vote stands. A vote goes by four steps, and one that fails stops where it failed.
export type VoteStep = 'review' | 'signing' | 'sending' | 'waiting' | 'done';
// The steps as the review shows them, and the states each one is in while it is the one being done, or being
// waited for.
export const VOTE_STAGES: { name: string; steps: VoteStep[] }[] = [
  { name: 'Review', steps: ['review'] },
  { name: 'Keplr signature', steps: ['signing'] },
  { name: 'Broadcast', steps: ['sending'] },
  { name: 'In a block', steps: ['waiting', 'done'] },
];

// A word the explorer says itself, as against one Keplr or the chain said, so that it is shown as it is.
const own = (message: string) => Object.assign(new Error(message), { own: true });
// A refusal the chain gave, in its own words, as against nothing having answered at all.
const refused = (log: string) => Object.assign(new Error(log), { refused: true });

// The account a vote is signed for, as the chain holds it: its number and its sequence. A vesting account keeps
// them in the account it is built on.
function accountOf(held?: { account?: Record<string, any> | null }): Record<string, any> | undefined {
  const account = held?.account;
  if (!account) return undefined;
  if (account.account_number !== undefined) return account;
  return account.base_account || account.base_vesting_account?.base_account;
}

// The signature Keplr hands back, as bytes: it comes as base64 text, and is 64 bytes. Anything else is not read.
function signatureOf(given?: string | Uint8Array): Uint8Array | undefined {
  try {
    const bytes = typeof given === 'string' ? fromBase64(given) : given ? Uint8Array.from(given) : undefined;
    return bytes?.length === 64 ? bytes : undefined;
  } catch (error) {
    return undefined;
  }
}

// The prefix a chain's addresses are written in, read from one of them: what stands before its 1.
const prefixOf = (address: string) => address.slice(0, address.lastIndexOf('1'));

export const useVote = defineStore('vote', {
  state: () => {
    return {
      open: false,
      ballot: undefined as Ballot | undefined,
      reviewId: 0,
      // The proposal being voted on, and the option chosen for it.
      proposal: '',
      option: '' as '' | (typeof OPTIONS)[number],
      step: 'review' as VoteStep,
      // The step failed, and `message` says why. It can be gone at again from the review.
      failed: false,
      message: '',
      // The transaction's hash, known before it is sent, and the block that carries it once it is in one.
      hash: '',
      height: '',
      // The reader's acknowledgement, where Keplr holds another lane, that the vote goes to the lane being viewed.
      understood: false,
      // What the connected address holds of the staking token on this chain, and how much it has delegated. Not
      // read while undefined.
      balance: undefined as Coin | undefined,
      delegated: '0',
      // The fee Keplr's window signed, where it is not the one the review showed. Not read while undefined.
      feeKeplrSet: undefined as Coin | undefined,
    };
  },
  getters: {
    blockchain() {
      return useBlockchain();
    },
    chain(): ChainConfig | undefined {
      return this.blockchain.current;
    },
    // The most the vote can cost, and what a unit of its gas costs.
    fee(): Coin {
      return feeOf(this.chain, this.ballot ? DAO_GAS_LIMIT : undefined);
    },
    price(): number {
      return gasPriceOf(this.chain);
    },
    // Whether Keplr's entry for the chain-id is the chain being viewed: 'yes', 'no', or nothing where it has not
    // said and on a chain that is no lane.
    held(): '' | 'yes' | 'no' {
      return useKeplr().holdsThisLane;
    },
    // The Pledge lanes share one chain-id, so a signature is not for one lane alone. The review asks for that to be
    // understood where Keplr holds another lane, or has not said which it holds.
    needsAcknowledgement(): boolean {
      return edition.sharedChainId && useKeplr().holdsThisLane !== 'yes';
    },
    // Nothing is being done that cannot be left: a signature asked for, a vote being sent, or one being waited for.
    busy(): boolean {
      return !this.failed && this.step !== 'review' && this.step !== 'done';
    },
    // The connected address holds less of the staking token than the fee, where what it holds was read.
    short(): boolean {
      return !!this.balance && Number(this.balance.amount) < Number(this.fee.amount);
    },
    // Whether nothing stands between the review and the signature: an option is chosen, the chain names a price of
    // gas, the acknowledgement is given where it is asked for, and the address can pay the fee.
    canSign(): boolean {
      if (!this.chain || !this.proposal || (!this.option && !this.ballot) || !(this.price > 0) || this.busy) return false;
      if (this.needsAcknowledgement && !this.understood) return false;
      return !this.short;
    },
  },
  actions: {
    // Opens the review of a vote on a proposal, with an option where one was chosen.
    review(proposal: string, option?: (typeof OPTIONS)[number], ballot?: Ballot) {
      this.reviewId++;
      this.ballot = ballot;
      if (ballot) this.option = '';
      if (this.proposal !== proposal) this.option = '';
      if (option) this.option = option;
      this.proposal = proposal;
      this.step = 'review';
      this.failed = false;
      this.message = '';
      this.hash = '';
      this.height = '';
      this.understood = false;
      this.feeKeplrSet = undefined;
      this.open = true;
      this.readHolding();
    },
    // Closes the review. A vote that is being signed, sent or waited for is not left: the dialog stays until it is
    // done or has failed.
    close() {
      if (!this.busy) this.open = false;
    },
    // The page that held the review has gone. Nothing further is sent for it.
    leave() {
      this.open = false;
    },
    // Back to the review after a failure. What the chain holds of the account is read again as the vote is signed.
    again() {
      this.step = 'review';
      this.failed = false;
      this.message = '';
      this.hash = '';
      this.height = '';
      this.feeKeplrSet = undefined;
    },
    // What the connected address holds on this chain, and what it has delegated: what stands behind its vote, and
    // what the fee comes out of.
    readHolding() {
      const address = useWalletStore().currentAddress;
      const denom = this.chain?.assets?.[0]?.base || '';
      const proposal = this.proposal;
      const id = this.reviewId;
      this.balance = undefined;
      this.delegated = '0';
      if (!address) return;
      const rpc = this.blockchain.rpc;
      Promise.all([rpc.getBankBalances(address), this.ballot ? undefined : rpc.getStakingDelegations(address)])
        .then(([balances, delegations]) => {
          // Another proposal was opened, or the review was closed, while the chain was answering.
          if (!this.open || this.proposal !== proposal || this.reviewId !== id || address !== useWalletStore().currentAddress) return;
          this.balance = (balances.balances || []).find((coin) => coin.denom === denom) || { amount: '0', denom };
          const staked = (delegations?.delegation_responses || []).reduce(
            (sum, one) => sum + Number(one.balance?.amount || 0),
            0,
          );
          this.delegated = String(staked);
        })
        .catch(() => {
          // Not read. The chain will say, when the vote is sent, whether the fee can be paid.
        });
    },
    stop(step: VoteStep, message: string) {
      this.step = step;
      this.failed = true;
      this.message = message;
    },
    // Asks Keplr to sign the vote, sends it, and waits for the block that carries it. The review is where the reader
    // decides; from here each step is reported as it is gone by, and a failure says which one it was in.
    async cast(recheck?: () => Promise<void>): Promise<void> {
      if (!this.open || !this.canSign || this.step !== 'review') return;
      const ballot = this.ballot;
      const id = this.reviewId;
      if (ballot && !recheck) return this.stop('review', 'Recheck voting eligibility.');
      const chain = this.chain;
      const rpc = this.blockchain.rpc;
      const address = useWalletStore().currentAddress;
      const extension = keplr();
      const proposal = this.proposal;
      const option = this.option;
      if (!chain || !rpc) return;
      if (!option && !ballot) return this.stop('review', 'Choose an option.');
      if (!address) return this.stop('signing', 'Connect Keplr first.');
      if (!extension || typeof extension.getOfflineSignerAuto !== 'function') {
        return this.stop('signing', 'Keplr is not installed in this browser, or is too old to sign.');
      }
      // Whether the review is still open on this proposal. Nothing further is sent once the page is gone.
      const stillOpen = () => this.open && this.proposal === proposal && this.reviewId === id &&
        this.blockchain.rpc === rpc && useWalletStore().currentAddress === address;
      const verify = async () => {
        if (!ballot || !recheck) return;
        if (ballot.sender !== address) throw own('The connected account changed. Reopen the proposal.');
        try { await recheck(); }
        catch (error) { throw own(error instanceof Error ? error.message : 'Could not recheck this vote.'); }
      };
      this.failed = false;
      this.message = '';
      this.hash = '';
      this.height = '';
      this.feeKeplrSet = undefined;
      this.step = 'signing';
      try {
        // Keplr may ask to be unlocked and allowed again, as a connection is remembered across visits.
        await extension.enable(chain.chainId);
        // Its window is asked to keep the fee and the memo the review showed. Left unasked, the reader sets them
        // there, over what the page sent.
        const given = await extension.getOfflineSignerAuto(chain.chainId, {
          preferNoSetFee: true,
          preferNoSetMemo: true,
        });
        if (!given || typeof given.signDirect !== 'function' || typeof given.getAccounts !== 'function') {
          throw own(
            `This Keplr does not sign ${chain.chainId} the direct way, which is the only way the explorer asks.`,
          );
        }
        const signer = given as KeplrSigner;
        const [account] = await signer.getAccounts();
        if (!account) throw own('Keplr gave no account for this chain.');
        // The vote is signed for the account the review named. Keplr being on another one is not followed quietly.
        if (account.address !== address) {
          throw own(
            `Keplr is on ${short(account.address)} now, not ${short(address)}, the connected account. ` +
              'Reconnect Keplr to vote from it.',
          );
        }
        let key: Uint8Array;
        try {
          key = bareKey(account.pubkey);
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          throw own(`Keplr gave its key in a form the explorer does not read (${reason}).`);
        }
        // The key has to be the connected address's own. Another's would be signed with and refused by the chain,
        // after the reader had signed.
        if (addressOfKey(key, prefixOf(address)) !== address) {
          throw own(
            `Keplr's key is not the key of ${short(address)}, the connected account. ` +
              'Reconnect Keplr to vote from it.',
          );
        }
        // The account as this chain holds it now: the sequence is read right before the signature, not before the
        // review.
        let base: Record<string, any> | undefined;
        try {
          base = accountOf(await rpc.getAuthAccount(address));
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          throw own(
            /not found|HTTP error: 404/i.test(reason)
              ? 'This address has no account on this chain yet, so it has nothing to pay the fee with.'
              : `The chain did not say where this account stands: ${reason}`,
          );
        }
        if (!base) throw own('This address has no account on this chain yet, so it has nothing to pay the fee with.');
        await verify();
        if (!stillOpen()) throw own('The review or account changed. Nothing was signed.');
        const signerInfo = { sequence: String(base.sequence), fee: this.fee, publicKey: key };
        const parts = ballot ? daoParts(signerInfo, ballot) : voteParts({
          ...signerInfo, proposalId: proposal, voter: address, option: option as (typeof OPTIONS)[number],
          accountNumber: String(base.account_number),
        });
        const answer = await signer.signDirect(address, {
          bodyBytes: parts.bodyBytes.slice(),
          authInfoBytes: parts.authInfoBytes.slice(),
          chainId: chain.chainId,
          accountNumber: String(base.account_number),
        });
        // Keplr says what it signed, and the signature is over that, so that is what is sent. Its window is asked to
        // keep the fee and the memo the review showed; where it set another, the reader agreed to it there, and the
        // page says so with the result. The vote itself has to be the one the review showed.
        const signed = ballot
          ? signedDaoVote(answer?.signed, parts, signerInfo.fee)
          : signedVote(answer?.signed, { proposalId: proposal, voter: address, option: option as (typeof OPTIONS)[number] });
        if ('refused' in signed) {
          throw own(
            `Keplr signed something other than the vote the review showed: ${signed.refused}. ` + 'Nothing was sent.',
          );
        }
        const signature = signatureOf(answer?.signature?.signature);
        if (!signature) throw own('Keplr gave no signature the explorer can read. Nothing was sent.');
        if (!stillOpen()) throw own('The review or account changed. Nothing was sent.');
        await verify();
        const bytes = voteTransaction(signed.parts, signature);
        this.feeKeplrSet =
          signed.fee.denom === this.fee.denom && signed.fee.amount === this.fee.amount ? undefined : signed.fee;
        // The hash is the transaction's own, so it is known before any node is asked, and can be named if none answers.
        this.hash = toHex(sha256(bytes)).toUpperCase();
        if (!stillOpen()) return this.stop('sending', 'The page was left after Keplr signed. Nothing was sent.');
        this.step = 'sending';
        // Nothing answered, which is not the same as a refusal: a node may have taken the vote before it fell silent.
        // So the block is waited for either way, and said to be not known where none comes.
        const sent = await rpc.broadcastTx(bytes).catch(() => null);
        if (this.reviewId !== id) return;
        if (sent) {
          if (sent.hash) this.hash = sent.hash;
          // A node that already holds the transaction says so. It was taken, and is waited for like any other.
          if (sent.code !== 0 && !/already (exists|in)/i.test(sent.log)) {
            throw refused(sent.log || `It did not take the vote (code ${sent.code}).`);
          }
        }
        this.step = 'waiting';
        const inBlock = await rpc.waitTx(this.hash, sent ? 90_000 : 30_000);
        if (this.reviewId !== id) return;
        if (!inBlock) {
          // Where nothing answered, it is the sending that stands in doubt, and the strip says so.
          if (!sent) this.step = 'sending';
          throw own(
            sent
              ? `Sent, and in no block after a minute and a half. It may still be included: look for transaction ` +
                  `${shortHash(this.hash)} before voting again.`
              : `Nothing answered while the vote was being sent, and it is in no block. Whether it was taken is not ` +
                  `known: look for transaction ${shortHash(this.hash)} on this chain before voting again.`,
          );
        }
        this.height = inBlock.height;
        if (inBlock.code !== 0) {
          throw new Error(inBlock.log || `The block did not carry it through (code ${inBlock.code}).`);
        }
        this.step = 'done';
      } catch (error) {
        if (this.reviewId !== id) return;
        const step = this.step;
        const reason = error instanceof Error ? error.message : String(error);
        let message: string;
        if ((error as { own?: boolean }).own) message = reason;
        // Only Keplr's own step can be declined: later, a word of refusal is the chain's and means something else.
        else if (step === 'signing' && declined(error)) message = 'Keplr declined. Nothing was signed or sent.';
        else if (/sequence mismatch|incorrect account sequence/i.test(reason)) {
          message =
            'This account sent something else while the review was open. Go at it again: the next vote is signed ' +
            'for where the account stands now.';
        } else if (step === 'signing') message = `Keplr: ${reason}`;
        else message = `The chain did not take the vote. ${reason}`;
        this.stop(step, message);
      }
    },
  },
});
