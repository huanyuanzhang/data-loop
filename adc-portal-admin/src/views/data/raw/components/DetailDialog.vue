<template>
  <AppDialog
    :model-value="modelValue"
    @update:model-value="emit('update:modelValue', $event)"
    :title="'原始数据详情'"
    width="800px"
    top="3vh"
    class="detail-dialog"
  >
    <el-descriptions :column="2" border size="small" v-if="row">
      <el-descriptions-item :label="'原始数据编号'" :span="2">{{ formatDisplayValue(row.rawDataNo) }}</el-descriptions-item>
      <el-descriptions-item :label="'录制名称'" :span="2">
        <el-tooltip :content="formatDisplayValue(row.recordingName)" placement="top" :disabled="!row.recordingName">
          <a
            v-if="hasDownloadUrls(row)"
            :href="getPrimaryDownloadUrl(row)"
            target="_blank"
            rel="noopener noreferrer"
            class="link filename-cell"
            @click.prevent.stop="handleDownload(row)"
          >
            <el-icon class="download-icon"><Download /></el-icon>
            {{ formatDisplayValue(row.recordingName) }}
          </a>
          <span v-else class="filename-cell">{{ formatDisplayValue(row.recordingName) }}</span>
        </el-tooltip>
      </el-descriptions-item>
      <el-descriptions-item label="创建时间" :span="1">{{ formatTimestampValue(row.createTime) }}</el-descriptions-item>
      <el-descriptions-item label="更新时间" :span="1">{{ formatTimestampValue(row.updateTime) }}</el-descriptions-item>
      <el-descriptions-item :label="'设备类型'" :span="1">{{ formatDisplayValue(row.device) }}</el-descriptions-item>
      <el-descriptions-item :label="'数据类型'" :span="1">{{ getDictLabel(DICT_TYPE.DATA_SLICE_DATA_TYPE, row.dataType) || '-' }}</el-descriptions-item>
      <el-descriptions-item :label="'车辆 ID'" :span="1">{{ formatDisplayValue(row.vehicleId) }}</el-descriptions-item>
      <el-descriptions-item :label="'关联采集记录ID'" :span="1">{{ formatDisplayValue(row.collectRecordId) }}</el-descriptions-item>
      <el-descriptions-item label="采集日期" :span="1">{{ formatDisplayValue(row.collectDate) }}</el-descriptions-item>
      <el-descriptions-item label="录制时长" :span="1">{{ formatDurationValue(row.durationSec) }}</el-descriptions-item>
      <el-descriptions-item label="录制开始时间" :span="1">{{ formatTimestampValue(row.startTime) }}</el-descriptions-item>
      <el-descriptions-item label="录制结束时间" :span="1">{{ formatTimestampValue(row.endTime) }}</el-descriptions-item>
      <el-descriptions-item label="bag文件数量" :span="1">{{ formatDisplayValue(row.fileCount) }}</el-descriptions-item>
      <el-descriptions-item label="总文件大小" :span="1">{{ formatFileSizeValue(row.totalSize) }}</el-descriptions-item>
      <el-descriptions-item label="数据状态" :span="1">{{ getDictLabel(RAW_DATA_STATUS, row.status) || '-' }}</el-descriptions-item>
      <el-descriptions-item label="上传开始时间" :span="1">{{ formatTimestampValue(row.uploadStartTime) }}</el-descriptions-item>
      <el-descriptions-item label="上传结束时间" :span="1">{{ formatTimestampValue(row.uploadEndTime) }}</el-descriptions-item>
      <el-descriptions-item :span="1" />
      <el-descriptions-item label="存储路径" :span="2">
        <span
          v-if="row.storagePath"
          class="link cursor-pointer copy-path"
          @click="handleCopyPath(row.storagePath)"
        >{{ row.storagePath }}</span>
        <span v-else>-</span>
      </el-descriptions-item>
      <el-descriptions-item label="元数据路径" :span="2">
        <span
          v-if="row.metadataPath"
          class="link cursor-pointer copy-path"
          @click="handleCopyPath(row.metadataPath)"
        >{{ row.metadataPath }}</span>
        <span v-else>-</span>
      </el-descriptions-item>
      <el-descriptions-item v-if="row.downloadUrlList?.length" label="下载地址" :span="2">
        <div class="flex flex-col gap-4px">
          <a v-for="(url, idx) in row.downloadUrlList" :key="idx" class="link cursor-pointer" :title="url" @click.prevent="handleSingleDownload(url)">
            {{ getFileNameFromUrl(url) }}
          </a>
        </div>
      </el-descriptions-item>
    </el-descriptions>

    <el-tabs v-model="activeTab" class="detail-tabs">
      <el-tab-pane label="topic列表" name="topics">
        <el-table
          :data="topics"
          border
          size="small"
          max-height="420"
          empty-text="-"
        >
          <el-table-column label="topic名称" prop="name" min-width="200" show-overflow-tooltip />
          <el-table-column label="类型" prop="type" min-width="150" show-overflow-tooltip />
          <el-table-column label="消息数" prop="messageCount" width="100" align="center" />
        </el-table>
      </el-tab-pane>
    </el-tabs>
  </AppDialog>
</template>

<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import { Download } from '@element-plus/icons-vue'
import type { RawDataRespVO } from '@/api/data/raw'
import download from '@/utils/download'
import { formatFileSize } from '@/utils/file'
import { formatDate } from '@/utils/formatTime'
import { DICT_TYPE, getDictLabel } from '@/utils/dict'

const RAW_DATA_STATUS = 'raw_data_status'

defineOptions({ name: 'RawDetailDialog' })

const props = defineProps<{
  modelValue: boolean
  row: RawDataRespVO | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

const message = useMessage()

const activeTab = ref('topics')

const handleDownload = (row: Pick<RawDataRespVO, 'downloadUrlList'>) => {
  const urls = download.urlList(row.downloadUrlList)
  if (urls.length === 0) {
    message.warning('暂无可下载文件')
    return
  }

  if (urls.length > 1) {
    message.success('已开始批量下载文件')
  }
}

/** 单个文件下载（和切片逻辑保持一致） */
const handleSingleDownload = (url: string) => {
  download.url(url)
}

const hasDownloadUrls = (row: Pick<RawDataRespVO, 'downloadUrlList'>) => {
  return download.normalizeUrlList(row.downloadUrlList).length > 0
}

const getPrimaryDownloadUrl = (row: Pick<RawDataRespVO, 'downloadUrlList'>) => {
  return download.primaryUrl(row.downloadUrlList)
}

// ==================== Metadata Topic 解析 ====================

type MetadataTopic = {
  name: string
  type: string
  messageCount: string
}

const resolveMetadataSource = (row: RawDataRespVO) => {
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

/** 格式化时长（秒），根据大小灵活显示单位（英文单位，与切片页面保持一致） */
const formatDurationValue = (seconds: number | undefined | null): string => {
  if (seconds === undefined || seconds === null || Number.isNaN(seconds)) {
    return '-'
  }

  const total = Number(seconds)

  // 特殊：总秒数为0时，显示 "0s"
  if (total === 0) return '0s'

  // 计算小时、分钟、秒（秒保留两位小数，四舍五入）
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  // 秒数保留两位小数，去除多余的零（例如 5.00 → 5）
  const secs = Math.round((total % 60) * 100) / 100

  const parts: string[] = []

  if (hours > 0) parts.push(`${hours}h`)
  if (minutes > 0) parts.push(`${minutes}m`)
  if (secs > 0) {
    const secStr = secs.toFixed(2).replace(/\.?0+$/, '')
    parts.push(`${secStr}s`)
  }

  // 如果没有任何部分（理论上不会，除非 total=0 已被处理），兜底
  if (parts.length === 0) return total.toFixed(2).replace(/\.?0+$/, '') + 's'

  return parts.join(' ')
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

/** 从URL中提取文件名（去除查询参数） */
const getFileNameFromUrl = (url: string) => {
  if (!url) return '-'
  // 去除查询参数
  const urlWithoutQuery = url.split('?')[0]
  // 取最后一个/后面的部分
  const fileName = urlWithoutQuery.substring(urlWithoutQuery.lastIndexOf('/') + 1)
  return fileName || '-'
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
  word-break: break-all;
  line-height: var(--app-line-height);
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
