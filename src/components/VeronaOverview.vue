<script setup lang="ts">
import { computed, onMounted, onUnmounted, shallowRef, ref } from 'vue';
import { snapshot, extend } from '@/libs/veronaReader';
import { int } from '@/libs/format';
const sample = shallowRef<Awaited<ReturnType<typeof snapshot>>>();
const failed = ref(false);
const sponsored = computed(
  () => sample.value?.rows.filter((r) => r.fees.length).length
);
const registrations = computed(
  () => sample.value?.rows.flatMap((r) => r.registrations).length
);
const controller = new AbortController();
onUnmounted(() => controller.abort());
onMounted(async () => {
  const { signal } = controller;
  try {
    sample.value = await extend(await snapshot(1, signal), signal, 1);
  } catch {
    failed.value = true;
  }
});
</script>
<template>
  <section class="vista">
    <div>
      <p class="seal">Mainnet · xion-mainnet-1</p>
      <h1>Verona</h1>
      <nav aria-label="Verona activity">
        <RouterLink to="/verona/insights?view=accounts"
          ><strong>{{ registrations ?? '—' }}</strong> Meta-accounts created
          ↗</RouterLink
        >
        <RouterLink to="/verona/insights?view=sponsors"
          ><strong>{{ sponsored ?? '—' }}</strong> Sponsored transactions
          ↗</RouterLink
        >
      </nav>
    </div>
    <div class="ledger">
      <template v-if="sample">
        <p>
          {{ sample.rows.length }} recent transactions · through #{{
            int(sample.last)
          }}
        </p>
        <div class="marks" aria-hidden="true">
          <i
            v-for="row in sample.rows"
            :key="row.hash"
            :class="{
              paid: row.fees.length,
              created: row.registrations.length,
            }"
          ></i>
        </div>
        <p>
          One mark per transaction · Blue for sponsorship · Gold for
          registration
        </p>
        <p>
          {{ sample.end.slice(0, 16).replace('T', ' ') }} UTC ·
          {{ sample.partial ? 'Partial archive' : 'Within 24h' }}
        </p>
      </template>
      <p v-else>
        {{
          failed ? 'Recent activity unavailable' : 'Reading recent activity…'
        }}
      </p>
    </div>
  </section>
</template>
<style scoped>
.vista {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2rem;
  align-items: center;
  background: linear-gradient(115deg, #f1eadb 2%, #dfebed 53%, #bad2e2);
  color: #19264b;
  padding: clamp(20px, 3vw, 44px);
  margin-bottom: 18px;
  border-block: 1px solid #ab9b7d;
  position: relative;
  isolation: isolate;
  overflow: hidden;
}
.vista::before {
  content: '';
  position: absolute;
  z-index: -1;
  inset: 12% 45% -60% 20%;
  border-radius: 50% 50% 0 0;
  border: 1px solid #b2935d55;
  box-shadow:
    0 0 0 6px #ffffff30,
    0 0 0 7px #b2935d45,
    0 0 0 25px #ffffff20,
    0 0 0 26px #b2935d55;
}
.seal {
  font-size: 11px;
  letter-spacing: 0.17em;
  text-transform: uppercase;
  font-weight: 700;
}
h1 {
  font: 600 clamp(48px, 5vw, 78px)/1.1 var(--serif);
  letter-spacing: -0.045em;
}
nav {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem 2rem;
  margin-top: 1rem;
}
a {
  color: inherit;
  font-weight: 600;
}
strong {
  display: block;
  font: 600 30px/1.2 var(--serif);
}
.ledger {
  font-size: 12px;
  line-height: 1.6;
}
.ledger p:first-child {
  font-weight: 700;
  font-size: 14px;
}
.marks {
  display: grid;
  grid-template-columns: repeat(20, 1fr);
  gap: 5px;
  margin: 12px 0;
}
i {
  height: 13px;
  background: #8899a8;
  border-radius: 8px 8px 1px 1px;
}
.paid {
  background: #264980;
}
.created {
  border-bottom: 5px solid #b87a18;
}
@media (max-width: 900px) {
  .vista {
    grid-template-columns: 1fr;
    gap: 20px;
  }
  nav {
    gap: 10px;
    font-size: 11px;
  }
  .marks {
    gap: 3px;
  }
  i {
    height: 10px;
  }
}
</style>
