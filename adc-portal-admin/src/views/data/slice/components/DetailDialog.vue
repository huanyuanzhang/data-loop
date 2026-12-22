<template>
  <AppDialog
    :model-value="modelValue"
    @update:model-value="emit('update:modelValue', $event)"
    :title="'详情'"
    width="700px"
    top="3vh"
    class="detail-dialog"
  >
    <el-descriptions :column="2" border size="small" v-if="row">
      <el-descriptions-item :label="'数据编号'" :span="1">{{ row.sliceDataNo }}</el-descriptions-item>
      <el-descriptions-item :label="'文件名'" :span="1">
        <el-tooltip :content="formatDisplayValue(row.fileName)" placement="top" :disabled="!row.fileName">
          <a
            v-if="hasDownloadUrls(row)"
            :href="getPrimaryDownloadUrl(row)"
            target="_blank"
            rel="noopener noreferrer"
            class="link filename-cell"
            @click.prevent.stop="handleDownload(row)"
          >
            <el-icon class="download-icon"><Download /></el-icon>
            {{ formatDisplayValue(row.fileName) }}
          </a>
          <span v-else class="filename-cell">{{ formatDisplayValue(row.fileName) }}</span>
        </el-tooltip>
      </el-descriptions-item>
      <el-descriptions-item :label="'文件格式'" :span="1">{{ getDictLabel(DICT_TYPE.DATA_SLICE_FILE_TYPE, row.fileType) || '-' }}</el-descriptions-item>
      <el-descriptions-item :label="'数据类型'" :span="1">{{ getDictLabel(DICT_TYPE.DATA_SLICE_DATA_TYPE, row.dataType) || '-' }}</el-descriptions-item>
      <el-descriptions-item label="文件大小" :span="1">{{ formatFileSizeValue(row.size) }}</el-descriptions-item>
      <el-descriptions-item label="文件路径" :span="1">
        <span
          v-if="row.filePath"
          class="link cursor-pointer copy-path"
          @click="handleCopyPath(row.filePath)"
        >{{ row.filePath }}</span>
        <span v-else>-</span>
      </el-descriptions-item>
      <el-descriptions-item label="解压路径" :span="1">
        <span
          v-if="row.unzipPath"
          class="link cursor-pointer copy-path"
          @click="handleCopyPath(row.unzipPath)"
        >{{ row.unzipPath }}</span>
        <span v-else>-</span>
      </el-descriptions-item>
      <el-descriptions-item :label="'车辆 ID'" :span="1">{{ formatDisplayValue(row.vehicleId) }}</el-descriptions-item>
      <el-descriptions-item :label="'采集日期'" :span="1">{{ formatDisplayValue(row.collectDate) }}</el-descriptions-item>
      <el-descriptions-item :label="'L4 模块'" :span="1">{{ getDictLabel(DICT_TYPE.DATA_SLICE_MODULE_NAME, row.moduleName) || '-' }}</el-descriptions-item>
      <el-descriptions-item label="Agent 名称" :span="1">{{ formatDisplayValue(row.agentName) }}</el-descriptions-item>
      <el-descriptions-item label="开始时间" :span="1">{{ formatTimestampValue(row.startTime) }}</el-descriptions-item>
      <el-descriptions-item label="结束时间" :span="1">{{ formatTimestampValue(row.endTime) }}</el-descriptions-item>
      <el-descriptions-item label="时长(秒)" :span="1">{{ formatDisplayValue(row.durationSec) }}</el-descriptions-item>
      <el-descriptions-item label="切片 Job ID" :span="1">{{ formatDisplayValue(row.sliceJobId) }}</el-descriptions-item>
      <el-descriptions-item label="切片总耗时" :span="1">{{ formatElapsedValue(row.sliceTotalTime) }}</el-descriptions-item>
      <el-descriptions-item label="解压后大小" :span="1">{{ formatFileSizeValue(row.unzipSize) }}</el-descriptions-item>
      <el-descriptions-item label="状态" :span="1">{{ getDictLabel(DICT_TYPE.DATA_SLICE_DATA_STATUS, row.status) || '-' }}</el-descriptions-item>
      <el-descriptions-item label="质检状态" :span="1">{{ getDictLabel(DICT_TYPE.DATA_SLICE_STATUS, row.qcStatus) || '-' }}</el-descriptions-item>
      <el-descriptions-item label="质检报告" :span="1">{{ formatDisplayValue(row.qcReportPath) }}</el-descriptions-item>
      <el-descriptions-item :label="'PingCode 编号'" :span="1">
        <a
          v-if="row.pingCodeUrl"
          :href="row.pingCodeUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="link"
        >
          {{ formatDisplayValue(row.pingCodeNo) }}
        </a>
        <span v-else>{{ formatDisplayValue(row.pingCodeNo) }}</span>
      </el-descriptions-item>
      <el-descriptions-item label="PingCode 标题" :span="1">{{ formatDisplayValue(row.pingCodeTitle) }}</el-descriptions-item>
      <el-descriptions-item label="问题发生时间" :span="1">{{ formatTimestampValue(row.pingCodeIssueTime) }}</el-descriptions-item>
    
      <el-descriptions-item label="创建时间" :span="1">{{ formatTimestampValue(row.createTime) }}</el-descriptions-item>
      <el-descriptions-item label="原始数据 ID" :span="1">{{ formatDisplayValue(row.rawDataId) }}</el-descriptions-item>
    </el-descriptions>

    <el-tabs v-if="showTopics" v-model="activeTab" class="detail-tabs">
      <el-tab-pane :label="'topic列表'" name="topics">
        <el-table
          :data="topics"
          border
          size="small"
          max-height="420"
          empty-text="-"
        >
          <el-table-column label="topic名称" prop="name" min-width="160" show-overflow-tooltip />
          <el-table-column label="类型" prop="type" min-width="120" show-overflow-tooltip />
          <el-table-column label="消息数" prop="messageCount" width="80" align="center" />
        </el-table>
      </el-tab-pane>
    </el-tabs>
  </AppDialog>
</template>

<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import { Download } from '@element-plus/icons-vue'
import type { SliceDataRespVO } from '@/api/data/slice'
import download from '@/utils/download'
import { formatFileSize } from '@/utils/file'
import { formatDate } from '@/utils/formatTime'
import { DICT_TYPE, getDictLabel } from '@/utils/dict'

defineOptions({ name: 'SliceDetailDialog' })

const props = defineProps<{
  modelValue: boolean
  row: SliceDataRespVO | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

const message = useMessage()

const activeTab = ref('topics')

const resolveDownloadSource = (row: Pick<SliceDataRespVO, 'downloadUrl' | 'downloadUrlList'>) => {
  return row.downloadUrlList ?? row.downloadUrl
}

const handleDownload = (row: Pick<SliceDataRespVO, 'downloadUrl' | 'downloadUrlList'>) => {
  const urls = download.urlList(resolveDownloadSource(row))
  if (urls.length === 0) {
    message.warning('暂无可下载文件')
    return
  }

  if (urls.length > 1) {
    message.success('已开始批量下载文件')
  }
}

const hasDownloadUrls = (row: Pick<SliceDataRespVO, 'downloadUrl' | 'downloadUrlList'>) => {
  return download.normalizeUrlList(resolveDownloadSource(row)).length > 0
}

const getPrimaryDownloadUrl = (row: Pick<SliceDataRespVO, 'downloadUrl' | 'downloadUrlList'>) => {
  return download.primaryUrl(resolveDownloadSource(row))
}

// ==================== Metadata Topic 解析 ====================

type MetadataTopic = {
  name: string
  type: string
  messageCount: string
}

const resolveMetadataSource = (row: SliceDataRespVO) => {
  return row.metadataJson 
}

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null
}

const isTopicLike = (value: unknown) => {
  if (!isRecord(value)) {
    return false
  }

  if (['topic', 'topicName', 'name', 'topic_name'].some((key) => key in value)) {
    return true
  }

  return isRecord(value.topic_metadata)
}

const pickFirstString = (value: Record<string, unknown> | undefined, keys: string[]) => {
  if (!value) {
    return ''
  }

  for (const key of keys) {
    const item = value[key]
    if (typeof item === 'string' && item.trim()) {
      return item.trim()
    }
  }
  return ''
}

const pickFirstNumberString = (value: Record<string, unknown> | undefined, keys: string[]) => {
  if (!value) {
    return ''
  }

  for (const key of keys) {
    const item = value[key]
    if (typeof item === 'number' && Number.isFinite(item)) {
      return String(item)
    }
    if (typeof item === 'string' && item.trim()) {
      return item.trim()
    }
  }
  return ''
}

const findTopicEntries = (value: unknown): unknown[] => {
  if (Array.isArray(value)) {
    return value
  }

  if (!isRecord(value)) {
    return []
  }

  const candidates = [
    value.topics,
    value.topicList,
    value.topicInfos,
    value.channels,
    value.connections,
    value.topics_with_message_count
  ]

  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate
    }
  }

  for (const nestedValue of Object.values(value)) {
    if (isRecord(nestedValue)) {
      const nestedEntries = findTopicEntries(nestedValue)
      if (nestedEntries.length) {
        return nestedEntries
      }
    }

    if (Array.isArray(nestedValue) && nestedValue.some((item) => isTopicLike(item))) {
      return nestedValue
    }
  }

  return []
}

const normalizeMetadataTopic = (value: unknown): MetadataTopic | null => {
  if (!isRecord(value)) {
    return null
  }

  const topicMetadata = isRecord(value.topic_metadata) ? value.topic_metadata : undefined
  const name =
    pickFirstString(value, ['topic', 'topicName', 'name', 'channel_topic', 'topic_name']) ||
    pickFirstString(topicMetadata, ['name', 'topic', 'topicName', 'topic_name'])
  const type =
    pickFirstString(value, ['type', 'messageType', 'msgType', 'datatype', 'schema_name']) ||
    pickFirstString(topicMetadata, ['type', 'messageType', 'msgType', 'datatype', 'schema_name'])
  const messageCount = pickFirstNumberString(value, [
    'messageCount',
    'messages',
    'msgCount',
    'message_count',
    'count'
  ])

  if (!name && !type && !messageCount) {
    return null
  }

  return {
    name: name || '-',
    type: type || '-',
    messageCount: messageCount || '-'
  }
}

const parseMetadataTopics = (metadataJson?: unknown) => {
  if (!metadataJson) {
    return []
  }

  try {
    const parsed = typeof metadataJson === 'string' ? JSON.parse(metadataJson) : metadataJson
    const topicEntries = findTopicEntries(parsed)

    return topicEntries
      .map((item) => normalizeMetadataTopic(item))
      .filter((item): item is MetadataTopic => item !== null)
  } catch {
    return []
  }
}

const topics = computed(() => {
  if (!props.row) return []
  return parseMetadataTopics(resolveMetadataSource(props.row))
})

const showTopics = computed(() => {
  // 不按 dataType 限制：bag/ebag 的 metadata 都可能带 topic 列表，解析出来就展示
  return topics.value.length > 0
})

// ==================== 格式化函数 ====================

/** 复制文件路径到剪贴板 */
const handleCopyPath = async (filePath: string) => {
  try {
    await navigator.clipboard.writeText(filePath)
    message.success('BOS 地址已复制到剪贴板')
  } catch {
    message.error('复制失败，请手动复制')
  }
}

const formatDisplayValue = (value: string | number | undefined | null) => {
  if (value === undefined || value === null || value === '') {
    return '-'
  }
  return String(value)
}

const formatFileSizeValue = (value: number | undefined) => {
  if (value === undefined || value === null || Number.isNaN(value)) {
    return '-'
  }
  return formatFileSize(value)
}

const formatTimestampValue = (value: string | number | undefined | null) => {
  if (value === undefined || value === null || value === '') {
    return '-'
  }

  const rawValue = String(value).trim()
  let dateValue: Date | string = rawValue

  if (/^\d{13}$/.test(rawValue)) {
    dateValue = new Date(Number(rawValue))
  } else if (/^\d{10}$/.test(rawValue)) {
    dateValue = new Date(Number(rawValue) * 1000)
  }

  const formatted = formatDate(dateValue)
  return formatted === 'Invalid Date' ? rawValue : formatted
}

const formatElapsedValue = (value: string | number | undefined | null) => {
  if (value === undefined || value === null || value === '') {
    return '-'
  }

  const elapsed = Number(value)
  if (Number.isNaN(elapsed)) {
    return String(value)
  }

  if (elapsed < 1000) {
    return `${elapsed} ms`
  }

  if (elapsed < 60 * 1000) {
    return `${(elapsed / 1000).toFixed(2).replace(/\.?0+$/, '')} s`
  }

  const totalSeconds = Math.floor(elapsed / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}m ${seconds}s`
}
</script>

<style scoped>
.link {
  color: var(--app-color-primary);
  text-decoration: none;
}

.link:hover {
  text-decoration: underline;
}

.cursor-pointer {
  cursor: pointer;
}

.copy-path {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.download-icon {
  margin-right: var(--app-space-4);
  vertical-align: middle;
  font-size: var(--app-font-size);
}

.filename-cell {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  text-overflow: ellipsis;
  word-break: break-all;
  line-height: var(--app-line-height);
}

.detail-tabs {
  margin-top: var(--app-space-16);
}

:deep(.el-descriptions__cell) {
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
  word-break: break-all;
}

:deep(.el-descriptions__label.el-descriptions__cell) {
  white-space: nowrap;
}
</style>

<style>
.detail-dialog {
  max-height: 80vh;
  display: flex;
  flex-direction: column;
}

.detail-dialog .el-dialog__body {
  max-height: calc(80vh - 56px - 54px);
  overflow-y: auto;
  padding: var(--app-space-20);
}

.detail-dialog .el-descriptions {
  width: 100%;
}

.detail-dialog .el-descriptions__table {
  table-layout: fixed !important;
}

.detail-dialog .el-descriptions__body table {
  width: 100%;
}
</style>
