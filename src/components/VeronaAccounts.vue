<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useBlockchain } from '@/stores';
import { decodeAddress } from '@/libs/address';
import type { summarize } from '@/libs/veronaActivity';
import { lcd, short, units } from '@/libs/veronaReader';
const props = defineProps<{ registrations: ReturnType<typeof summarize>['registrations']; ready: boolean }>();
const route = useRoute(),
  router = useRouter(),
  chain = useBlockchain();
const addr = computed(() => String(route.query.address || ''));
const draft = ref(addr.value);
const selected = computed(() => props.registrations.find((r) => r.address === addr.value));
const inspect = (address: string) =>
  router.push({ query: { view: 'accounts', address: address.trim() || undefined } });
const valid = computed(() => {
  try {
    return decodeAddress(addr.value).prefix === 'xion';
  } catch {
    return false;
  }
});
type Coin = { denom: string; amount: string };
type Allowance = {
  '@type': string;
  allowance?: Allowance;
  allowances?: Allowance[];
  period?: string;
  period_spend_limit?: Coin[];
  period_can_spend?: Coin[];
  period_reset?: string;
  basic?: Allowance;
  expiration?: string;
  spend_limit?: Coin[];
  contract_addresses?: string[];
  allowed_messages?: string[];
};
type Grant = {
  grantee: string;
  expiration?: string;
  authorization: {
    '@type': string;
    msg?: string;
    grants?: { contract: string; limit?: { '@type': string; amounts?: Coin[] }; filter?: { '@type': string } }[];
  };
};
const allowances = ref<{ granter: string; allowance: Allowance }[] | null>();
const permissions = ref<Grant[] | null>();
const accountType = ref<string>();
const next = ref({ allowances: '', grants: '' });
const busy = ref(false);
const failed = ref(false);
let request: AbortSignal;
async function loadGrants(key: 'allowances' | 'grants', signal: AbortSignal) {
  const cursor = next.value[key];
  const path =
    key === 'allowances' ? '/cosmos/feegrant/v1beta1/allowances/' : '/cosmos/authz/v1beta1/grants/granter/';
  const params = cursor ? '?pagination.key=' + encodeURIComponent(cursor) : '';
  try {
    const result = await lcd(chain.endpoint.address, path + addr.value + params, signal);
    if (signal.aborted) return;
    if (!Array.isArray(result[key])) throw Error('Missing grants');
    next.value[key] = result.pagination?.next_key || '';
    if (key === 'allowances') allowances.value = [...(allowances.value || []), ...result.allowances];
    else permissions.value = [...(permissions.value || []), ...result.grants];
  } catch {
    if (signal.aborted) return;
    if (cursor) failed.value = true;
    else if (key === 'allowances') allowances.value = null;
    else permissions.value = null;
  }
}
async function more() {
  const signal = request;
  busy.value = true;
  failed.value = false;
  await Promise.all(
    (['allowances', 'grants'] as const).filter((k) => next.value[k]).map((k) => loadGrants(k, signal))
  );
  if (!signal.aborted) busy.value = false;
}
const label = (type?: string) => type?.split('.').pop() || 'Unknown';
const coins = (cs?: Coin[]) =>
  cs
    ?.map((c) =>
      c.denom === 'uxion' && /^\d+$/.test(c.amount)
        ? units(BigInt(c.amount)) + ' VERONA'
        : c.amount + ' ' + c.denom
    )
    .join(', ') || '—';
function limits(a: Allowance): string[] {
  const out = [label(a['@type'])];
  if (a.period) {
    out.push('Period cap ' + coins(a.period_spend_limit) + ' per ' + (a.period === '86400s' ? 'day' : a.period));
    const reset = Date.parse(a.period_reset || '');
    if (reset <= Date.now()) out.push('Period resets on next use');
    else {
      out.push('Stored remainder ' + (a.period_can_spend?.length ? coins(a.period_can_spend) : 'none listed'));
      if (a.period_reset) out.push('Reset ' + a.period_reset);
    }
  }
  if (a.spend_limit?.length) out.push('Spend limit ' + coins(a.spend_limit));
  if (a.basic?.spend_limit?.length) out.push('Total limit ' + coins(a.basic.spend_limit));
  if (a.expiration || a.basic?.expiration) out.push('Expires ' + (a.expiration || a.basic?.expiration));
  if (a.allowed_messages?.length) out.push(a.allowed_messages.join(', '));
  if (a.contract_addresses?.length) out.push('Contracts ' + a.contract_addresses.join(', '));
  return out.concat(a.allowance ? limits(a.allowance) : [], ...(a.allowances || []).map(limits));
}
watch(
  [addr, () => chain.endpoint?.address],
  ([address, endpoint], _, cleanup) => {
    draft.value = address;
    allowances.value = undefined;
    permissions.value = undefined;
    accountType.value = undefined;
    next.value = { allowances: '', grants: '' };
    busy.value = false;
    failed.value = false;
    if (!endpoint || !valid.value) return;
    const c = new AbortController();
    cleanup(() => c.abort());
    const get = (path: string) => lcd(endpoint, path + address, c.signal);
    get('/cosmos/auth/v1beta1/accounts/')
      .then((r) => {
        if (!c.signal.aborted) accountType.value = label(r.account['@type']);
      })
      .catch(() => {
        if (!c.signal.aborted) accountType.value = 'Account type unavailable';
      });
    request = c.signal;
    void loadGrants('allowances', c.signal);
    void loadGrants('grants', c.signal);
  },
  { immediate: true }
);
</script>
<template>
  <div class="cols">
    <section class="panel">
      <div class="panel-h">
        <h2>Inspect an account</h2>
        <span class="meta">Current chain state</span>
      </div>
      <form class="panel-b lookup" @submit.prevent="inspect(draft)">
        <input class="input mono" aria-label="Xion account" v-model="draft" placeholder="xion1…" /><button
          class="btn btn-primary"
        >
          Inspect
        </button>
      </form>
      <p v-if="addr && !valid" class="panel-b t-warn">Enter a valid Xion address.</p>
      <div v-if="valid" class="panel-b">
        <RouterLink class="mono" :to="'/verona/account/' + addr">{{ addr }}</RouterLink> ·
        {{ accountType || 'Reading…' }}
        <p v-if="selected">
          {{ selected.auth }} at registration ·
          <RouterLink :to="'/verona/cosmwasm/' + selected.code">Code #{{ selected.code }}</RouterLink> ·
          <RouterLink :to="'/verona/tx/' + selected.hash">Creation transaction</RouterLink>
        </p>
        <p v-else-if="ready" class="muted">No registration in the loaded history.</p>
        <button v-if="next.grants || next.allowances" :disabled="busy" class="btn" @click="more">
          {{ busy ? 'Reading…' : failed ? 'Retry loading more grants' : 'Load more grants' }}
        </button>
      </div>
    </section>
    <div class="cols cols-2" v-if="valid">
      <section class="panel">
        <div class="panel-h"><h2>Fee allowances received</h2></div>
        <div v-for="g in allowances || []" :key="g.granter" class="panel-b allowance">
          Sponsor <RouterLink :to="'/verona/account/' + g.granter">{{ short(g.granter) }}</RouterLink>
          <p v-for="(line, i) in limits(g.allowance)" :class="{ kind: line.endsWith('Allowance') }" :key="i">
            {{ line }}
          </p>
        </div>
        <p v-if="!allowances?.length" class="panel-b">
          {{
            allowances === null
              ? 'Allowances unavailable'
              : allowances
                ? 'No fee allowances reported.'
                : 'Reading…'
          }}
        </p>
        <p v-else class="panel-b muted">
          Each allowance has its own limits. The chain applies any pending reset when the next fee is charged.
        </p>
      </section>
      <section class="panel">
        <div class="panel-h"><h2>Permissions given</h2></div>
        <div v-for="(g, i) in permissions || []" :key="i" class="panel-b">
          <RouterLink :to="'/verona/account/' + g.grantee">{{ short(g.grantee) }}</RouterLink> ·
          {{ label(g.authorization['@type']) }}
          <p>{{ g.authorization.msg }}</p>
          <div v-for="(grant, j) in g.authorization.grants" :key="j">
            <RouterLink class="mono" :to="'/verona/account/' + grant.contract">{{ grant.contract }}</RouterLink>
            <p>
              {{ label(grant.filter?.['@type']) }} · {{ label(grant.limit?.['@type']) }}
              {{ coins(grant.limit?.amounts) }}
            </p>
          </div>
          <p class="muted">{{ g.expiration ? 'Expires ' + g.expiration : 'No expiry reported' }}</p>
        </div>
        <p v-if="!permissions?.length" class="panel-b">
          {{
            permissions === null
              ? 'Permissions unavailable'
              : permissions
                ? 'No authorizations reported.'
                : 'Reading…'
          }}
        </p>
      </section>
    </div>
    <section class="panel" v-if="ready">
      <div class="panel-h">
        <h2>Meta-account registrations</h2>
        <span class="meta">{{ registrations.length }} created · select an address to inspect</span>
      </div>
      <div v-if="registrations.length" class="tscroll scroll-y">
        <table class="tbl">
          <thead>
            <tr>
              <th>Account</th>
              <th>Authenticator at creation</th>
              <th>Code</th>
              <th>Creator</th>
              <th>Initial fee sponsor</th>
              <th>Transaction</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in registrations" :key="r.address">
              <td>
                <button
                  class="mono underline"
                  :aria-pressed="addr === r.address"
                  @click="inspect(r.address)"
                  :title="r.address"
                >
                  {{ short(r.address) }}
                </button>
              </td>
              <td>{{ r.auth }}</td>
              <td>
                <RouterLink :to="'/verona/cosmwasm/' + r.code">#{{ r.code }}</RouterLink>
              </td>
              <td>
                <RouterLink :to="'/verona/account/' + r.creator">{{ short(r.creator) }}</RouterLink>
              </td>
              <td>
                <RouterLink v-if="r.sponsor" :to="'/verona/account/' + r.sponsor">{{
                  short(r.sponsor)
                }}</RouterLink><span v-else>—</span>
              </td>
              <td>
                <RouterLink :to="'/verona/tx/' + r.hash">{{ short(r.hash) }}</RouterLink>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="panel-b">No registrations observed in this window.</p>
    </section>
  </div>
</template>
<style scoped>
.lookup {
  display: flex;
  gap: 0.6rem;
}
.lookup input {
  flex: 1;
  min-width: 0;
}
.kind {
  font-weight: 600;
  margin-top: 0.7rem;
}
.allowance p:not(.kind) {
  font-size: 0.8rem;
  line-height: 1.6;
}
</style>
