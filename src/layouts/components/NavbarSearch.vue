<script lang="ts" setup>
import { Icon } from '@/plugins/icons';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { useBlockchain, useBookmarks } from '@/stores';
import { useLanes } from '@/stores/useLanes';
import { useLaneContext } from '@/composables/useLaneContext';
import { useSearch } from '@/stores/useSearch';
import type { Bookmark } from '@/stores/useBookmarks';
import { edition } from '@/libs/edition';
const router = useRouter();
const blockchain = useBlockchain();
// The addresses a reader saved from an account's or a validator's page.
const bookmarks = useBookmarks();
// A page can open the search as well, through the store.
const search = useSearch();
const show = computed(() => search.open);
const query = ref('');
const error = ref('');
const input = ref<HTMLInputElement | null>(null);
const keys = /Mac/.test(navigator.userAgent) ? '⌘ K' : 'Ctrl K';

const { home } = useLaneContext();
const lanes = useLanes();
const chosen = ref('');
const chooseLane = computed(() => edition.lineage && home.value);
const chain = computed(() => chooseLane.value ? chosen.value : blockchain.chainName);
const dialog = ref<HTMLDialogElement | null>(null);
watch(show, async (visible) => {
  if (!visible) {
    dialog.value?.close();
    return;
  }
  error.value = '';
  if (!lanes.lanes.some(item => item.chainName === chosen.value)) {
    chosen.value = lanes.lanes.find(item => item.live)?.chainName || lanes.lanes[0]?.chainName || '';
  }
  await nextTick();
  if (show.value) {
    dialog.value?.showModal();
    input.value?.focus();
  }
});

// Where a saved address leads: a validator's operator address to the validator, any other to its account.
function openSaved(row: Bookmark) {
  close();
  router.push(row.address.includes('valoper') ? `/${row.chain}/staking/${row.address}` : `/${row.chain}/account/${row.address}`);
}

function open() {
  search.show();
}

function close() {
  search.hide();
}

function onKeydown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    show.value ? close() : open();
  } else if (event.key === 'Escape') {
    close();
  }
}

onMounted(() => document.addEventListener('keydown', onKeydown));
onUnmounted(() => document.removeEventListener('keydown', onKeydown));

function confirm() {
  error.value = '';
  if (!chain.value) {
    error.value = `Open a ${edition.noun} first. Search covers one ${edition.noun} at a time.`;
    return;
  }
  // Trim, and drop the leading '#' or '0x' that people copy with a height.
  const key = query.value.trim().replace(/^#/, '').replace(/^0x/i, '');
  if (!key) {
    error.value = 'Enter a block height, a transaction hash or an account address.';
    return;
  }
  if (/^\d+$/.test(key)) {
    router.push({ path: `/${chain.value}/block/${key}` });
  } else if (/^[A-F\d]{64}$/i.test(key)) {
    router.push({ path: `/${chain.value}/tx/${key.toUpperCase()}` });
  } else if (/^[a-z\d]+1[a-z\d]{38,58}$/.test(key)) {
    router.push({ path: `/${chain.value}/account/${key}` });
  } else {
    error.value = 'That is not a block height, a transaction hash or an account address.';
    return;
  }
  close();
}
</script>

<template>
  <button type="button" class="oceanbtn" :class="chooseLane ? 'oceanbtn--icon' : 'searchbtn'" aria-label="Search" title="Search" :aria-expanded="show" @click="open">
    <Icon icon="mdi:magnify" class="text-base" />
    <span v-if="!chooseLane" class="bt ph">Search height, hash or address</span>
    <span v-if="!chooseLane" class="keycap">{{ keys }}</span>
  </button>

  <dialog ref="dialog" class="search-modal" aria-label="Explorer search" @cancel.prevent="close" @click.self="close">
    <form v-if="show" class="dialog" role="search" @click.stop @submit.prevent="confirm">
      <div class="search-heading">
        <label v-if="chooseLane">Search in
          <select v-model="chosen" @change="error = ''">
            <option v-for="item in lanes.lanes" :key="item.chainName" :value="item.chainName">
              Pledge {{ item.version }} · {{ item.tag }}
            </option>
          </select>
        </label>
        <strong v-else>{{ chain }}</strong>
        <button type="button" class="btn" @click="close">Close</button>
      </div>
      <div class="dialog-input">
        <Icon icon="mdi:magnify" class="text-lg dim" />
        <input
          ref="input"
          v-model="query"
          type="text"
          autocomplete="off"
          spellcheck="false"
          placeholder="Block height, transaction hash or address"
          @input="error = ''"
          aria-label="Search"
        />
        <button type="submit" class="btn btn-primary">Search</button>
      </div>
      <!-- What the reader saved, kept in their browser. -->
      <div v-if="bookmarks.rows.length" class="dialog-list">
        <button
          v-for="row in bookmarks.rows"
          :key="`${row.chain}|${row.address}`"
          type="button"
          class="dialog-row"
          @click="openSaved(row)"
        >
          <Icon icon="mdi:star" class="text-sm t-warn" />
          <span class="li-main">
            <span class="li-title">{{ row.name }}</span>
            <span class="li-sub mono">{{ row.address }}</span>
          </span>
          <span class="chip">{{ row.chain }}</span>
          <span role="button" class="copy" title="Stop keeping this address" @click.stop="bookmarks.toggle(row.chain, row.address, row.name)">
            <Icon icon="mdi:close" class="text-sm" />
          </span>
        </button>
      </div>
      <div v-if="error" role="alert" class="px-4 pt-3 t-warn">{{ error }}</div>
      <div class="dialog-b">
        <p v-if="chain">
          Searches <strong>{{ chain }}</strong
          >. A block height opens the block, a transaction hash opens the transaction, an account address opens the
          account.
        </p>
        <p v-else>
          Search covers one {{ edition.noun }} at a time. Open a {{ edition.noun }} from the rail, or search from
          its page.
        </p>
      </div>
    </form>
  </dialog>
</template>
