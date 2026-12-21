<script setup lang="ts">
import BrandMark from '@/components/BrandMark.vue';
import { edition, wordmark } from '@/libs/edition';

const buildVersion = __BUILD_VERSION__;
</script>

<template>
  <footer class="sitefooter">
    <RouterLink to="/" class="brand" :aria-label="`${wordmark} home`">
      <BrandMark />{{ edition.brand }}
    </RouterLink>
    <span v-if="edition.edition === 'verona'" class="footer-line"><b>P</b>ublic <b>F</b>acts. <b>C</b>learly.</span>
    <span v-else-if="edition.edition === 'phoenix'" class="footer-line"><b>P</b>hoenix. <b>F</b>orged by <b>C</b>ommunity.</span>
    <span v-else class="footer-line"><b>P</b>ractice <b>F</b>irst. <b>C</b>ommit.</span>
    <span class="spacer"></span>
    <a
      href="https://github.com/PFC-Validator/pledge-ping-pub/blob/master/LICENSE"
      target="_blank"
      rel="noopener noreferrer"
      >License</a
    >
    <a
      class="no-underline"
      href="https://github.com/PFC-Validator/pledge-ping-pub"
      target="_blank"
      rel="noopener noreferrer"
      >GitHub</a
    >
    <span v-if="buildVersion" class="mono">Build {{ buildVersion }}</span>
  </footer>
</template>
