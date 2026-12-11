<script lang="ts" setup>
import { ref, watch } from 'vue';
import { Icon } from '@/plugins/icons';
import { useI18n } from 'vue-i18n';
import { usePopover } from '@/composables/usePopover';
import { edition } from '@/libs/edition';

const i18nLangs: Array<{ label: string; i18nLang: string }> = [
  {
    label: 'English',
    i18nLang: 'en',
  },
  {
    label: '中文',
    i18nLang: 'zh',
  },
  {
    label: 'Indonesian',
    i18nLang: 'id',
  },
  {
    label: '日本語',
    i18nLang: 'ja',
  },
  {
    label: '한국인',
    i18nLang: 'ko',
  },
  {
    label: 'Deutsch',
    i18nLang: 'de',
  },
  {
    label: 'Español',
    i18nLang: 'es',
  },
];

let locale = ref(useI18n({ useScope: 'global' }).locale);
watch(locale, (val) => {
  document.documentElement.setAttribute('lang', val as string);
});

let currentLang = ref(localStorage.getItem('lang') || 'en');

watch(currentLang, (val: string) => {
  document.documentElement.setAttribute('lang', val as string);
});

const anchor = ref<HTMLElement | null>(null);
const { open, panel, place, close, toggle } = usePopover(anchor);

const handleLangChange = (lang: string) => {
  locale.value = lang;
  currentLang.value = lang;
  localStorage.setItem('lang', lang);
  close();
};
</script>

<template>
  <button
    ref="anchor"
    type="button"
    class="oceanbtn oceanbtn--icon oceanbtn--ghost"
    title="Language"
    aria-label="Language"
    aria-haspopup="dialog"
    :aria-expanded="open"
    @click="toggle"
  >
    <Icon icon="mdi:web" class="text-base" />
  </button>

  <div v-if="open" ref="panel" class="pop" :style="place">
    <div class="pop-h">
      <div class="pop-title">Language</div>
      <div class="pop-sub">
        {{ edition.noun === 'lane' ? 'Lane' : 'Chain' }} names and figures stay in English. Untranslated text falls
        back to English.
      </div>
    </div>
    <div class="pop-list">
      <button
        v-for="lang in i18nLangs"
        :key="lang.i18nLang"
        type="button"
        class="pop-row"
        :aria-current="currentLang === lang.i18nLang ? 'true' : undefined"
        @click="handleLangChange(lang.i18nLang)"
      >
        <span class="grow">{{ lang.label }}</span>
        <Icon v-if="currentLang === lang.i18nLang" icon="mdi:check" class="text-base" />
      </button>
    </div>
  </div>
</template>
