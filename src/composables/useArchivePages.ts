import { ref, shallowRef, watch, type ComputedRef } from 'vue';

type LoadPage<T> = (cursor: string, signal: AbortSignal) => Promise<{ rows: T[]; next: string }>;

// Changing a report filter discards its cursor. A failed later page can be retried in place.
export function useArchivePages<T>(request: ComputedRef<LoadPage<T> | undefined>) {
  const rows = shallowRef<T[]>([]);
  const next = ref('');
  const state = ref<'loading' | 'ready' | 'failed'>('loading');
  const attempt = ref(0);
  let cursor = '';
  watch([request, attempt], async ([load], previous, cleanup) => {
    if (load !== previous?.[0]) {
      rows.value = [];
      next.value = '';
      cursor = '';
    }
    state.value = 'loading';
    if (!load) return;
    const controller = new AbortController();
    cleanup(() => controller.abort());
    try {
      const page = await load(cursor, controller.signal);
      if (controller.signal.aborted) return;
      rows.value = cursor ? [...rows.value, ...page.rows] : page.rows;
      next.value = page.next;
      state.value = 'ready';
    } catch {
      if (!controller.signal.aborted) state.value = 'failed';
    }
  }, { immediate: true });
  function more() {
    if (state.value !== 'ready' || !next.value) return;
    cursor = next.value;
    attempt.value++;
  }
  return { rows, state, next, more, retry: () => attempt.value++ };
}
