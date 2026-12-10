<script lang="ts" setup>
import { Icon } from '@iconify/vue';
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import { useBlockchain } from '@/stores';
import { useSearch } from '@/stores/useSearch';
const router = useRouter();
const blockchain = useBlockchain();
// A page can open the search as well, through the store.
const search = useSearch();
const show = computed(() => search.open);
const query = ref('');
const error = ref('');
const input = ref<HTMLInputElement | null>(null);
const keys = /Mac/.test(navigator.userAgent) ? '⌘ K' : 'Ctrl K';

const chain = computed(() => blockchain.chainName);

async function open() {
  error.value = '';
  search.show();
  await nextTick();
  input.value?.focus();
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
    error.value = 'Open a lane first. Search covers one lane at a time.';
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
  <button type="button" class="oceanbtn searchbtn" title="Search" :aria-expanded="show" @click="open">
    <Icon icon="mdi:magnify" class="text-base" />
    <span class="bt ph">Search height, hash or address</span>
    <span class="keycap">{{ keys }}</span>
  </button>

  <div v-if="show" class="scrim" @click="close">
    <form class="dialog" role="search" @click.stop @submit.prevent="confirm">
      <div class="dialog-input">
        <Icon icon="mdi:magnify" class="text-lg dim" />
        <input
          ref="input"
          v-model="query"
          type="text"
          autocomplete="off"
          spellcheck="false"
          :placeholder="chain ? `Search ${chain} for a block height, transaction hash or address` : 'Open a lane first: search covers one lane at a time'"
          aria-label="Search"
        />
        <span class="keycap">Esc</span>
      </div>
      <div v-if="error" class="px-4 pt-3 t-warn">{{ error }}</div>
      <div class="dialog-b">
        <p v-if="chain">
          Searches <strong>{{ chain }}</strong
          >. A block height opens the block, a transaction hash opens the transaction, an account address opens the
          account.
        </p>
        <p v-else>
          Search covers one lane at a time. Open a lane from the rail, or search from a lane’s page.
        </p>
      </div>
    </form>
  </div>
</template>
