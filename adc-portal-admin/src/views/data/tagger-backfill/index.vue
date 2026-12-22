<template>
  <main class="tagger-page">
    <BackfillListView v-if="view === 'list'" @open-detail="openDetail" />
    <BackfillDetailView v-else-if="view === 'detail'" :task-id="taskId" @back="backToList" />
    <BackfillListView v-else @open-detail="openDetail" />
  </main>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BackfillDetailView from './components/BackfillDetailView.vue'
import BackfillListView from './components/BackfillListView.vue'
import '../tagger/tagger.scss'

defineOptions({ name: 'DataTaggerBackfill' })

type ViewName = 'list' | 'detail'

const route = useRoute()
const router = useRouter()
const view = computed<ViewName>(() => (route.query.view === 'detail' ? 'detail' : 'list'))
const taskId = computed(() => Number(route.query.id) || 0)

const openDetail = (id: number) =>
  router.push({ path: route.path, query: { view: 'detail', id } })
const backToList = () => router.push({ path: route.path })
</script>
