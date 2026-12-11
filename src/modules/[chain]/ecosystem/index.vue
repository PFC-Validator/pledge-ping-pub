<script lang="ts" setup>
import { computed, ref } from 'vue';
import { Icon } from '@/plugins/icons';
import { int } from '@/libs/format';
import { kindsOf, projects } from '@/data/ecosystem';
import PageHead from '@/components/PageHead.vue';
import Empty from '@/components/Empty.vue';

// What runs on the chain. The list is kept by hand in the explorer's files, and is not read from the chain, so it
// is the same on every chain of the edition.
const sub = [
  `What runs on ${projects.length ? 'this chain' : 'this network'}, for a reader who wants to use it and not only read it.`,
  'A short list, kept by hand.',
].join(' ');

const kinds = computed(() => kindsOf(projects));
const kind = ref('All');
const query = ref('');

const shown = computed(() => {
  const needle = query.value.trim().toLowerCase();
  return projects.filter(
    (project) =>
      (kind.value === 'All' || project.kind === kind.value) &&
      (!needle || `${project.name} ${project.about}`.toLowerCase().includes(needle)),
  );
});

// Every link opens away from the explorer, and does not hand it to the page it opens.
const away = () => ({ target: '_blank', rel: 'noopener noreferrer' });
</script>

<route>
  {
    meta: {
      i18n: 'ecosystem',
      order: 20
    }
  }
</route>

<template>
  <div>
    <PageHead page="Ecosystem" :sub="sub">
      <template #actions>
        <input v-model="query" class="input input-sm w-72" type="search" placeholder="Filter by name" aria-label="Filter projects" />
      </template>
    </PageHead>

    <dl class="readout">
      <div>
        <dt>Projects</dt>
        <dd class="lead">{{ int(projects.length) }}</dd>
      </div>
      <div>
        <dt>Kinds</dt>
        <dd>{{ int(kinds.length) }}</dd>
      </div>
      <div>
        <dt>Shown</dt>
        <dd>{{ int(shown.length) }}</dd>
      </div>
    </dl>

    <div class="cols">
      <div class="seg" role="group" aria-label="Kind of project">
        <button type="button" :aria-pressed="kind === 'All'" @click="kind = 'All'">All</button>
        <button v-for="one in kinds" :key="one" type="button" :aria-pressed="kind === one" @click="kind = one">{{ one }}</button>
      </div>
    </div>

    <Empty v-if="!shown.length" icon="mdi:magnify-close" title="No project of that kind">
      Nothing in the list is of that kind and answers the filter.
      <template #action>
        <button type="button" class="btn" @click="query = ''; kind = 'All'">Show every project</button>
      </template>
    </Empty>

    <div v-else class="pack">
      <section v-for="project in shown" :key="project.name" class="panel">
        <div class="panel-h">
          <h2>
            <Icon icon="mdi:open-in-new" class="text-base dim" />{{ project.name }}
          </h2>
          <span class="chip">{{ project.kind }}</span>
        </div>
        <div class="panel-b">
          <p class="muted">{{ project.about }}</p>
        </div>
        <div class="panel-f">
          <span class="mono dim">{{ project.href.replace(/^https?:\/\//, '').split('/')[0] }}</span>
          <a class="btn btn-sm" :href="project.href" v-bind="away()">Open</a>
        </div>
      </section>
    </div>

    <p class="note">
      The explorer names what is on the chain and does not check what a project does with what it is given. To add
      one, or to change what is said of it, change the list in the explorer’s files.
    </p>
  </div>
</template>
