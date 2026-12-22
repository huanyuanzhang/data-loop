<template>
  <div class="ds-header-card">
    <div class="ds-header-main">
      <div class="ds-title-row">
        <button
          type="button"
          class="ds-back-btn"
          title="返回列表"
          aria-label="返回列表"
          @click="emit('back')"
        >
          <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <line x1="19" y1="12" x2="5" y2="12" />
            <polyline points="12 19 5 12 12 5" />
          </svg>
        </button>
        <h2>{{ detail?.name || '数据集详情' }}</h2>
        <span class="ds-dsno" :title="detail?.datasetNo">
          {{ detail?.datasetNo || '-' }}
        </span>
        <span :class="['ds-tag', usageTagClass(detail?.usageType)]">
          {{ usageLabel(detail?.usageType) }}
        </span>
        <span class="ds-tag hollow">{{ datasetTypeLabel(detail?.datasetType) }}</span>
        <div class="ds-status-group">
          <span :class="['ds-status-dot', statusDotClass(detail?.status)]">
            <span>{{ datasetStatusLabel(detail?.status) }}</span>
          </span>
          <button
            v-if="nextStatus"
            type="button"
            class="ds-status-edit"
            title="变更状态"
            @click="statusModalVisible = true"
          >
            ✎
          </button>
        </div>
        <div v-if="detail && detail.status !== 'ARCHIVED'" class="ds-actions">
          <button
            v-if="detail.sourceType === 'MINING'"
            type="button"
            class="ds-btn"
            :disabled="syncing || !canSync"
            @click="emit('sync')"
          >
            <span v-if="syncing" class="ds-btn-spinner" aria-hidden="true"></span>
            同步挖掘增量{{ canSync ? ` (+${miningIncrement})` : '' }}
          </button>
          <button
            type="button"
            class="ds-btn"
            :disabled="versionCreating"
            @click="emit('create-version')"
          >
            <span v-if="versionCreating" class="ds-btn-spinner" aria-hidden="true"></span>
            新建版本
          </button>
        </div>
        <!-- 删除数据集：仅送标数据集 + 超管可见（与列表口径一致），不受状态限制 -->
        <button
          v-if="detail && (detail.usageType || '').toUpperCase() === 'ANNOTATION'"
          v-hasRole="['super_admin']"
          type="button"
          class="ds-btn danger"
          @click="emit('delete')"
        >
          删除
        </button>
      </div>
    </div>
    <div class="ds-meta-bar">
      <span class="m">
        标注项目
        <b>{{ taskTypeText }}</b>
      </span>
      <span class="m">来源<b>{{ sourceLabel(detail?.sourceType) }}</b></span>
      <span class="m">创建人<b>{{ detail?.creatorName || detail?.creator || '-' }}</b></span>
      <span class="m">创建时间<b>{{ formatDateTime(detail?.createTime) }}</b></span>
      <span class="m">版本数<b>{{ versionsCount }}</b></span>
    </div>
  </div>
  <DatasetStatusModal
    v-if="detail && statusModalVisible"
    :dataset-name="detail.name"
    :status="detail.status || ''"
    :submitting="statusSubmitting"
    @close="statusModalVisible = false"
    @confirm="confirmStatusChange"
  />
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import type { DatasetRespVO } from '@/api/data/dataset'
import { DICT_TYPE, getDictLabel } from '@/utils/dict'
import { formatDateTime } from '../formatters'
import DatasetStatusModal from './DatasetStatusModal.vue'
import {
  DATASET_STATUS_DOT_CLASS,
  DATASET_STATUS_NEXT,
  DATASET_STATUS_TEXT,
  DATASET_TYPE_LABELS,
  SOURCE_LABELS,
  USAGE_LABELS,
  USAGE_TAG_CLASS
} from '../constants'

const props = defineProps<{
  detail: DatasetRespVO | undefined
  syncing: boolean
  versionCreating: boolean
  /** 版本数（meta 末项展示） */
  versionsCount: number
  /** 最新挖掘轮次增量命中数（>0 显示 (+N) 并可用） */
  miningIncrement: number
  /** 修改数据集状态，成功返回 true；避免 onX 命名被 Vue 识别成事件监听器 */
  changeStatusHandler: (nextStatus: string) => Promise<boolean>
}>()

const canSync = computed(() => props.miningIncrement > 0)

const emit = defineEmits<{
  back: []
  sync: []
  'create-version': []
  delete: []
}>()

const usageLabel = (value?: string) => USAGE_LABELS[value || ''] || value || '-'
const sourceLabel = (value?: string) => SOURCE_LABELS[value || ''] || value || '-'
/** 设计稿 detail-header 的数据集类型显示为「Clip / Slice」首字母大写 */
const datasetTypeLabel = (value?: string) => DATASET_TYPE_LABELS[value || ''] || value || '-'
const usageTagClass = (value?: string) => USAGE_TAG_CLASS[value || ''] || 'gray'
const statusDotClass = (value?: string) => DATASET_STATUS_DOT_CLASS[value || ''] || 'gray'
const datasetStatusLabel = (value?: string) =>
  getDictLabel(DICT_TYPE.DATASET_STATUS, value) || DATASET_STATUS_TEXT[value || ''] || value || '-'

/** 当前状态可流转到的下一状态；ARCHIVED（终态）无下一状态时隐藏编辑入口 */
const nextStatus = computed(() => {
  const status = props.detail?.status
  return status ? DATASET_STATUS_NEXT[status] : undefined
})

/** 标注项目展示值：仅 GT 数据集且有 taskType 时显示 taskType，其余显示 --（usageType 不区分大小写） */
const taskTypeText = computed(() => {
  const usage = (props.detail?.usageType || '').toUpperCase()
  const taskType = props.detail?.taskType
  return usage === 'GT' && taskType ? taskType : '--'
})

const statusModalVisible = ref(false)
const statusSubmitting = ref(false)
const confirmStatusChange = async (nextStatus: string) => {
  statusSubmitting.value = true
  try {
    const success = await props.changeStatusHandler(nextStatus)
    if (success) statusModalVisible.value = false
  } finally {
    statusSubmitting.value = false
  }
}
</script>

<style scoped>
/* 删除按钮：白底基础上红字红边，hover 加深 */
.ds-btn.danger {
  border-color: #f5c2c0;
  color: #d45252;
}

.ds-btn.danger:hover:not(:disabled) {
  border-color: #d45252;
  color: #b83838;
}
</style>
