<template>
  <main class="tagger-page">
    <PendingEventListView />
  </main>
</template>

<script setup lang="ts">
import PendingEventListView from './components/PendingEventListView.vue'
import '../tagger/tagger.scss'

defineOptions({ name: 'DataTaggerPendingEvent' })
</script>
