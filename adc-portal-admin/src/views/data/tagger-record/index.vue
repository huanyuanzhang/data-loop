<template>
  <main class="tagger-page">
    <TaggerRecordsView v-if="!isDetail" @open-detail="openDetail" />
    <TaggerRecordDetailView v-else :clip-no="clipNo" @back="backToList" />
  </main>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import TaggerRecordDetailView from '../tagger/components/TaggerRecordDetailView.vue'
import TaggerRecordsView from '../tagger/components/TaggerRecordsView.vue'
import '../tagger/tagger.scss'

defineOptions({ name: 'DataTaggerRecords' })

const route = useRoute()
const router = useRouter()
const isDetail = computed(() => route.query.view === 'detail')
const clipNo = computed(() => String(route.query.clipNo || ''))
const openDetail = (value: string) =>
  router.push({ path: route.path, query: { view: 'detail', clipNo: value } })
const backToList = () => router.push({ path: route.path })
</script>
