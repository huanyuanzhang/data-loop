<template>
  <ContentWrap title="版本列表">
    <el-table v-loading="loading" :data="versions" border row-key="id">
      <el-table-column label="版本号" prop="versionNo" min-width="110">
        <template #default="{ row }">
          <strong>{{ row.versionNo || '-' }}</strong>
        </template>
      </el-table-column>
      <el-table-column label="状态" prop="status" width="120" align="center">
        <template #default="{ row }">
          <el-tag class="portal-status-chip" :type="versionStatusType(row.status)">{{ versionStatusLabel(row.status) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="Clip 数" prop="itemCount" width="110" align="right">
        <template #default="{ row }">{{ formatCount(row.itemCount) }}</template>
      </el-table-column>
      <el-table-column label="总大小" prop="totalSizeBytes" width="120" align="right">
        <template #default="{ row }">{{ formatBytes(row.totalSizeBytes) }}</template>
      </el-table-column>
      <el-table-column label="挖掘轮次" prop="miningRound" min-width="120">
        <template #default="{ row }">{{ row.miningRound || '-' }}</template>
      </el-table-column>
      <el-table-column
        label="描述"
        prop="description"
        min-width="180"
        show-overflow-tooltip
      >
        <template #default="{ row }">{{ row.description || '-' }}</template>
      </el-table-column>
      <el-table-column label="创建时间" prop="createTime" min-width="170">
        <template #default="{ row }">{{ formatDateTime(row.createTime) }}</template>
      </el-table-column>
      <el-table-column label="更新时间" prop="updateTime" min-width="170">
        <template #default="{ row }">{{ formatDateTime(row.updateTime) }}</template>
      </el-table-column>
    </el-table>
    <el-empty v-if="!loading && !versions.length" description="暂无版本" />
  </ContentWrap>
</template>

<script setup lang="ts">
import type { DatasetVersionRespVO } from '@/api/data/dataset'
import { DICT_TYPE, getDictLabel } from '@/utils/dict'
import { formatBytes, formatCount, formatDateTime } from '../formatters'
import { VERSION_STATUS_TAG_TYPE, VERSION_STATUS_TEXT } from '../constants'

defineProps<{
  versions: DatasetVersionRespVO[]
  loading: boolean
}>()

const versionStatusType = (value?: string) =>
  (VERSION_STATUS_TAG_TYPE[value || ''] as 'success' | 'info' | 'warning') || 'warning'
const versionStatusLabel = (value?: string) =>
  getDictLabel(DICT_TYPE.DATASET_VERSION_STATUS, value) || VERSION_STATUS_TEXT[value || ''] || value || '-'
</script>
