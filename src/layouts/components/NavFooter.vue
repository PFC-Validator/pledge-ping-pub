<template>
  <!-- footer -->
  <footer class="flex items-center h-12 mt-5 text-sm bg-base-200 py-2 z-10 w-full">
    <div class="flex flex-1">
      &copy;&nbsp;
      {{ new Date().getFullYear() }}&nbsp; Pledgeway · Practical finance, carefully operated.
    </div>
    <div class="hidden md:!block">
      <a
        class="link link-primary no-underline mr-4"
        href="https://github.com/PFC-Validator/pledge-ping-pub/blob/master/LICENSE"
        target="noopener noreferrer"
        >License</a
      >
      <a class="link link-primary no-underline" href="https://github.com/PFC-Validator/pledge-ping-pub" target="noopener noreferrer"
        >GitHub</a
      >
    </div>
  </footer>
</template>
