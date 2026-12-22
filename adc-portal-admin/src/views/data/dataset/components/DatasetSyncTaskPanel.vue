<template>
  <div class="sync-section">
    <div class="sync-section-head">
      <div>
        <div class="sync-section-title">同步任务</div>
        <div class="sync-section-desc">选择版本与目标，保持 Clip 目录 layout 不变；已完成的 Clip 自动跳过。</div>
      </div>
      <div class="sync-task-toolbar">
        <div class="sync-task-filter">
          <span class="sync-task-filter-label">状态</span>
          <el-select
            v-model="store.taskStatusFilter.value"
            clearable
            placeholder="全部"
            style="width: 140px"
            @change="store.onTaskStatusFilterChange"
          >
            <el-option
              v-for="opt in getSyncTaskStatusOptions()"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </div>
        <el-button :loading="refreshing" title="刷新" aria-label="刷新" @click="onRefresh">
          <Icon icon="ep:refresh-right" />
        </el-button>
        <el-button
          v-hasRole="['super_admin']"
          type="primary"
          :disabled="!store.creatableVersions.value.length"
          @click="store.openCreate()"
        >
          创建同步任务
        </el-button>
      </div>
    </div>
    <el-table v-loading="store.tasksLoading.value" :data="store.tasks.value">
      <el-table-column label="任务编号" prop="taskNo" min-width="180" show-overflow-tooltip />
      <el-table-column label="版本" min-width="100">
        <template #default="{ row }">{{ store.versionNoOf(row.versionId) }}</template>
      </el-table-column>
      <el-table-column label="同步目标" min-width="130">
        <template #default="{ row }">{{ syncTargetLabel(row.targetRegion) }}</template>
      </el-table-column>
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag :type="getDictTagType(DICT_TYPE.DATASET_SYNC_TASK_STATUS, row.status)" size="small">
            {{ syncTaskStatusLabel(row.status) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="Clip 完成进度" min-width="140">
        <template #default="{ row }">{{ progressText(row) }}</template>
      </el-table-column>
      <el-table-column label="失败" width="80">
        <template #default="{ row }">
          <span :class="{ 'sync-failed-count': row.failedCount > 0 }">{{ row.failedCount }}</span>
        </template>
      </el-table-column>
      <el-table-column label="创建人" min-width="110">
        <template #default="{ row }">{{ row.creatorName || row.creator || '-' }}</template>
      </el-table-column>
      <el-table-column label="创建时间" min-width="150">
        <template #default="{ row }">{{ store.timeText(row.createTime) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="210" fixed="right">
        <template #default="{ row }">
          <el-button size="small" type="primary" link @click="store.openTask(row.id)">查看</el-button>
          <el-button
            v-if="isSyncTaskActive(row.status)"
            v-hasRole="['super_admin']"
            size="small"
            type="danger"
            link
            @click="store.cancelTask(row)"
          >
            取消
          </el-button>
          <el-button
            v-else-if="row.status === 'FAILED' || row.status === 'CANCELLED'"
            v-hasRole="['super_admin']"
            size="small"
            type="primary"
            link
            @click="store.retryTask(row.id)"
          >
            重试
          </el-button>
        </template>
      </el-table-column>
    </el-table>
    <div class="sync-task-pagination">
      <el-pagination
        :current-page="store.taskPageNo.value"
        :page-size="store.taskPageSize.value"
        :total="store.tasksTotal.value"
        layout="total, prev, pager, next, sizes"
        @current-change="store.onTaskPageChange"
        @size-change="store.onTaskPageSizeChange"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { DICT_TYPE, getDictTagType } from '@/utils/dict'
import {
  getSyncTaskStatusOptions,
  isSyncTaskActive,
  syncTargetLabel,
  syncTaskStatusLabel
} from '@/api/data/dataset/sync'
import type { DatasetSyncStore } from '../composables/useDatasetSync'

defineOptions({ name: 'DatasetSyncTaskPanel' })

const props = defineProps<{
  store: DatasetSyncStore
}>()

const refreshing = ref(false)
const onRefresh = async () => {
  refreshing.value = true
  try {
    await props.store.refreshTaskTab()
  } finally {
    refreshing.value = false
  }
}

const progressText = (row: { totalClipCount: number | null; succeededCount: number; skippedCount: number }): string => {
  const done = (row.succeededCount || 0) + (row.skippedCount || 0)
  return row.totalClipCount != null ? `${done}/${row.totalClipCount}` : `${done}/—`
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
.sync-task-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
}
.sync-task-filter {
  display: flex;
  align-items: center;
  gap: 8px;
}
.sync-task-filter-label {
  font-size: 13px;
  color: var(--app-text-secondary, #909399);
}
.sync-failed-count {
  color: var(--el-color-danger, #f56c6c);
  font-weight: 600;
}
.sync-task-pagination {
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
}
</style>
