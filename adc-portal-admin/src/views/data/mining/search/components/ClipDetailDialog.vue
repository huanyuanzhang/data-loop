<template>
  <AppDialog v-model="visible" title="Clip 详情" width="820px" destroy-on-close>
    <div v-loading="loading">
      <el-descriptions v-if="detail" :column="2" border class="clip-detail-descriptions">
        <el-descriptions-item label="Clip 编号">{{ detail.clipNo || '-' }}</el-descriptions-item>
        <el-descriptions-item label="车辆 ID">{{ detail.vehicleId || '-' }}</el-descriptions-item>
        <el-descriptions-item label="业务来源">{{
          sourceTypeLabel(detail.sourceType)
        }}</el-descriptions-item>
        <el-descriptions-item label="业务来源 ID">{{
          detail.sourceRefId || '-'
        }}</el-descriptions-item>
        <el-descriptions-item label="数据来源">{{
          detail.cutSourceType || '-'
        }}</el-descriptions-item>
        <el-descriptions-item label="数据来源 ID">{{
          detail.cutSourceId || '-'
        }}</el-descriptions-item>
        <el-descriptions-item label="开始时间">{{
          formatTimestamp(detail.startTime)
        }}</el-descriptions-item>
        <el-descriptions-item label="完成时间">{{
          formatTimestamp(detail.endTime)
        }}</el-descriptions-item>
        <el-descriptions-item label="时长">{{
          formatDuration(detail.durationSec)
        }}</el-descriptions-item>
        <el-descriptions-item label="Run ID">{{ detail.runId ?? '-' }}</el-descriptions-item>
        <el-descriptions-item label="处理状态">
          <el-tag class="portal-status-chip" :type="processStatusType(detail.processStatus)" size="small">
            {{ processStatusLabel(detail.processStatus) }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="质量状态">
          <el-tag class="portal-status-chip" :type="qualityStatusType(detail.qualityStatus)" size="small">
            {{ qualityStatusLabel(detail.qualityStatus) }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="生命周期">{{
          lifecycleLabel(detail.lifecycleStatus)
        }}</el-descriptions-item>
        <el-descriptions-item label="已进入数据集">{{
          booleanLabel(detail.datasetStatus)
        }}</el-descriptions-item>
        <el-descriptions-item label="已标注">{{
          booleanLabel(detail.labelingStatus)
        }}</el-descriptions-item>
      </el-descriptions>

      <div class="detail-section">
        <div class="detail-section-title">标签（{{ detail?.tags?.length || 0 }}）</div>
        <div v-if="detail?.tags?.length" class="tag-list">
          <el-tag class="portal-status-chip" v-for="tag in detail.tags" :key="tag" effect="light">{{ tag }}</el-tag>
        </div>
        <el-empty v-else :image-size="48" description="暂无标签" />
      </div>

      <div class="detail-section">
        <div class="detail-section-title"
        >产物清单（{{ detail?.artifactCount || detail?.artifacts?.length || 0 }}）</div
        >
        <el-table v-if="detail?.artifacts?.length" :data="artifactRows" border max-height="260">
          <el-table-column label="序号" type="index" width="70" align="center" />
          <el-table-column label="产物" prop="artifact" min-width="420" show-overflow-tooltip />
          <el-table-column fixed="right" label="操作" width="90" align="center">
            <template #default="{ row }">
              <el-button link type="primary" @click="copyText(row.artifact)">复制</el-button>
            </template>
          </el-table-column>
        </el-table>
        <el-empty v-else :image-size="48" description="暂无产物" />
      </div>
    </div>
    <template #footer><el-button @click="visible = false">关闭</el-button></template>
  </AppDialog>
</template>

<script setup lang="ts">
import AppDialog from '@/components/AppDialog/index.vue'
import * as SliceApi from '@/api/data/slice'
import type { ClipVO } from '@/api/data/slice'
import { formatDate } from '@/utils/formatTime'

const props = defineProps<{ modelValue: boolean; clipNo?: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
const message = useMessage()
const loading = ref(false)
const detail = ref<ClipVO>()
const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value)
})

const sourceTypes: Record<string, string> = {
  COLLECTION: '日常采集',
  TRIGGER: 'Trigger 触发',
  PINGCODE: 'PingCode',
  MANUAL: '人工创建',
  MINING: '数据挖掘'
}
const processStatuses: Record<string, string> = {
  SEGMENTED: '已切分',
  STANDARDIZING: '标准化中',
  STANDARDIZED: '已标准化',
  FAILED: '处理失败'
}
const qualityStatuses: Record<string, string> = {
  PASS: '通过',
  WARNING: '问题',
  FAIL: '不通过',
  UNKNOWN: '未知'
}
const lifecycleStatuses: Record<string, string> = {
  ACTIVE: '活跃',
  ARCHIVED: '已归档',
  DEPRECATED: '已废弃'
}
const sourceTypeLabel = (value?: string) => sourceTypes[value || ''] || value || '-'
const processStatusLabel = (value?: string) => processStatuses[value || ''] || value || '-'
const qualityStatusLabel = (value?: string) => qualityStatuses[value || ''] || value || '-'
const lifecycleLabel = (value?: string) => lifecycleStatuses[value || ''] || value || '-'
const processStatusType = (value?: string) =>
  value === 'FAILED'
    ? 'danger'
    : value === 'STANDARDIZED'
      ? 'success'
      : value === 'STANDARDIZING'
        ? 'primary'
        : 'info'
const qualityStatusType = (value?: string) =>
  value === 'PASS'
    ? 'success'
    : value === 'WARNING'
      ? 'warning'
      : value === 'FAIL'
        ? 'danger'
        : 'info'
const booleanLabel = (value?: boolean) => (value === true ? '是' : value === false ? '否' : '-')
const formatDuration = (seconds?: number) =>
  seconds == null
    ? '-'
    : seconds >= 60
      ? `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`
      : `${seconds} 秒`
const formatTimestamp = (value?: number) => {
  if (value == null) return '-'
  const timestamp = value < 1_000_000_000_000 ? value * 1000 : value
  return formatDate(new Date(timestamp))
}
const artifactRows = computed(() =>
  (detail.value?.artifacts || []).map((artifact) => ({ artifact }))
)
const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text)
    message.success('已复制')
  } catch {
    message.error('复制失败，请手动复制')
  }
}
const loadDetail = async () => {
  if (!props.clipNo) return
  detail.value = undefined
  loading.value = true
  try {
    detail.value = await SliceApi.getClipDetail(props.clipNo)
  } finally {
    loading.value = false
  }
}

watch(
  () => [props.modelValue, props.clipNo] as const,
  ([opened]) => {
    if (opened) loadDetail()
  },
  { immediate: true }
)
</script>

<style scoped>
.clip-detail-descriptions :deep(.el-descriptions__table) {
  table-layout: fixed;
}

.clip-detail-descriptions :deep(.el-descriptions__label) {
  width: 120px;
}

.detail-section {
  margin-top: var(--app-space-20);
}

.detail-section-title {
  margin-bottom: var(--app-space-10);
  font-weight: 600;
  color: var(--app-color-text);
}

.tag-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--app-space-8);
}
</style>
