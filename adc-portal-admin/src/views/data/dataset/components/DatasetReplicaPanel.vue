<template>
  <div class="sync-section">
    <div class="sync-section-head">
      <div>
        <div class="sync-section-title">数据副本</div>
        <div class="sync-section-desc">展示当前可用状态；执行进度和失败原因在「数据同步」页签查看。</div>
      </div>
      <el-button :loading="refreshing" title="刷新" aria-label="刷新" @click="onRefresh">
        <Icon icon="ep:refresh-right" />
      </el-button>
    </div>
    <el-table v-loading="store.matrixLoading.value" :data="store.matrixRows.value" border>
      <el-table-column label="版本" min-width="160">
        <template #default="{ row }">
          <div class="sync-version-no">{{ row.versionNo }}</div>
          <div class="sync-cell-detail">Clip 数：{{ row.itemCount ?? '—' }}</div>
        </template>
      </el-table-column>
      <el-table-column
        v-for="target in getSyncTargetOptions()"
        :key="target.value"
        :label="target.label"
        min-width="260"
      >
        <template #default="{ row }">
          <template v-if="row.versionStatus !== 'RELEASED'">
            <el-tag type="info" size="small">等待发布</el-tag>
            <div class="sync-cell-detail">仅已发布版本可同步</div>
            <el-button class="sync-cell-btn" size="small" disabled title="请先发布数据集版本">同步</el-button>
          </template>
          <template v-else>
            <el-tag :type="cellTagType(cellOf(row, target.value))" size="small">
              {{ cellText(cellOf(row, target.value)) }}
            </el-tag>            <div class="sync-cell-detail">
              {{ cellOf(row, target.value)?.lastSyncTime ? '最近同步：' + store.timeText(cellOf(row, target.value)?.lastSyncTime) : '尚无完整同步成果' }}
            </div>
            <div class="sync-cell-btns">
              <el-button
                v-if="cellOf(row, target.value)?.activeTaskId"
                size="small"
                type="primary"
                link
                @click="openCellTask(cellOf(row, target.value))"
              >
                查看同步
              </el-button>
              <el-button
                v-else-if="cellOf(row, target.value)?.replicaStatus === 'AVAILABLE'"
                size="small"
                type="primary"
                link
                @click="openCellTask(cellOf(row, target.value))"
              >
                查看
              </el-button>
              <el-button
                v-else
                v-hasRole="['super_admin']"
                size="small"
                type="primary"
                plain
                @click="store.openCreate(row.versionId, target.value)"
              >
                同步
              </el-button>
            </div>
          </template>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { DICT_TYPE, getDictTagType } from '@/utils/dict'
import { getSyncTargetOptions, syncReplicaStatusLabel } from '@/api/data/dataset/sync'
import type { DatasetSyncReplicaCellRespVO } from '@/api/data/dataset/sync'
import type { DatasetSyncStore } from '../composables/useDatasetSync'

defineOptions({ name: 'DatasetReplicaPanel' })

const props = defineProps<{
  store: DatasetSyncStore
}>()

const refreshing = ref(false)
const onRefresh = async () => {
  refreshing.value = true
  try {
    await props.store.fetchMatrix()
  } finally {
    refreshing.value = false
  }
}

type DatasetSyncCell = DatasetSyncReplicaCellRespVO

const cellOf = (row: { cells?: Record<string, DatasetSyncCell | null> | null }, region: string): DatasetSyncCell | null =>
  row.cells?.[region] ?? null

/** 单元格任务入口：优先活动任务，其次最近成功任务 */
const openCellTask = (cell: DatasetSyncCell | null) => {
  const taskId = cell?.activeTaskId ?? cell?.lastSuccessTaskId
  if (taskId) props.store.openTask(taskId)
}

const cellText = (cell: DatasetSyncCell | null): string => {
  if (!cell || !cell.replicaStatus) return '未同步'
  return syncReplicaStatusLabel(cell.replicaStatus)
}

const cellTagType = (cell: DatasetSyncCell | null) => {
  if (!cell || !cell.replicaStatus) return 'info'
  return getDictTagType(DICT_TYPE.DATASET_SYNC_REPLICA_STATUS, cell.replicaStatus)
}
</script>

<style scoped>
.sync-section {
  background: var(--app-bg-color, #fff);
  border-radius: 8px;
  padding: 16px;
}
.sync-section-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 12px;
}
.sync-section-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--app-text-primary, #303133);
}
.sync-section-desc {
  margin-top: 4px;
  font-size: 12px;
  color: var(--app-text-secondary, #909399);
}
.sync-version-no {
  font-weight: 600;
  color: var(--app-text-primary, #303133);
}
.sync-cell-detail {
  margin-top: 4px;
  font-size: 12px;
  color: var(--app-text-secondary, #909399);
}
.sync-cell-btns {
  margin-top: 6px;
}
.sync-cell-btn {
  margin-top: 6px;
}
</style>
