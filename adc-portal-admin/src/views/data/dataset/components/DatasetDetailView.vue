<template>
  <div v-loading="loading" class="dataset-detail-view ds-detail">
    <DatasetDetailHeader
      :detail="detail"
      :versions-count="versions.length"
      :syncing="syncing"
      :version-creating="versionCreating"
      :mining-increment="miningIncrement"
      :change-status-handler="changeDatasetStatusHandler"
      @back="emit('back')"
      @sync="emit('sync')"
      @create-version="emit('create-version')"
      @delete="emit('delete')"
    />

    <div class="ds-tabs-card">
      <div class="ds-tab-nav">
        <div
          class="ds-tab-item"
          :class="{ active: activeTab === 'versions' }"
          @click="onTabChange('versions')"
        >
          数据版本
          <span v-if="versions.length" class="ds-tab-badge">{{ versions.length }}</span>
        </div>
        <div
          class="ds-tab-item"
          :class="{ active: activeTab === 'overview' }"
          @click="onTabChange('overview')"
        >
          数据分布
        </div>
        <div
          class="ds-tab-item"
          :class="{ active: activeTab === 'replica' }"
          @click="onTabChange('replica')"
        >
          数据副本
        </div>
        <div
          class="ds-tab-item"
          :class="{ active: activeTab === 'task' }"
          @click="onTabChange('task')"
        >
          数据同步
        </div>
      </div>

      <div v-show="activeTab === 'versions'" class="ds-tab-pane">
        <DatasetDetailVersion
          :versions="versions"
          :loading="versionsLoading"
          :active="activeTab === 'versions'"
          :dataset-name="detail?.name"
          :dataset-no="detail?.datasetNo"
          :dataset-usage-type="detail?.usageType"
          :usage-type="detail?.usageType"
          :latest-version-id="detail?.latestVersionId"
          :on-change-status="onChangeStatus"
          :on-update-description="onUpdateDescription"
          @clips-removed="emit('clips-removed')"
        />
      </div>
      <div v-show="activeTab === 'overview'" class="ds-tab-pane">
        <DatasetDetailOverview :detail="detail" :statistics="statistics" />
      </div>
      <div v-show="isSyncTab" class="ds-tab-pane">
        <DatasetSyncPanel
          :tab="activeTab === 'replica' ? 'replica' : 'task'"
          :active="isSyncTab"
          :dataset-id="detail?.id"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type {
  DatasetRespVO,
  DatasetStatisticsRespVO,
  DatasetVersionRespVO
} from '@/api/data/dataset'
import './dataset-detail.scss'
import DatasetDetailHeader from './DatasetDetailHeader.vue'
import DatasetDetailOverview from './DatasetDetailOverview.vue'
import DatasetDetailVersion from './DatasetDetailVersion.vue'
import DatasetSyncPanel from './DatasetSyncPanel.vue'

type DetailTab = 'overview' | 'versions' | 'replica' | 'task'

const props = defineProps<{
  loading: boolean
  detail: DatasetRespVO | undefined
  statistics: DatasetStatisticsRespVO | undefined
  versions: DatasetVersionRespVO[]
  versionsLoading: boolean
  syncing: boolean
  versionCreating: boolean
  activeTab: DetailTab
  /** 最新挖掘轮次增量命中数 */
  miningIncrement: number
  /** 变更版本状态（异步），成功后返回 true */
  onChangeStatus: (versionId: number, nextStatus?: string, useType?: string) => Promise<boolean>
  /** 更新版本变更说明（异步），成功后返回 true */
  onUpdateDescription: (versionId: number, description: string) => Promise<boolean>
  /** 变更数据集状态（异步），成功后返回 true */
  changeDatasetStatusHandler: (nextStatus: string) => Promise<boolean>
}>()

const emit = defineEmits<{
  back: []
  sync: []
  'create-version': []
  delete: []
  'clips-removed': []
  'update:active-tab': [tab: DetailTab]
}>()

/** 数据副本 / 数据同步共用同一面板实例（单一 store，避免重复请求） */
const isSyncTab = computed(() => props.activeTab === 'replica' || props.activeTab === 'task')

/** 只接受约定的 tab 名；其他值（理论上不会产生）静默忽略 */
const onTabChange = (name: string) => {
  if (name === 'overview' || name === 'versions' || name === 'replica' || name === 'task') {
    emit('update:active-tab', name)
  }
}
</script>

<style scoped>
.dataset-detail-view {
  padding-bottom: var(--app-space-24);
}
</style>
