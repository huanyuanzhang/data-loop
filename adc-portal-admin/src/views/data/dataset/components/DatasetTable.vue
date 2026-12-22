<template>
    <el-table
      height="100%"
      v-loading="loading"
      :data="list"
      border
      row-key="id"
      class="dataset-table"
    >
      <el-table-column label="数据集" prop="name" min-width="220">
        <template #default="{ row }">
          <button
            type="button"
            class="dataset-name-link"
            @click.stop="emit('row-click', row)"
          >
            {{ row.name || '-' }}
          </button>
          <el-tooltip :content="row.datasetNo || '-'" placement="top" :show-after="300">
            <div class="dataset-no">{{ row.datasetNo || '-' }}</div>
          </el-tooltip>
        </template>
      </el-table-column>

      <el-table-column label="用途" prop="usageType" width="110" align="center">
        <template #default="{ row }">
          <el-tag class="portal-status-chip" effect="light" :type="getDictTagType(DICT_TYPE.DATASET_USAGE_TYPE, row.usageType)">
            {{ getDictLabel(DICT_TYPE.DATASET_USAGE_TYPE, row.usageType) || row.usageType || '-' }}
          </el-tag>
        </template>
      </el-table-column>

      <el-table-column label="类型" prop="datasetType" width="110" align="center">
        <template #default="{ row }">
          <el-tag class="portal-status-chip" effect="light" :type="getDictTagType(DICT_TYPE.DATASET_TYPE, row.datasetType)">
            {{ getDictLabel(DICT_TYPE.DATASET_TYPE, row.datasetType) || row.datasetType || '-' }}
          </el-tag>
        </template>
      </el-table-column>

      <el-table-column label="标注项目" prop="taskType" min-width="130">
        <template #default="{ row }">
          {{ row.taskType || '-' }}
        </template>
      </el-table-column>

      <el-table-column label="最新版本" prop="latestVersionNo" min-width="220" align="center">
        <template #default="{ row }">
          <strong>{{ row.latestVersionNo || '-' }}</strong>
          <el-tag
            v-if="row.latestVersionStatus"
            class="version-tag portal-status-chip"
            size="small"
            :type="versionStatusType(row.latestVersionStatus)"
          >
            {{ versionStatusLabel(row.latestVersionStatus) }}
          </el-tag>
          <el-tag
            v-if="showLatestVersionUseType(row)"
            class="version-tag portal-status-chip"
            size="small"
            effect="light"
          >
            {{ latestVersionUseTypeLabel(row.latestVersionUseType) }}
          </el-tag>
        </template>
      </el-table-column>

      <el-table-column label="预热状态" prop="preheatStatus" width="120" align="center">
        <template #default="{ row }">
          <el-tag
            class="portal-status-chip"
            v-if="row.preheatStatus"
            effect="plain"
            :type="getDictTagType(DICT_TYPE.DATASET_VERSION_PREHEAT_STATUS, row.preheatStatus)"
          >
            {{
              getDictLabel(DICT_TYPE.DATASET_VERSION_PREHEAT_STATUS, row.preheatStatus) ||
                row.preheatStatus
            }}
          </el-tag>
          <span v-else>--</span>
        </template>
      </el-table-column>

      <el-table-column label="Clip数" prop="latestItemCount" width="110" align="right">
        <template #default="{ row }">{{ formatCount(row.latestItemCount) }}</template>
      </el-table-column>

      <el-table-column label="来源" prop="sourceType" width="110" align="center">
        <template #default="{ row }">
          {{ getDictLabel(DICT_TYPE.DATASET_SOURCE_TYPE, row.sourceType) || row.sourceType || '-' }}
        </template>
      </el-table-column>

      <el-table-column label="创建人" prop="creatorName" width="110">
        <template #default="{ row }">{{ row.creatorName || row.creator || '-' }}</template>
      </el-table-column>

      <el-table-column label="创建时间" prop="createTime" min-width="170">
        <template #default="{ row }">{{ formatDateTime(row.createTime) }}</template>
      </el-table-column>

      <el-table-column label="更新时间" prop="updateTime" min-width="170">
        <template #default="{ row }">{{ formatDateTime(row.updateTime) }}</template>
      </el-table-column>

      <el-table-column label="状态" prop="status" width="110" align="center">
        <template #default="{ row }">
          <el-tag class="portal-status-chip" :type="getDictTagType(DICT_TYPE.DATASET_STATUS, row.status)">
            {{ getDictLabel(DICT_TYPE.DATASET_STATUS, row.status) || row.status || '-' }}
          </el-tag>
        </template>
      </el-table-column>

      <el-table-column label="操作" fixed="right" width="260" align="center">
        <template #default="{ row }">
          <el-button link type="primary" @click.stop="emit('row-click', row)">详情</el-button>
          <el-button
            v-if="(row.usageType || '').toUpperCase() === 'ANNOTATION' && (row.latestVersionStatus || '').toUpperCase() === 'RELEASED'"
            link
            type="primary"
            @click.stop="emit('create-task', row)"
          >新建送标任务</el-button>
          <el-button link type="primary" @click.stop="openClipViewer(row)">ClipView</el-button>
          <el-button
            v-if="(row.usageType || '').toUpperCase() === 'ANNOTATION'"
            v-hasRole="['super_admin']"
            link
            type="danger"
            @click.stop="emit('delete', row)"
          >删除</el-button>
        </template>
      </el-table-column>
    </el-table>
</template>

<script setup lang="ts">
import type { DatasetRespVO } from '@/api/data/dataset'
import { DICT_TYPE, getDictLabel, getDictOptions } from '@/utils/dict'
import type { DictDataType } from '@/utils/dict'
import { formatCount, formatDateTime } from '../formatters'
import { VERSION_STATUS_TAG_TYPE, VERSION_STATUS_TEXT } from '../constants'

defineProps<{
  list: DatasetRespVO[]
  loading: boolean
}>()

const emit = defineEmits<{
  'row-click': [row: DatasetRespVO]
  /** 新建送标任务（仅送标用途且最新版本已发布的数据集） */
  'create-task': [row: DatasetRespVO]
  /** 删除数据集（仅送标用途的数据集展示） */
  delete: [row: DatasetRespVO]
}>()

/** 打开 Clip Viewer：跳转到查看器，按数据集/版本定位；本地开发走 localhost，其余环境走 env 域名 */
const openClipViewer = (row: DatasetRespVO) => {
  const base = import.meta.env.DEV
    ? 'http://localhost:5182/'
    : import.meta.env.VITE_CLIP_VIEWER_BASE_URL || 'https://adc-clip-viewer-test.deepway-inc.com/'
  const usageParam = row.usageType ? `&usage_type=${encodeURIComponent(row.usageType)}` : ''
  window.open(
    `${base}?src=dataset&dataset_no=${encodeURIComponent(row.datasetNo)}&dataset_version=${encodeURIComponent(row.latestVersionNo || '')}&dataset_id=${row.id}${usageParam}`
  )
}

const showLatestVersionUseType = (row: DatasetRespVO) =>
  (row.usageType || '').toUpperCase() === 'SIMULATION' &&
  (row.latestVersionStatus || '').toUpperCase() === 'RELEASED' &&
  !!row.latestVersionUseType
const latestVersionUseTypeLabel = (value?: string) =>
  getDictLabel(DICT_TYPE.DATASET_VERSION_USAGE_TYPE, value) || value || ''
const versionStatusType = (value?: string) =>
  (VERSION_STATUS_TAG_TYPE[value || ''] as 'success' | 'info' | 'warning') || 'warning'
const versionStatusLabel = (value?: string) =>
  getDictLabel(DICT_TYPE.DATASET_VERSION_STATUS, value) || VERSION_STATUS_TEXT[value || ''] || value || '-'
const getDictTagType = (dictType: string, value?: string) => {
  const option = getDictOptions(dictType).find(
    (opt: DictDataType) => String(opt.value) === String(value)
  )
  return (option?.colorType as 'success' | 'info' | 'warning' | 'danger' | 'primary') || 'info'
}
</script>

<style scoped>
.dataset-name-link {
  appearance: none;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--app-color-link);
  cursor: pointer;
  font: inherit;
  font-weight: 600;
  text-align: left;
}
.dataset-name-link:hover,
.dataset-name-link:focus-visible {
  text-decoration: underline;
}
.dataset-no {
  margin-top: var(--app-space-4);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--app-color-text-tertiary);
  font-family: var(--app-font-mono);
  font-size: var(--app-font-size-sm);
}
.version-tag {
  margin-left: var(--app-space-6);
}
</style>
