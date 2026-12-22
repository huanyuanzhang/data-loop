<template>
  <main class="tagger-page tagger-management">
    <TaggerListView v-if="view === 'list'" @open-detail="openTaggerDetail" />
    <TaggerDetailView v-else-if="view === 'detail'" :tagger-id="taggerId" @back="backToList" />
    <TaggerListView v-else @open-detail="openTaggerDetail" />
  </main>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import TaggerDetailView from './components/TaggerDetailView.vue'
import TaggerListView from './components/TaggerListView.vue'
import './tagger.scss'

defineOptions({ name: 'DataTaggerManagement' })

type ViewName = 'list' | 'detail'

const route = useRoute()
const router = useRouter()
const view = computed<ViewName>(() => {
  const value = route.query.view
  return value === 'detail' ? value : 'list'
})
const taggerId = computed(() => Number(route.query.id) || 0)

const openTaggerDetail = (id: number) =>
  router.push({ path: route.path, query: { view: 'detail', id } })
const backToList = () => router.push({ path: route.path })
</script>

<style scoped>
.tagger-management {
  padding-bottom: 0;
}
</style>
