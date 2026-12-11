<script setup lang="ts">
import { Icon } from '@/plugins/icons';
import { onMounted, computed } from 'vue';
import { useBaseStore } from '@/stores';

const themeMap: Record<string, string> = {
  system: 'mdi-laptop',
  light: 'mdi-weather-sunny',
  dark: 'mdi-weather-night',
};
const baseStore = useBaseStore();
const theme = computed(() => {
  return baseStore.theme;
});

const changeMode = (val?: 'dark' | 'light') => {
  let value: 'dark' | 'light' = 'dark';
  const currentValue: 'dark' | 'light' = val || theme.value;
  if (currentValue === 'dark') {
    value = 'light';
  }
  if (value === 'light') {
    document.documentElement.classList.add('light');
    document.documentElement.classList.remove('dark');
  } else {
    document.documentElement.classList.add('dark');
    document.documentElement.classList.remove('light');
  }
  document.documentElement.setAttribute('data-theme', value);
  window.localStorage.setItem('theme', value);
  baseStore.theme = value;
};

onMounted(() => {
  changeMode(theme.value === 'light' ? 'dark' : 'light');
});
</script>

<template>
  <button
    type="button"
    class="oceanbtn oceanbtn--icon oceanbtn--ghost"
    :title="theme === 'dark' ? 'Use the light theme' : 'Use the dark theme'"
    :aria-label="theme === 'dark' ? 'Use the light theme' : 'Use the dark theme'"
    @click="changeMode()"
  >
    <Icon :icon="themeMap?.[theme]" class="text-base" />
  </button>
</template>
