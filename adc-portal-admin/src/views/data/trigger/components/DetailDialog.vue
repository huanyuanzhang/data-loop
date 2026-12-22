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
      <el-descriptions-item :label="'数据编号'" :span="2">{{ formatDisplayValue(row.triggerDataNo) }}</el-descriptions-item>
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
      <el-descriptions-item :label="'文件类型'" :span="1">{{ getDictLabel(DICT_TYPE.TRIGGER_FILE_TYPE, row.fileType) || formatDisplayValue(row.fileType) }}</el-descriptions-item>
      <el-descriptions-item :label="'数据类型'" :span="1">{{ formatDisplayValue(row.dataType) }}</el-descriptions-item>
      <el-descriptions-item label="文件大小" :span="1">{{ formatFileSizeValue(row.fileSize) }}</el-descriptions-item>
      <el-descriptions-item label="本地路径" :span="1">
        <span
          v-if="row.filePath"
          class="link cursor-pointer copy-path"
          @click="handleCopyPath(row.filePath)"
        >{{ row.filePath }}</span>
        <span v-else>-</span>
      </el-descriptions-item>
      <el-descriptions-item label="BOS路径" :span="1">
        <span
          v-if="row.ossPath"
          class="link cursor-pointer copy-path"
          @click="handleCopyPath(row.ossPath)"
        >{{ row.ossPath }}</span>
        <span v-else>-</span>
      </el-descriptions-item>
      <el-descriptions-item :label="'事件ID'" :span="1">
        <a
          v-if="canOpenUploadTask && row.eventId"
          class="link"
          @click="handleGoToTaskByEvent(row.eventId)"
        >
          {{ formatDisplayValue(row.eventId) }}
        </a>
        <span v-else>{{ formatDisplayValue(row.eventId) }}</span>
      </el-descriptions-item>
      <el-descriptions-item :label="'任务ID'" :span="1">
        <a
          v-if="canOpenUploadTask && row.taskId"
          class="link"
          @click="handleGoToTask(row.taskId)"
        >
          {{ formatDisplayValue(row.taskId) }}
        </a>
        <span v-else>{{ formatDisplayValue(row.taskId) }}</span>
      </el-descriptions-item>
      <el-descriptions-item :label="'车辆 ID'" :span="1">{{ formatDisplayValue(row.vehicleId) }}</el-descriptions-item>
      <el-descriptions-item :label="'车架号VIN'" :span="1">{{ formatDisplayValue(row.vin) }}</el-descriptions-item>
      <el-descriptions-item label="触发时间" :span="1">{{ formatTimestampValue(row.triggerTime) }}</el-descriptions-item>
      <el-descriptions-item :label="'PingCode ID'" :span="1">{{ formatDisplayValue(row.pingCodeId) }}</el-descriptions-item>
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
      <el-descriptions-item label="创建时间" :span="2">{{ formatTimestampValue(row.createTime) }}</el-descriptions-item>
    </el-descriptions>
  </AppDialog>
</template>

<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import { Download } from '@element-plus/icons-vue'
import type { TriggerDataRespVO } from '@/api/data/trigger'
import download from '@/utils/download'
import { formatFileSize } from '@/utils/file'
import { formatDate } from '@/utils/formatTime'
import { DICT_TYPE, getDictLabel } from '@/utils/dict'
import { useRouter } from 'vue-router'

defineOptions({ name: 'TriggerDataDetailDialog' })

const props = defineProps<{
  modelValue: boolean
  row: TriggerDataRespVO | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

const message = useMessage()
const router = useRouter()
const canOpenUploadTask = router.hasRoute('TriggerUploadTask')

const resolveDownloadSource = (row: Pick<TriggerDataRespVO, 'downloadUrl' | 'downloadUrlList'>) => {
  return row.downloadUrlList ?? row.downloadUrl
}

const handleDownload = (row: Pick<TriggerDataRespVO, 'downloadUrl' | 'downloadUrlList'>) => {
  const urls = download.urlList(resolveDownloadSource(row))
  if (urls.length === 0) {
    message.warning('暂无可下载文件')
    return
  }

  if (urls.length > 1) {
    message.success('已开始批量下载文件')
  }
}

const hasDownloadUrls = (row: Pick<TriggerDataRespVO, 'downloadUrl' | 'downloadUrlList'>) => {
  return download.normalizeUrlList(resolveDownloadSource(row)).length > 0
}

const getPrimaryDownloadUrl = (row: Pick<TriggerDataRespVO, 'downloadUrl' | 'downloadUrlList'>) => {
  return download.primaryUrl(resolveDownloadSource(row))
}

/** 复制文件路径到剪贴板 */
const handleCopyPath = async (filePath: string) => {
  try {
    await navigator.clipboard.writeText(filePath)
    message.success('路径已复制到剪贴板')
  } catch {
    message.error('复制失败，请手动复制')
  }
}

/** 跳转到上传任务 - 按eventId筛选 */
const handleGoToTaskByEvent = (eventId: string) => {
  router.push({
    name: 'TriggerUploadTask',
    query: { eventId }
  })
}

/** 跳转到上传任务 - 按taskId筛选 */
const handleGoToTask = (taskId: string) => {
  router.push({
    name: 'TriggerUploadTask',
    query: { taskId }
  })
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
