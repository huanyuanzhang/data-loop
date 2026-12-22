<template>
  <el-drawer
    v-model="store.drawerVisible.value"
    size="720px"
    :close-on-click-modal="false"
    destroy-on-close
  >
    <template #header>
      <div class="sync-drawer-head">
        <span class="sync-drawer-head-title">同步进度</span>
        <el-button
          v-if="task"
          text
          title="刷新"
          aria-label="刷新"
          :loading="store.drawerLoading.value"
          @click="store.refreshDrawer()"
        >
          <Icon icon="ep:refresh-right" />
        </el-button>
      </div>
    </template>
    <div v-loading="store.drawerLoading.value" class="sync-drawer-body">
      <template v-if="task">
        <!-- 任务概要 -->
        <div class="sync-task-summary">
          <div class="sync-task-summary-row">
            <span class="sync-task-summary-label">任务编号</span>
            <span>{{ task.taskNo }}</span>
            <el-tag :type="getDictTagType(DICT_TYPE.DATASET_SYNC_TASK_STATUS, task.status)" size="small" class="sync-task-status">
              {{ syncTaskStatusLabel(task.status) }}
            </el-tag>
            <el-button
              v-if="store.drawerTaskActive.value"
              v-hasRole="['super_admin']"
              class="sync-task-cancel"
              type="danger"
              link
              @click="store.cancelTask(task)"
            >取消同步</el-button>
          </div>
          <div class="sync-task-summary-row">
            <span class="sync-task-summary-label">版本 / 目标</span>
            <span>{{ store.versionNoOf(task.versionId) }} · {{ syncTargetLabel(task.targetRegion) }}</span>
            <span class="sync-task-summary-meta">第 {{ task.attempt }} 轮</span>
          </div>
          <div class="sync-task-summary-row">
            <span class="sync-task-summary-label">Clip 进度</span>
            <span>
              成功 {{ task.succeededCount }} / 跳过 {{ task.skippedCount }} / 失败
              <span :class="{ 'sync-failed-count': task.failedCount > 0 }">{{ task.failedCount }}</span>
              / 待同步 {{ task.pendingCount }} / 取消 {{ task.cancelledCount }}
              <template v-if="task.totalClipCount != null">，共 {{ task.totalClipCount }}</template>
            </span>
          </div>
          <el-progress
            v-if="task.totalClipCount"
            :percentage="progressPct(task)"
            :stroke-width="6"
            :status="progressStatus(task)"
          />
          <div v-if="task.errorMessage" class="sync-task-error">{{ task.errorMessage }}</div>
          <div v-if="task.sampleSourceUri || task.sampleTargetUri" class="sync-task-layout">
            <div class="sync-layout-title">目录 layout 示例</div>
            <div class="sync-layout-row"><span class="sync-layout-label">源</span>{{ task.sampleSourceUri || '—' }}</div>
            <div class="sync-layout-row"><span class="sync-layout-label">目标</span>{{ task.sampleTargetUri || '—' }}</div>
          </div>
        </div>

        <!-- Clip 同步明细 -->
        <div class="sync-clip-toolbar">
          <strong>Clip 同步明细</strong>
          <div class="sync-clip-filter">
            <span>状态</span>
            <el-select
              v-model="store.clipStatusFilter.value"
              clearable
              placeholder="全部"
              style="width: 130px"
              @change="store.onClipFilterChange"
            >
              <el-option
                v-for="opt in getSyncClipStatusOptions()"
                :key="opt.value"
                :label="opt.label"
                :value="opt.value"
              />
            </el-select>
          </div>
        </div>
        <el-table v-loading="store.clipsLoading.value" :data="store.clips.value" size="small" border>
          <el-table-column label="Clip 编号" prop="clipNo" min-width="260" show-overflow-tooltip />
          <el-table-column label="状态" width="90">
            <template #default="{ row }">
              <el-tag :type="getDictTagType(DICT_TYPE.DATASET_SYNC_CLIP_STATUS, row.status)" size="small">
                {{ syncClipStatusLabel(row.status) }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="大小" width="90">
            <template #default="{ row }">{{ formatBytes(row.totalBytes) }}</template>
          </el-table-column>
          <el-table-column label="失败原因" min-width="160" show-overflow-tooltip>
            <template #default="{ row }">{{ row.errorMessage || '—' }}</template>
          </el-table-column>
        </el-table>
        <div class="sync-clip-pagination">
          <el-pagination
            :current-page="store.clipPageNo.value"
            :page-size="store.clipPageSize.value"
            :page-sizes="[10, 20, 50, 100]"
            :total="store.clipsTotal.value"
            layout="total, prev, pager, next, sizes"
            small
            background
            @current-change="store.onClipPageChange"
            @size-change="store.onClipPageSizeChange"
          />
        </div>
      </template>
    </div>

    <template #footer>
      <el-button @click="store.drawerVisible.value = false">关闭</el-button>
      <el-button
        v-if="task && (task.status === 'FAILED' || task.status === 'CANCELLED')"
        v-hasRole="['super_admin']"
        type="primary"
        @click="store.retryTask()"
      >重试未完成 Clip</el-button>
    </template>
  </el-drawer>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { DICT_TYPE, getDictTagType } from '@/utils/dict'
import {
  getSyncClipStatusOptions,
  syncClipStatusLabel,
  syncTargetLabel,
  syncTaskStatusLabel
} from '@/api/data/dataset/sync'
import type { DatasetSyncTaskRespVO } from '@/api/data/dataset/sync'
import { formatBytes } from '../formatters'
import type { DatasetSyncStore } from '../composables/useDatasetSync'

defineOptions({ name: 'DatasetSyncTaskDrawer' })

const props = defineProps<{
  /** useDatasetSync 返回的状态集合 */
  store: DatasetSyncStore
}>()

const task = computed<DatasetSyncTaskRespVO | undefined>(() => props.store.drawerTask.value)

const doneOf = (t: DatasetSyncTaskRespVO) => (t.succeededCount || 0) + (t.skippedCount || 0)

const progressPct = (t: DatasetSyncTaskRespVO): number => {
  if (!t.totalClipCount) return 0
  return Math.min(100, Math.round((doneOf(t) / t.totalClipCount) * 100))
}

const progressStatus = (t: DatasetSyncTaskRespVO): 'success' | 'exception' | undefined => {
  if (t.status === 'SUCCEEDED') return 'success'
  if (t.status === 'FAILED') return 'exception'
  return undefined
}
</script>

<style scoped>
.sync-drawer-head {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: space-between;
}
.sync-drawer-head-title {
  font-size: 16px;
  line-height: inherit;
}
.sync-drawer-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.sync-task-summary {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--app-color-border-secondary, #ebeef5);
  border-radius: 8px;
}
.sync-task-summary-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--app-text-primary, #303133);
}
.sync-task-summary-label {
  flex-shrink: 0;
  width: 84px;
  color: var(--app-text-secondary, #909399);
}
.sync-task-summary-meta {
  color: var(--app-text-secondary, #909399);
  font-size: 12px;
}
.sync-task-status {
  margin-left: 4px;
}
.sync-task-cancel {
  margin-left: auto;
}
.sync-task-error {
  font-size: 12px;
  color: var(--el-color-danger, #f56c6c);
  word-break: break-all;
}
.sync-task-layout {
  padding: 8px 10px;
  background: var(--app-bg-color-page, #f5f7fa);
  border-radius: 6px;
}
.sync-layout-title {
  margin-bottom: 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--app-text-secondary, #909399);
}
.sync-layout-row {
  display: flex;
  gap: 8px;
  font-size: 12px;
  color: var(--app-text-regular, #606266);
  word-break: break-all;
  line-height: 1.8;
}
.sync-layout-label {
  flex-shrink: 0;
  color: var(--app-text-secondary, #909399);
}
.sync-clip-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 4px;
  font-size: 14px;
  color: var(--app-text-primary, #303133);
}
.sync-clip-filter {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--app-text-secondary, #909399);
}
.sync-clip-pagination {
  display: flex;
  justify-content: flex-end;
}
.sync-failed-count {
  color: var(--el-color-danger, #f56c6c);
  font-weight: 600;
}
</style>
