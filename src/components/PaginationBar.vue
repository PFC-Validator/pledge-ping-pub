<script lang="ts" setup>
import { computed, ref, watch } from 'vue';

// The pages of a list the API returns a page at a time. Near the ends every page is offered; in a long list only
// the pages around the current one.
const props = defineProps({
  total: { type: String },
  limit: { type: Number },
  // The page the list is on, where the list keeps track of it itself, as one read from a node's index does. Left
  // out, the bar keeps track of the page.
  page: { type: Number, default: 0 },
  callback: { type: Function, required: true },
});
const current = ref(props.page || 1);
const showSize = 3;
const pages = computed(() => {
  const pages: { on: boolean; page: number }[] = [];
  const total = Number(props.total || 0);
  if (total > 0 && props.limit && total > props.limit) {
    let page = 0;
    while (true) {
      if (page * props.limit >= total) break;
      page += 1;
      if (total / props.limit > 10 && page > showSize && page < total / props.limit - showSize + 1) {
        if (!(page >= current.value - 1 && page <= current.value + 1)) {
          continue;
        }
      }
      pages.push({ on: page === current.value, page });
    }
  }
  return pages;
});

// A new list starts again at its first page, unless the list says which page it is on.
watch(
  () => props.total,
  () => {
    if (!props.page) current.value = 1;
  },
);
watch(
  () => props.page,
  (page) => {
    if (page) current.value = page;
  },
);

function gotoPage(pageNum: number) {
  current.value = pageNum;
  props.callback(pageNum);
}
</script>
<template>
  <div v-if="pages.length" class="pager">
    <button
      v-for="{ page, on } in pages"
      :key="page"
      type="button"
      class="btn btn-sm"
      :class="{ 'btn-primary': on }"
      :aria-current="on ? 'page' : undefined"
      @click="gotoPage(page)"
    >
      {{ page }}
    </button>
  </div>
</template>
