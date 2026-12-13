<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useBlockchain } from '@/stores';
import { useWasmStore } from '@/modules/[chain]/cosmwasm/WasmStore';
import type { CodeInfo } from '@/modules/[chain]/cosmwasm/types';
import { useCopy } from '@/composables/useCopy';
import { Icon } from '@/plugins/icons';
import { clock, int, shortHash } from '@/libs/format';
import { verifiedWasm } from '@/libs/wasm';

const props = defineProps<{ chain: string; id: string }>();
const blockchain = useBlockchain();
const client = useWasmStore().wasmClient;
const copy = useCopy();
const info = ref<CodeInfo>();
const loading = ref(true);
const upload = ref<{ height: string; hash: string } | null>();
const time = ref('');
const downloading = ref(false);
const notice = ref('');
const allowed = computed(() => {
  const rule = info.value?.instantiate_permission;
  return rule?.addresses?.length ? rule.addresses : rule?.address ? [rule.address] : [];
});
let cached = '';
let active = true;
onUnmounted(() => { active = false; });

async function load() {
  loading.value = true;
  try {
    // Older wasmd versions only serve metadata together with the bytecode.
    const meta = await client.getWasmCodeInfo(props.id).catch(() => null);
    if (meta?.checksum && meta.code_id === props.id) {
      info.value = { ...meta, data_hash: meta.checksum };
    } else {
      const full = await client.getWasmCodeById(props.id);
      if (full.code_info?.code_id === props.id) {
        info.value = full.code_info;
        cached = full.data;
      }
    }
  } catch {
    info.value = undefined;
  } finally {
    loading.value = false;
  }
}

onMounted(load);
onMounted(async () => {
  const node = blockchain.node;
  const result = await node.indexed(`store_code.code_id='${props.id}'`, 1, 1);
  const item = result?.items[0];
  upload.value = item ? { hash: item.hash, height: item.height } : null;
  if (item) time.value = clock(await node.time(Number(item.height)).catch(() => NaN));
});

async function download() {
  if (!info.value || downloading.value) return;
  downloading.value = true;
  notice.value = '';
  try {
    let data = cached;
    if (!data) {
      const full = await client.getWasmCodeById(props.id);
      if (full.code_info?.code_id !== props.id) throw new Error('Wrong code ID');
      data = full.data;
    }
    if (!active) return;
    const bytes = verifiedWasm(data, info.value.data_hash);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/wasm' }));
    link.download = `${blockchain.current?.chainId || props.chain}-code-${props.id}.wasm`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    notice.value = `${int(bytes.length)} bytes · SHA-256 verified`;
  } catch {
    notice.value = 'Could not fetch or verify the Wasm file. Download cancelled.';
  } finally {
    downloading.value = false;
  }
}
</script>

<template>
  <div class="cols">
    <section class="panel">
      <div class="panel-h">
        <h2>Code details</h2>
        <button class="btn btn-primary" type="button" :disabled="!info?.data_hash || downloading" @click="download">
          <Icon icon="mdi:download" class="text-base" />{{ downloading ? 'Verifying…' : 'Download .wasm' }}
        </button>
      </div>
      <div v-if="loading" class="panel-b dim">Reading code…</div>
      <div v-else-if="!info" class="panel-b">Code details unavailable. <button class="btn btn-sm" @click="load">Retry</button></div>
      <dl v-else class="kv panel-b">
        <dt>Uploaded by</dt>
        <dd><RouterLink class="id" :to="`/${chain}/account/${info.creator}`">{{ info.creator }}</RouterLink></dd>
        <dt>Upload</dt>
        <dd v-if="upload">
          <RouterLink class="id" :to="`/${chain}/tx/${upload.hash}`" :title="upload.hash">{{ shortHash(upload.hash) }}</RouterLink>
          · Block <RouterLink class="id" :to="`/${chain}/block/${upload.height}`">{{ int(upload.height) }}</RouterLink>
          <span v-if="time" class="dim"> · {{ time }}</span>
        </dd>
        <dd v-else class="dim">{{ upload === undefined ? 'Looking up transaction…' : 'Transaction unavailable in the index' }}</dd>
        <dt>Can instantiate</dt>
        <dd>
          {{ allowed.length ? 'Allowed addresses' : info.instantiate_permission?.permission || 'Unknown' }}
          <RouterLink v-for="who in allowed" :key="who" class="id block" :to="`/${chain}/account/${who}`">{{ who }}</RouterLink>
        </dd>
        <dt>SHA-256</dt>
        <dd class="mono">
          {{ info.data_hash }}
          <button type="button" class="copy" aria-label="Copy SHA-256" @click="copy(info.data_hash)"><Icon icon="mdi:content-copy" class="text-sm" /></button>
        </dd>
      </dl>
      <div v-if="notice" class="panel-f" role="status">{{ notice }}</div>
    </section>
  </div>
</template>

<style scoped>
dd, dd .id { white-space: normal; overflow-wrap: anywhere; }
</style>
