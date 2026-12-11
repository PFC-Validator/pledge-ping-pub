<script setup lang="ts">
import BrandMark from '@/components/BrandMark.vue';
import { edition, wordmark } from '@/libs/edition';
</script>

<template>
  <footer class="sitefooter">
    <RouterLink to="/" class="brand" :aria-label="`${wordmark} home`">
      <BrandMark />{{ edition.brand }}
    </RouterLink>
    <span class="footer-line"><b>P</b>ractical <b>f</b>inance, <b>c</b>arefully operated.</span>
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
    <span>Read-only. Nothing here asks for a signature.</span>
  </footer>
</template>
