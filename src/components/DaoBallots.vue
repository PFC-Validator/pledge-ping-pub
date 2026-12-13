<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue';
import { useBaseStore, useBlockchain, useFormatter, useVote, useWalletStore } from '@/stores';
import { daoClient, type Multisig } from '@/libs/daoDirectory';
import { eligibility, executeVote, type Entry, type Module } from '@/libs/daoVote';
import { clock, int, shortHash } from '@/libs/format';
import { edition } from '@/libs/edition';
import JsonTree from './JsonTree.vue';

const props = defineProps<{ row: Multisig; voter: string; chain: string }>();
const blockchain = useBlockchain();
const base = useBaseStore();
const vote = useVote();
const format = useFormatter();
const controller = new AbortController();
const { query } = daoClient(blockchain.endpoint.address, controller.signal);
type Item = Entry & { mod: Module };
const items = ref<Item[]>([]);
const pending = ref(false);
const error = ref('');
const selected = ref<Item>();
const access = ref<Awaited<ReturnType<typeof eligibility>>>();
const cursors = props.row.modules.map((mod) => ({ mod, more: true, before: undefined as number | undefined }));
const more = ref(true);
const reviewing = computed(() => !!vote.ballot && vote.open);
const fee = computed(() => format.formatToken(vote.fee, true, '0,0.[000000]'));
const choice = computed(() => access.value?.options.find(o => JSON.stringify(o.value) === JSON.stringify(vote.ballot?.choice)));
const failure = (e: unknown) => e instanceof Error ? e.message : 'Unable to verify this vote.';
const label = (item: Item) => item.mod.prefix + item.id;

async function load() {
  pending.value = true;
  error.value = '';
  await Promise.all(cursors.filter(c => c.more).map(async cursor => {
    try {
      const { proposals } = await query<{ proposals: Entry[] }>(cursor.mod.address, {
        reverse_proposals: { limit: 10, start_before: cursor.before },
      });
      for (const entry of proposals) {
        if (entry.proposal.status === 'open') items.value.push({ ...entry, mod: cursor.mod });
      }
      cursor.before = proposals.at(-1)?.id;
      cursor.more = proposals.length === 10 && cursor.before !== 1;
    } catch { error.value = 'Could not check every proposal module.'; }
  }));
  items.value.sort((a, b) => b.proposal.start_height - a.proposal.start_height);
  more.value = cursors.some(c => c.more);
  pending.value = false;
}
onMounted(load);
onBeforeUnmount(() => {
  controller.abort();
  if (vote.ballot) vote.leave();
});

function deadline(item: Item) {
  const expiry = item.proposal.expiration;
  if (expiry.at_height) return 'block ' + int(expiry.at_height);
  if (expiry.at_time) return clock(Number(expiry.at_time) / 1e6);
  return 'No deadline';
}

async function check(item: Item) {
  if (controller.signal.aborted || blockchain.chainName !== props.chain || useWalletStore().currentAddress !== props.voter)
    throw Error('Account or network changed. Reopen the proposal.');
  const header = base.latest?.block?.header;
  if (!header || header.chain_id !== blockchain.current?.chainId) throw Error('Waiting for the selected chain.');
  const expiry = item.proposal.expiration;
  if (expiry.at_height && Number(header.height) >= expiry.at_height ||
      expiry.at_time && Date.parse(header.time) >= Number(expiry.at_time) / 1e6) throw Error('Voting has ended.');
  return eligibility(query, props.row, item.mod, item, props.voter);
}

async function select(item: Item) {
  selected.value = item;
  access.value = undefined;
  pending.value = true;
  error.value = '';
  try { access.value = await check(item); }
  catch (e) { error.value = failure(e); }
  finally { pending.value = false; }
}

function review(index: number) {
  const item = selected.value;
  const option = access.value?.options[index];
  if (!item || !option) return;
  vote.review(item.mod.address + '/' + item.id, undefined, {
    module: item.mod.address, proposalId: item.id, sender: props.voter, choice: option.value,
  });
}

async function cast() {
  const item = selected.value;
  const original = access.value;
  if (!item || !original || !choice.value) return;
  await vote.cast(async () => {
    const next = await check(item);
    if (JSON.stringify(next) !== JSON.stringify(original)) throw Error('Eligibility changed. Review the proposal again.');
  });
}

function back() {
  vote.close();
  selected.value = undefined;
  access.value = undefined;
  error.value = '';
}
</script>

<template>
  <section class="ballots">
    <strong>Open proposals · {{ row.name }}</strong>
    <p v-if="pending" role="status">Checking the chain…</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="!selected">
      <p v-if="!items.length && !pending && !error">{{ more ? 'No open proposals in this batch.' : 'No open proposals.' }}</p>
      <div v-for="item in items" :key="item.mod.address + item.id" class="line">
        <span>{{ label(item) }} · {{ item.proposal.title }} · Ends {{ deadline(item) }}</span>
        <button class="btn btn-sm" :disabled="pending" @click="select(item)">Review proposal</button>
      </div>
      <button v-if="more && !pending" class="btn btn-sm" @click="load">{{ error ? 'Retry' : 'Check older proposals' }}</button>
    </template>
    <template v-else>
      <div class="line">
        <strong>{{ label(selected) }} · {{ selected.proposal.title }}</strong>
        <button class="btn btn-sm" :disabled="vote.busy && reviewing || pending" @click="back">Back to proposals</button>
      </div>
      <p>{{ selected.proposal.description }}</p>
      <p>Ends {{ deadline(selected) }} · {{ selected.proposal.allow_revoting ? 'Revoting allowed' : 'Vote cannot be changed' }}</p>
      <details>
        <summary class="cursor-pointer">Proposal details, actions and tally</summary>
        <JsonTree :data="selected.proposal" :deep="2" />
      </details>
      <template v-if="access">
        <p>Your voting power at block {{ int(selected.proposal.start_height) }} · {{ access.power }}</p>
        <p v-if="access.prior">Your previous vote of {{ access.prior }} will be replaced.</p>
        <div v-if="!reviewing" class="choices">
          <button v-for="(option, i) in access.options" :key="i" class="btn" @click="review(i)">Review {{ option.label }}</button>
        </div>
        <div v-else-if="vote.ballot" class="review">
          <strong>{{ choice?.label }} · {{ row.name }} · {{ label(selected) }}</strong>
          <p>Network · {{ chain }} ({{ blockchain.current?.chainId }})</p>
          <p>Voter · <span class="mono">{{ voter }}</span></p>
          <p>Proposal module · <span class="mono">{{ vote.ballot.module }}</span></p>
          <p>Fee · {{ fee }} · No funds attached</p>
          <code>{{ JSON.stringify(executeVote(vote.ballot).msg) }}</code>
          <template v-if="vote.step === 'review' && !vote.failed">
            <p v-if="edition.sharedChainId">Pledge lanes share a chain ID. A signature can be valid on more than one lane.</p>
            <label v-if="vote.needsAcknowledgement">
              <input v-model="vote.understood" type="checkbox" />
              I understand Keplr’s lane is different or unknown. Send this vote to {{ chain }}.
            </label>
            <p v-if="vote.short">Insufficient balance for the fee.</p>
            <div class="choices">
              <button class="btn" @click="vote.close()">Change choice</button>
              <button class="btn btn-primary" :disabled="!vote.canSign || !vote.balance" @click="cast">Sign vote in Keplr</button>
            </div>
            <span v-if="!vote.balance">Waiting for the fee balance. Reopen the review to retry.</span>
          </template>
          <p v-else-if="vote.failed" role="alert">{{ vote.message }}</p>
          <p v-else role="status">{{ vote.step === 'done' ? 'Vote confirmed in block ' + int(vote.height) : vote.step === 'signing' ? 'Checking eligibility and requesting Keplr signature…' : 'Waiting for confirmation…' }}</p>
          <RouterLink v-if="vote.hash" class="id" :to="`/${chain}/tx/${vote.hash}`">{{ shortHash(vote.hash) }}</RouterLink>
        </div>
      </template>
    </template>
  </section>
</template>

<style scoped>
.ballots { border-top: 1px solid var(--hairline); margin-top: 10px; padding: 12px 0; overflow-wrap: anywhere; }
.line, .choices { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 10px 0; }
.line { justify-content: space-between; }
.choices button { height: auto; min-height: 32px; white-space: normal; }
p, details { margin: 7px 0; }
.review { padding: 12px; border: 1px solid hsl(var(--line)); background: hsl(var(--panel)); }
.review code, .review label { display: block; margin: 10px 0; }
</style>
