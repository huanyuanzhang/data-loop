<template>
  <div class="sync-panel">
    <DatasetReplicaPanel v-if="tab === 'replica'" :store="sync" />
    <DatasetSyncTaskPanel v-else :store="sync" />

    <DatasetSyncCreateDialog :store="sync" />
    <DatasetSyncTaskDrawer :store="sync" />
  </div>
</template>

<script setup lang="ts">
import { watch } from 'vue'
import { useDatasetSync } from '../composables/useDatasetSync'
import DatasetReplicaPanel from './DatasetReplicaPanel.vue'
import DatasetSyncTaskPanel from './DatasetSyncTaskPanel.vue'
import DatasetSyncCreateDialog from './DatasetSyncCreateDialog.vue'
import DatasetSyncTaskDrawer from './DatasetSyncTaskDrawer.vue'

defineOptions({ name: 'DatasetSyncPanel' })

const props = defineProps<{
  /** 当前子页签：数据副本 / 数据同步 */
  tab: 'replica' | 'task'
  /** 子页签激活状态：激活时拉取/刷新数据 */
  active: boolean
  datasetId: number | undefined
}>()

const sync = useDatasetSync(() => props.datasetId)

/** 进入任一同步子页签或在其间切换时重新请求（仅当前页签所需数据） */
watch(
  () => [props.active, props.tab] as const,
  ([active, tab]) => {
    if (active) sync.activate(tab)
  },
  { immediate: true }
)
</script>

<style scoped>
.sync-panel {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-16, 16px);
}
</style>
