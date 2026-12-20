<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import PageHead from '@/components/PageHead.vue';
import { int } from '@/libs/format';
import { read } from '@/libs/verona';
import { catalog, coverage, endpoint, examples } from '@/libs/veronaGraphql';

const index = shallowRef<Awaited<ReturnType<typeof coverage>> | null>();
const fields = shallowRef<Awaited<ReturnType<typeof catalog>> | null>();
const checked = ref('');
const loading = ref(false);
const search = ref('');
const visible = computed(() =>
  fields.value?.filter((f) =>
    [f.name, f.returns, ...f.args]
      .join(' ')
      .toLowerCase()
      .includes(search.value.trim().toLowerCase())
  )
);
const spans = computed(() => {
  if (!index.value) return [];
  return [
    ...index.value.ranges.map((r) => ({ ...r, label: 'Indexed' })),
    ...index.value.gaps.map((r) => ({ ...r, label: 'Gap' })),
  ].sort((a, b) => b.startHeight - a.startHeight);
});
const height = ref('');
const lookup = computed(() => {
  if (!height.value || !index.value) return '';
  const n = Number(height.value);
  if (!/^[1-9]\d*$/.test(height.value) || !Number.isSafeInteger(n))
    return 'Enter a positive block height.';
  return index.value.ranges.some((r) => r.startHeight <= n && n <= r.endHeight)
    ? 'Indexed'
    : 'Outside indexed ranges';
});
const lifetime = new AbortController();
async function refresh() {
  if (loading.value) return;
  loading.value = true;
  const signal = lifetime.signal;
  await Promise.all([
    coverage(signal).then(
      (value) => {
        index.value = value;
        checked.value = new Date().toISOString().slice(11, 19) + ' UTC';
      },
      () => (index.value = null)
    ),
    catalog(signal).then(
      (value) => (fields.value = value),
      () => (fields.value = null)
    ),
  ]);
  loading.value = false;
}
onMounted(refresh);

const selected = ref(0);
const example = computed(() => examples[selected.value]);
const asCurl = ref(false);
const snippet = computed(() =>
  asCurl.value
    ? `curl '${endpoint}' \\\n  -H 'Content-Type: application/json' \\\n  --data '${JSON.stringify({ query: example.value.query })}'`
    : example.value.query
);
const result = ref('');
const running = ref(false);
let request: AbortController | undefined;
const feedback = ref('');
let reset: ReturnType<typeof setTimeout>;
async function copy(value: string, label: string) {
  clearTimeout(reset);
  try {
    await navigator.clipboard.writeText(value);
    feedback.value = label + ' copied';
  } catch {
    feedback.value = 'Select and copy the text manually.';
  }
  reset = setTimeout(() => (feedback.value = ''), 2500);
}
watch(selected, () => {
  request?.abort();
  running.value = false;
  result.value = '';
});
async function run() {
  const { signal } = (request = new AbortController());
  running.value = true;
  result.value = '';
  try {
    const reply = await read('/graphql', signal, example.value.query);
    if (!signal.aborted) result.value = JSON.stringify(reply, null, 2);
  } catch {
    if (!signal.aborted)
      result.value = 'The archive did not respond. Try again shortly.';
  } finally {
    if (!signal.aborted) running.value = false;
  }
}
onUnmounted(() => {
  lifetime.abort();
  request?.abort();
  clearTimeout(reset);
});
</script>
<route>{meta:{i18n:'graphql'}}</route>
<template>
  <div v-if="$route.params.chain === 'verona'" class="guide">
    <PageHead page="GraphQL" sub="Read-only archive · xion-mainnet-1">
      <template #actions>
        <button class="btn" :disabled="loading" @click="refresh">
          {{ loading ? 'Checking…' : 'Refresh archive' }}
        </button>
      </template>
    </PageHead>
    <div class="graphql-endpoint">
      <strong class="mono">POST</strong>
      <code>{{ endpoint }}</code>
      <button class="btn" @click="copy(endpoint, 'Endpoint')">
        Copy endpoint
      </button>
      <span class="mono muted">Content-Type: application/json</span>
    </div>
    <p class="copy-status" role="status">{{ feedback }}</p>
    <section class="panel">
      <div class="panel-h">
        <h2>Indexed blocks</h2>
        <span v-if="index" class="meta">Checked {{ checked }}</span>
      </div>
      <div class="panel-b">
        <p v-if="!index" role="status">
          {{
            index === null
              ? 'Coverage unavailable. Refresh to retry.'
              : 'Reading indexed ranges…'
          }}
        </p>
        <p v-else-if="!index.total">No indexed blocks yet.</p>
        <template v-else>
          <div class="coverage">
            <div>
              <p class="extent">
                <RouterLink :to="'/verona/block/' + index.ranges[0].startHeight"
                  >#{{ int(index.ranges[0].startHeight) }}</RouterLink
                >
                –
                <RouterLink
                  :to="'/verona/block/' + index.ranges.at(-1)?.endHeight"
                  >#{{ int(index.ranges.at(-1)?.endHeight) }}</RouterLink
                >
              </p>
              <p>
                {{ int(index.total) }} indexed blocks ·
                <span :class="{ 't-warn': index.gaps.length }">{{
                  index.gaps.length
                    ? int(index.gaps.length) +
                      (index.gaps.length === 1
                        ? ' internal gap'
                        : ' internal gaps')
                    : 'Continuous coverage'
                }}</span>
              </p>
            </div>
            <label
              >Check a height
              <input
                v-model.trim="height"
                inputmode="numeric"
                placeholder="Block height"
              />
              <span role="status">{{ lookup }}</span>
            </label>
          </div>
          <details v-if="spans.length > 1">
            <summary>View indexed ranges and gaps</summary>
            <div class="tscroll">
              <table class="tbl">
                <thead>
                  <tr>
                    <th>Coverage</th>
                    <th>First block</th>
                    <th>Last block</th>
                    <th>Blocks</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="r in spans" :key="r.startHeight">
                    <td :class="{ 't-warn': r.label === 'Gap' }">
                      {{ r.label }}
                    </td>
                    <td>{{ int(r.startHeight) }}</td>
                    <td>{{ int(r.endHeight) }}</td>
                    <td>{{ int(r.endHeight - r.startHeight + 1) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </details>
        </template>
      </div>
    </section>
    <div class="workbench">
      <section class="panel">
        <div class="panel-h">
          <h2>Examples</h2>
          <div class="seg" role="group" aria-label="Example format">
            <button :aria-pressed="!asCurl" @click="asCurl = false">
              GraphQL
            </button>
            <button :aria-pressed="asCurl" @click="asCurl = true">cURL</button>
          </div>
        </div>
        <div class="panel-b">
          <select v-model="selected" aria-label="Choose an example">
            <option v-for="(item, i) in examples" :key="item.title" :value="i">
              {{ item.title }}
            </option>
          </select>
          <p class="muted hint-text">{{ example.note }}</p>
          <pre><code>{{snippet}}</code></pre>
          <div class="tools">
            <button class="btn btn-primary" :disabled="running" @click="run">
              {{ running ? 'Running…' : 'Run example' }}
            </button>
            <button class="btn" @click="copy(snippet, 'Example')">
              Copy {{ asCurl ? 'cURL' : 'query' }}
            </button>
          </div>
          <div v-if="result">
            <h3 class="hint-text" role="status">Response</h3>
            <pre tabindex="0">{{ result }}</pre>
          </div>
        </div>
      </section>
      <section class="panel">
        <div class="panel-h">
          <h2>Available queries</h2>
          <span v-if="fields" class="meta"
            >{{ visible?.length }} of {{ fields.length }}</span
          >
        </div>
        <div class="panel-b">
          <p v-if="!fields" role="status">
            {{
              fields === null
                ? 'Live schema unavailable. Refresh to retry.'
                : 'Reading the schema…'
            }}
          </p>
          <template v-else>
            <input
              type="search"
              v-model="search"
              aria-label="Filter queries"
              placeholder="Search by query, argument or type"
            />
            <p class="muted hint-text">
              Expand a query to see its arguments and return fields. An
              exclamation mark means the value cannot be null. Data depends on
              archive coverage.
            </p>
            <p v-if="!visible?.length">No matching queries.</p>
            <details v-for="field in visible" :key="field.name">
              <summary>
                <strong class="mono">{{ field.name }}</strong>
                <span class="muted mono">{{ field.returns }}</span>
              </summary>
              <p v-if="field.description">{{ field.description }}</p>
              <h3>Arguments</h3>
              <code>{{ field.args.join(', ') || 'None' }}</code>
              <template v-if="field.selections.length"
                ><h3>Return fields</h3>
                <code>{{ field.selections.join(', ') }}</code></template
              >
            </details>
          </template>
        </div>
      </section>
    </div>
  </div>
</template>
<style scoped>
.guide {
  overflow-wrap: anywhere;
}
.graphql-endpoint,
.tools,
.coverage,
.coverage label {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.graphql-endpoint {
  border-block: 1px solid hsl(var(--line-strong));
  padding: 14px 0;
}
.graphql-endpoint strong {
  letter-spacing: 0.1em;
  color: hsl(var(--link));
}
.graphql-endpoint code {
  font-size: 15px;
}
.graphql-endpoint span {
  margin-left: auto;
}
.copy-status:not(:empty) {
  position: fixed;
  bottom: 20px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 50;
  background: hsl(var(--text));
  color: hsl(var(--panel));
  padding: 0.6rem 1rem;
  border-radius: 4px;
}
.guide > .panel,
.workbench {
  margin-top: 16px;
}
.coverage {
  justify-content: space-between;
}
.extent {
  font: 600 clamp(18px, 2.2vw, 30px)/1.3 var(--serif);
  margin-bottom: 4px;
}
.workbench {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}
input,
select {
  width: 100%;
  min-width: 0;
  border: 1px solid hsl(var(--line-strong));
  border-radius: 4px;
  background: hsl(var(--panel));
  color: hsl(var(--text));
  padding: 8px 10px;
  font-size: 14px;
}
.coverage input {
  width: 150px;
}
pre code {
  background: transparent;
  padding: 0;
  font: inherit;
}
pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  overflow: auto;
  max-height: 420px;
  background: #152343;
  color: #e2eefb;
  padding: 18px;
  line-height: 1.65;
  font-size: 13px;
  border-radius: 4px;
}
.tools {
  margin-top: 14px;
}
.hint-text {
  margin: 12px 0;
}
details {
  border-top: 1px solid hsl(var(--line));
  padding: 12px 0;
}
summary {
  cursor: pointer;
  color: hsl(var(--link));
}
summary span {
  font-size: 11px;
  margin-left: 8px;
}
details[open] summary {
  margin-bottom: 10px;
}
details h3 {
  margin: 10px 0 4px;
  font-weight: 700;
}
@media (max-width: 820px) {
  .workbench {
    grid-template-columns: minmax(0, 1fr);
  }
  .graphql-endpoint span {
    margin-left: 0;
  }
  .graphql-endpoint code {
    font-size: 13px;
  }
  .graphql-endpoint {
    gap: 8px;
  }
  .extent {
    font-size: 18px;
  }
}
</style>
