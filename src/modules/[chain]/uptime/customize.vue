<script lang="ts" setup>
import { computed, onUnmounted, ref, watch } from 'vue';
import { Icon } from '@/plugins/icons';
import { useBlockchain, useDashboard } from '@/stores';
import { CosmosRestClient } from '@/libs/client';
import { valconsToBase64 } from '@/libs/address';
import { consensusAddress } from '@/libs/validators';
import { chainTitle } from '@/libs/lanes';
import { clock, int, percent } from '@/libs/format';
import PageHead from '@/components/PageHead.vue';
import ValidatorWho from '@/components/ValidatorWho.vue';
import Empty from '@/components/Empty.vue';
import type { SigningInfo, Validator } from '@/types';
import { Noun, edition } from '@/libs/edition';

const props = defineProps(['chain']);

const blockchain = useBlockchain();
const dashboard = useDashboard();

const STORE = 'uptime-validators';

// What is watched, by lane, kept in this browser. Each entry is a validator's operator address. An earlier
// version of this page kept each entry as an object with the address under `address`; both are read.
const watched = ref<Record<string, string[]>>(readStored());
function readStored(): Record<string, string[]> {
  const stored = JSON.parse(localStorage.getItem(STORE) || '{}') as Record<string, (string | { address?: string })[] | undefined>;
  const out: Record<string, string[]> = {};
  Object.entries(stored).forEach(([chain, items]) => {
    const addresses = (Array.isArray(items) ? items : []).map((item) => (typeof item === 'string' ? item : item?.address));
    const operators = addresses.filter((address): address is string => !!address && address.includes('valoper'));
    if (operators.length) out[chain] = [...new Set(operators)];
  });
  return out;
}
function save() {
  localStorage.setItem(STORE, JSON.stringify(watched.value));
}

// Every chain of the edition, that a validator can be watched from any of them.
const lanes = computed(() => Object.keys(dashboard.chains));
const isWatched = (chain: string, address: string) => (watched.value[chain] || []).includes(address);

interface Watched {
  chain: string;
  address: string;
  validator?: Validator;
  missed?: number;
  // Blocks signed in the lane's slashing window, as a rate.
  uptime: number | null;
  until: number;
  tombstoned: boolean;
  // The lane did not answer, so nothing could be read for the row.
  unread: boolean;
}
const rows = ref<Watched[]>([]);
const reading = ref(false);

// Reads the open lane through the endpoint the shell has chosen for it, and any other through its own endpoints
// in turn.
async function read<T>(chain: string, request: (client: CosmosRestClient) => Promise<T>): Promise<T | null> {
  if (chain === blockchain.chainName && blockchain.rpc) return request(blockchain.rpc).catch(() => null);
  for (const endpoint of dashboard.chains[chain]?.endpoints?.rest || []) {
    try {
      return await request(CosmosRestClient.newDefault(endpoint.address));
    } catch (error) {
      // The lane's next endpoint is tried.
    }
  }
  return null;
}

// When a validator's jailing ends. An address that was never jailed carries a time before 1970: the start of that
// year, or of year one.
function jailedUntil(info?: SigningInfo): number {
  const time = Date.parse(info?.jailed_until || '');
  return Number.isFinite(time) && time > 0 ? time : 0;
}

let run = 0;
async function load() {
  const mine = ++run;
  const list = Object.entries(watched.value).flatMap(([chain, addresses]) => addresses.map((address) => ({ chain, address })));
  rows.value = list.map((item) => ({ ...item, uptime: null, until: 0, tombstoned: false, unread: false }));
  reading.value = !!list.length;
  if (!reading.value) return;
  await Promise.allSettled(
    Object.entries(watched.value).map(async ([chain, addresses]) => {
      const [params, infos, ...validators] = await Promise.all([
        read(chain, (client) => client.getSlashingParams()),
        read(chain, (client) => client.getSlashingSigningInfos()),
        ...addresses.map((address) => read(chain, (client) => client.getStakingValidator(address).then((x) => x.validator))),
      ]);
      if (mine !== run) return;
      const window = Number(params?.params?.signed_blocks_window || 0);
      addresses.forEach((address, i) => {
        const validator = validators[i] || undefined;
        const key = validator ? consensusAddress(validator) : '';
        const info = key
          ? (infos?.info || []).find((item) => {
              try {
                return valconsToBase64(item.address) === key;
              } catch (error) {
                // An address that does not decode is no validator's.
                return false;
              }
            })
          : undefined;
        const missed = info ? Number(info.missed_blocks_counter || 0) : 0;
        rows.value = rows.value.map((row) =>
          row.chain === chain && row.address === address
            ? {
                ...row,
                validator,
                missed: info ? missed : undefined,
                uptime: info && window ? (window - missed) / window : null,
                until: jailedUntil(info),
                tombstoned: !!info?.tombstoned,
                unread: !validator,
              }
            : row,
        );
      });
    }),
  );
  if (mine !== run) return;
  reading.value = false;
}

watch(watched, load, { immediate: true });
const timer = window.setInterval(() => {
  if (!reading.value) void load();
}, 60000);
onUnmounted(() => {
  run++;
  window.clearInterval(timer);
});

/* ---------- adding ---------- */

const adding = ref(false);
const lane = ref(props.chain);
const keyword = ref('');
// What is ticked, by lane. Ticks survive choosing another lane in the dialog.
const picked = ref<Record<string, string[]>>({});
const candidates = ref<Validator[]>([]);
const finding = ref(false);
const pickedCount = computed(() => Object.values(picked.value).reduce((sum, list) => sum + list.length, 0));
const ticked = computed({
  get: () => picked.value[lane.value] || [],
  set: (list: string[]) => {
    picked.value = { ...picked.value, [lane.value]: list };
  },
});

const shown = computed(() => {
  const term = keyword.value.trim().toLowerCase();
  return candidates.value.filter((v) => !term || (v.description?.moniker || '').toLowerCase().includes(term));
});

function open() {
  picked.value = {};
  keyword.value = '';
  adding.value = true;
  find(lane.value);
}

// The bonded validators of a lane, once at a time: a lane chosen while another is being read is read itself.
let findingRun = 0;
async function find(chain: string) {
  const mine = ++findingRun;
  candidates.value = [];
  finding.value = true;
  const found = await read(chain, (client) => client.getStakingValidators('BOND_STATUS_BONDED'));
  if (mine !== findingRun || chain !== lane.value) return;
  candidates.value = found?.validators || [];
  finding.value = false;
}

function choose(chain: string) {
  if (chain === lane.value) return;
  lane.value = chain;
  keyword.value = '';
  find(chain);
}

function add() {
  const next = { ...watched.value };
  Object.entries(picked.value).forEach(([chain, addresses]) => {
    const kept = (next[chain] || []).filter((address) => !addresses.includes(address));
    next[chain] = [...kept, ...addresses];
  });
  watched.value = next;
  save();
  adding.value = false;
}

function remove(chain: string, address: string) {
  const rest = (watched.value[chain] || []).filter((item) => item !== address);
  const next = { ...watched.value };
  if (rest.length) next[chain] = rest;
  else delete next[chain];
  watched.value = next;
  save();
}

/* ---------- the rows as they read ---------- */

const statusOf = (row: Watched) => {
  if (row.tombstoned) return { text: 'Tombstoned', kind: 'chip--danger' };
  if (row.until > Date.now()) return { text: 'Jailed', kind: 'chip--danger' };
  const state = row.validator?.status;
  if (state === 'BOND_STATUS_BONDED') return { text: 'Active', kind: 'chip--live' };
  if (state === 'BOND_STATUS_UNBONDING') return { text: 'Unbonding', kind: 'chip--warn' };
  if (state === 'BOND_STATUS_UNBONDED') return { text: 'Unbonded', kind: '' };
  return { text: 'Not returned', kind: '' };
};

const laneCount = computed(() => Object.keys(watched.value).length);
const missedTotal = computed(() => rows.value.reduce((sum, row) => sum + (row.missed || 0), 0));
const jailed = computed(() => rows.value.filter((row) => row.until > Date.now() || row.validator?.jailed).length);
</script>

<template>
  <div>
    <PageHead :sub="`Validators from any ${edition.noun}, watched in one list. The list is kept in this browser, not on the chain.`">
      <template #default>My validators</template>
      <template #actions>
        <button type="button" class="btn btn-primary" @click="open"><Icon icon="mdi:plus" class="text-base" />Add validators</button>
      </template>
    </PageHead>

    <dl class="readout">
      <div>
        <dt>Watching</dt>
        <dd class="lead">{{ int(rows.length) }}<small> validator{{ rows.length === 1 ? '' : 's' }}</small></dd>
      </div>
      <div>
        <dt>{{ Noun }}s</dt>
        <dd>{{ int(laneCount) }}</dd>
      </div>
      <div>
        <dt>Missed in window</dt>
        <dd>{{ reading && !rows.some((row) => row.missed !== undefined) ? '—' : int(missedTotal) }}</dd>
      </div>
      <div>
        <dt>Jailed</dt>
        <dd>{{ int(jailed) }}</dd>
      </div>
    </dl>

    <div class="cols">
      <section class="panel">
        <div class="panel-h">
          <h2>Watched</h2>
          <span class="meta">{{
            reading ? `Reading each ${edition.noun}…` : `Read from each ${edition.noun}’s slashing module`
          }}</span>
        </div>
        <Empty v-if="!rows.length" icon="mdi:star-outline" title="No validators watched yet">
          Add validators from any {{ edition.noun }} and their signing is kept in one list here.
          <template #action>
            <button type="button" class="btn" @click="open"><Icon icon="mdi:plus" class="text-base" />Add validators</button>
          </template>
        </Empty>
        <div v-else class="tscroll">
          <table class="tbl">
            <thead>
              <tr>
                <th scope="col">{{ Noun }}</th>
                <th scope="col">Validator</th>
                <th scope="col">Status</th>
                <th scope="col" class="r">Missed</th>
                <th scope="col" class="r">Window</th>
                <th scope="col" class="r"><span class="sr-only">Stop watching</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in rows" :key="`${row.chain}-${row.address}`">
                <td>
                  <RouterLink class="id" :to="`/${row.chain}/uptime`">{{ chainTitle(dashboard.chains[row.chain]) }}</RouterLink>
                </td>
                <td>
                  <ValidatorWho v-if="row.validator" :validator="row.validator" :to="row.chain === chain ? undefined : ''" />
                  <span v-else class="mono">{{ row.address }}</span>
                </td>
                <td><span class="chip" :class="statusOf(row).kind">{{ statusOf(row).text }}</span></td>
                <td class="r num" :class="{ 't-warn': row.missed, dim: !row.missed }">{{ row.missed === undefined ? '—' : int(row.missed) }}</td>
                <td class="r num">
                  <span v-if="row.uptime === null" class="dim">{{ row.unread ? 'Not answering' : '—' }}</span>
                  <template v-else>
                    {{ percent(row.uptime) }}
                    <span v-if="row.until" class="dim"> · jailed until {{ clock(row.until) }}</span>
                  </template>
                </td>
                <td class="r">
                  <button type="button" class="btn btn-sm" :aria-label="`Stop watching ${row.validator?.description?.moniker || row.address}`" @click="remove(row.chain, row.address)">
                    Remove
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="panel-f">
          <span>
            <template v-if="missedTotal || jailed">{{ missedTotal }} missed in the {{ edition.noun }}s’ windows · {{ jailed }} jailed. </template>Open a {{ edition.noun }} to see its validators block by block.
          </span>
          <button type="button" class="linklike" @click="load">Read again</button>
        </div>
      </section>
    </div>

    <div class="modal" :class="{ 'modal-open': adding }" role="dialog" aria-modal="true" aria-labelledby="watch-title">
      <div class="modal-box">
        <div class="flex w-full flex-col gap-3">
        <div class="flex items-center justify-between">
          <h2 id="watch-title" class="text-base font-semibold">Add validators</h2>
          <button type="button" class="btn btn-circle btn-sm" aria-label="Close" @click="adding = false">
            <Icon icon="mdi:close" class="text-base" />
          </button>
        </div>
        <div class="seg self-start" role="group" :aria-label="Noun">
          <button v-for="name in lanes" :key="name" type="button" :aria-pressed="lane === name" @click="choose(name)">
            {{ chainTitle(dashboard.chains[name]) }}
          </button>
        </div>
        <input v-model="keyword" class="input input-sm w-full" type="search" placeholder="Filter validators" aria-label="Filter validators" />
        <div class="max-h-72 overflow-y-auto">
          <Empty v-if="!finding && !shown.length" icon="mdi:account-supervisor-circle" title="No validators returned">
            {{ chainTitle(dashboard.chains[lane]) }} did not return its active set{{ keyword ? ` for “${keyword}”` : '' }}.
          </Empty>
          <ul v-else class="list">
            <li v-for="v in shown" :key="v.operator_address" class="li">
              <label class="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                <input v-model="ticked" type="checkbox" class="checkbox" :value="v.operator_address" />
                <ValidatorWho :validator="v" :to="''" />
              </label>
              <span v-if="isWatched(lane, v.operator_address)" class="li-side dim">Watched</span>
            </li>
          </ul>
        </div>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn" @click="adding = false">Cancel</button>
          <button type="button" class="btn btn-primary" :disabled="!pickedCount" @click="add">
            {{ pickedCount ? `Add ${pickedCount}` : 'Add' }}
          </button>
        </div>
        </div>
      </div>
      <button type="button" class="modal-backdrop" aria-label="Close" @click="adding = false"></button>
    </div>
  </div>
</template>
