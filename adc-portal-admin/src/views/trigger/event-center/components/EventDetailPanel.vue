<template>
  <div class="event-detail-panel">
    <div v-loading="loading" class="panel-body">
      <template v-if="detail">
        <div
          ref="detailContentRef"
          class="event-detail-content"
          @scroll.passive="handleContentScroll"
        >
          <div class="detail-tabs-wrap">
            <el-tabs v-model="activeTab" class="detail-tabs" @tab-click="handleTabClick">
              <el-tab-pane label="全部" name="all" />
              <el-tab-pane label="基本信息" name="basic" />
              <el-tab-pane name="upload">
                <template #label>
                  <span class="detail-tab-label">
                    <span>分片文件</span>
                    <el-tag class="portal-status-chip" :type="getUploadStageStatus(detail.eventStatus).type" size="small">
                      {{ getUploadStageStatus(detail.eventStatus).label }}
                    </el-tag>
                  </span>
                </template>
              </el-tab-pane>
              <el-tab-pane name="merged">
                <template #label>
                  <span class="detail-tab-label">
                    <span>合并文件</span>
                    <el-tag class="portal-status-chip" :type="getMergeStageStatus(detail.eventStatus).type" size="small">
                      {{ getMergeStageStatus(detail.eventStatus).label }}
                    </el-tag>
                  </span>
                </template>
              </el-tab-pane>
              <el-tab-pane label="历史记录" name="history" />
            </el-tabs>
          </div>
          <div class="detail-layout">
            <!-- 左侧：基本信息 -->
            <section ref="basicSectionRef" class="detail-left detail-section">
              <div class="section-title">基本信息</div>
              <div class="kv-row">
                <div class="kv-label">状态</div>
                <div class="kv-value">
                  <el-tag class="portal-status-chip" :type="getStatusTagType(detail.eventStatus)" size="small">
                    {{
                      getDictLabel(DICT_TYPE.TRIGGER_EVENT_STATUS, detail.eventStatus) ||
                        detail.eventStatus ||
                        '-'
                    }}
                  </el-tag>
                </div>
              </div>
              <div class="kv-row">
                <div class="kv-label">Event ID</div>
                <div class="kv-value">{{ detail.eventId || '-' }}</div>
              </div>
              <div class="kv-row">
                <div class="kv-label">Trigger ID</div>
                <div class="kv-value">{{ detail.triggerId || '-' }}</div>
              </div>
              <div class="kv-row">
                <div class="kv-label">Trigger 名称</div>
                <div class="kv-value">{{ detail.triggerName || '-' }}</div>
              </div>
              <div class="kv-row">
                <div class="kv-label">VIN码</div>
                <div class="kv-value">{{ detail.vehicleId || '-' }}</div>
              </div>
              <div class="kv-row">
                <div class="kv-label">软件版本</div>
                <div class="kv-value software-version-tags">
                  <el-tag
                    class="portal-status-chip"
                    v-for="item in softwareVersionItems"
                    :key="item.key"
                    size="small"
                    type="primary"
                    effect="light"
                  >
                    {{ item.label }}：{{ item.value }}
                  </el-tag>
                  <span v-if="softwareVersionItems.length === 0">-</span>
                </div>
              </div>
              <div class="kv-row">
                <div class="kv-label">优先级</div>
                <div class="kv-value">
                  <el-tag class="portal-status-chip" :type="getPriorityTagType(detail.priority)" size="small">
                    {{
                      getDictLabel(DICT_TYPE.TRIGGER_PRIORITY, detail.priority) ||
                        detail.priority ||
                        '-'
                    }}
                  </el-tag>
                </div>
              </div>
              <div class="kv-row">
                <div class="kv-label">场景描述</div>
                <div class="kv-value">{{ detail.sceneDesc || '-' }}</div>
              </div>
              <div class="kv-row">
                <div class="kv-label">配置 ID</div>
                <div class="kv-value mono">{{ detail.configId || '-' }}</div>
              </div>
              <div class="kv-row">
                <div class="kv-label">配置版本</div>
                <div class="kv-value">{{ detail.configVersion ?? '-' }}</div>
              </div>
              <div class="kv-row">
                <div class="kv-label">配置摘要</div>
                <div class="kv-value">{{ detail.configSummary || '-' }}</div>
              </div>
              <div class="kv-row">
                <div class="kv-label">触发时间</div>
                <div class="kv-value">{{ formatTimestamp(detail.triggerTime) }}</div>
              </div>
              <div class="kv-row">
                <div class="kv-label">关联 PingCode</div>
                <div class="kv-value">
                  <a
                    v-if="detail.pingcodeUrl"
                    :href="detail.pingcodeUrl"
                    target="_blank"
                    class="link"
                  >
                    {{ detail.pingcodeNo || '-' }}
                  </a>
                  <span v-else class="mono">{{ detail.pingcodeNo || '-' }}</span>
                </div>
              </div>
              <div class="kv-row">
                <div class="kv-label">语音文件</div>
                <div class="kv-value audio-record-links">
                  <a
                    v-for="(item, index) in audioRecords"
                    :key="`${item.destObjectKey || item.fileName || 'audio'}-${index}`"
                    class="link"
                    @click.prevent="openAudio(item)"
                  >
                    {{ item.fileName || `语音文件${index + 1}` }}
                  </a>
                  <span v-if="audioRecords.length === 0">-</span>
                </div>
              </div>
              <div class="kv-row kv-row--column">
                <div class="kv-label">车辆状态</div>
                <div class="kv-value">
                  <JsonCodeBlock
                    v-if="detail.vehicleState && Object.keys(detail.vehicleState).length > 0"
                    :model-value="detail.vehicleState"
                    readonly
                    title="车辆状态"
                  />
                  <span v-else class="empty-text">暂无</span>
                </div>
              </div>
              <div class="kv-row kv-row--full">
                <div class="kv-label">文件摘要</div>
                <div class="kv-value">{{ detail.fileSummary || '-' }}</div>
              </div>
              <div class="kv-row kv-row--column">
                <div class="kv-label">文件类型统计</div>
                <div class="kv-value">
                  <el-table
                    v-if="detail.fileTypes && detail.fileTypes.length > 0"
                    :data="detail.fileTypes"
                    size="small"
                    border
                    class="file-type-table"
                  >
                    <el-table-column label="类型" prop="fileType" align="center" />
                    <el-table-column label="数量" prop="count" align="center" width="80" />
                    <el-table-column
                      label="总大小"
                      prop="totalSizeText"
                      align="center"
                      min-width="110"
                    />
                  </el-table>
                  <span v-else class="empty-text">暂无</span>
                </div>
              </div>
            </section>
          </div>

          <section ref="uploadSectionRef" class="upload-file-section detail-section">
            <div class="section-title section-title--with-meta">
              <span class="section-title__text">分片文件</span>
              <div class="upload-bucket-meta">
                <span class="upload-bucket-meta__label">OSS Bucket</span>
                <span class="upload-bucket-meta__value mono">{{ eventOssBucket || '-' }}</span>
              </div>
            </div>
            <el-form :inline="true" class="file-filter-form" :model="fileQueryParams">
              <el-form-item label="文件名" prop="fileName">
                <el-input
                  v-model="fileQueryParams.fileName"
                  placeholder="请输入文件名，支持模糊匹配"
                  clearable
                  class="!w-220px"
                  @keyup.enter="handleFileQuery"
                />
              </el-form-item>
              <el-form-item label="文件类型" prop="dataType">
                <el-select
                  v-model="fileQueryParams.dataType"
                  placeholder="请选择文件类型"
                  clearable
                  class="!w-160px"
                >
                  <el-option
                    v-for="opt in getStrDictOptions(DICT_TYPE.TRIGGER_FILE_TYPE)"
                    :key="opt.value"
                    :label="opt.label"
                    :value="opt.value"
                  />
                </el-select>
              </el-form-item>
              <el-form-item label="上传状态" prop="uploadStatus">
                <el-select
                  v-model="fileQueryParams.uploadStatus"
                  placeholder="请选择上传状态"
                  clearable
                  multiple
                  collapse-tags
                  :max-collapse-tags="1"
                  class="!w-200px"
                >
                  <el-option
                    v-for="opt in getStrDictOptions(DICT_TYPE.TRIGGER_UPLOAD_FILE_STATUS)"
                    :key="opt.value"
                    :label="opt.label"
                    :value="opt.value"
                    :disabled="batchResendMode && !isRetryableStatusOption(opt.label)"
                  />
                </el-select>
              </el-form-item>
              <el-form-item>
                <el-button type="primary" size="small" @click="handleFileQuery">查询</el-button>
                <el-button size="small" @click="resetFileQuery">重置</el-button>
                <el-button
                  v-if="!batchResendMode"
                  type="primary"
                  plain
                  size="small"
                  @click="enterBatchResendMode"
                >
                  批量重新上传
                </el-button>
                <el-button v-else size="small" @click="exitBatchResendMode">取消批量</el-button>
              </el-form-item>
            </el-form>
            <div v-if="batchResendMode" class="batch-resend-toolbar">
              <span>已选择 {{ selectedFileCount }} 个文件</span>
              <span class="batch-resend-toolbar__hint">表头复选框可全选当前页</span>
              <el-button
                size="small"
                :loading="selectingAllFiles"
                :disabled="batchResending"
                @click="selectAllMatchedFiles"
              >
                全选所有 {{ fileTotal }} 条
              </el-button>
              <el-button
                type="primary"
                size="small"
                :loading="batchResending"
                :disabled="selectedFileCount === 0 || selectingAllFiles"
                @click="handleBatchResend"
              >
                重新上传选中文件
              </el-button>
            </div>
            <el-table
              ref="fileTableRef"
              v-loading="fileLoading"
              :data="fileList"
              row-key="filePath"
              border
              size="small"
              class="file-table"
              @selection-change="handleFileSelectionChange"
            >
              <el-table-column
                v-if="batchResendMode"
                type="selection"
                width="48"
                fixed="left"
                :selectable="isFileSelectable"
              />
              <el-table-column prop="fileName" min-width="390">
                <template #header>
                  <div class="file-name-header">
                    <span class="file-name-header__title">文件名</span>
                    <el-tag class="portal-status-chip" type="primary" effect="light" size="small">类型</el-tag>
                    <el-tag class="portal-status-chip" type="info" effect="light" size="small">上传状态</el-tag>
                  </div>
                </template>
                <template #default="scope">
                  <div class="file-name-cell">
                    <el-tooltip
                      v-if="scope.row.fileName"
                      :content="scope.row.fileName"
                      placement="top"
                      :show-after="300"
                    >
                      <span class="file-name-text mono">{{ scope.row.fileName }}</span>
                    </el-tooltip>
                    <span v-else>-</span>
                    <el-tag
                      class="portal-status-chip"
                      size="small"
                      effect="light"
                      :type="getDataTypeTagType(scope.row.dataType)"
                    >
                      {{ scope.row.dataType || '-' }}
                    </el-tag>
                    <el-tag
                      class="portal-status-chip"
                      size="small"
                      effect="light"
                      :type="getFileStatusTagType(scope.row.uploadStatus)"
                    >
                      {{
                        getDictLabel(
                          DICT_TYPE.TRIGGER_UPLOAD_FILE_STATUS,
                          scope.row.uploadStatus
                        ) ||
                          scope.row.uploadStatus ||
                          '-'
                      }}
                    </el-tag>
                  </div>
                </template>
              </el-table-column>
              <el-table-column label="大小" align="center" width="90">
                <template #default="scope">{{ formatFileSize(scope.row.fileSize) }}</template>
              </el-table-column>
              <el-table-column
                label="OSS Key"
                prop="ossKey"
                min-width="340"
                header-align="center"
                show-overflow-tooltip
                class-name="tail-ellipsis-column"
              >
                <template #default="scope"
                ><span class="mono">{{ scope.row.ossKey || '-' }}</span></template
                >
              </el-table-column>
              <el-table-column
                label="错误信息"
                prop="errorMessage"
                min-width="260"
                show-overflow-tooltip
              >
                <template #default="scope">
                  <span :class="{ 'failed-text': scope.row.errorMessage }">{{
                    scope.row.errorMessage || '-'
                  }}</span>
                </template>
              </el-table-column>
              <el-table-column label="完成时间" prop="completedTime" width="160">
                <template #default="scope">{{
                  formatDate(scope.row.completedTime) || '-'
                }}</template>
              </el-table-column>
              <el-table-column
                v-if="!batchResendMode"
                label="操作"
                align="center"
                width="168"
                fixed="right"
              >
                <template #default="scope">
                  <el-tooltip
                    v-if="isLogFile(scope.row) && !scope.row.downloadUrl"
                    content="暂无下载地址"
                    placement="top"
                  >
                    <span>
                      <el-button type="primary" link disabled>下载</el-button>
                    </span>
                  </el-tooltip>
                  <el-button
                    v-else-if="isLogFile(scope.row)"
                    type="primary"
                    link
                    @click="handleDownloadFile(scope.row)"
                  >
                    下载
                  </el-button>
                  <el-tooltip
                    v-if="canResendFile(scope.row) && !scope.row.filePath"
                    content="缺少文件路径，无法重新上传"
                    placement="top"
                  >
                    <span>
                      <el-button type="primary" link disabled>重新上传</el-button>
                    </span>
                  </el-tooltip>
                  <el-button
                    v-else-if="canResendFile(scope.row)"
                    type="primary"
                    link
                    :loading="resendingFilePath === scope.row.filePath"
                    :disabled="
                      Boolean(resendingFilePath && resendingFilePath !== scope.row.filePath)
                    "
                    @click="handleResendFile(scope.row)"
                  >
                    重新上传
                  </el-button>
                  <span v-if="!isLogFile(scope.row) && !canResendFile(scope.row)">-</span>
                </template>
              </el-table-column>
            </el-table>
            <Pagination
              :total="fileTotal"
              v-model:page="fileQueryParams.pageNo"
              v-model:limit="fileQueryParams.pageSize"
              :small="true"
              @pagination="getFileList"
            />
          </section>

          <section ref="mergedSectionRef" class="merged-file-section detail-section">
            <div class="section-title section-title--actions">
              <span>合并文件</span>
              <el-tooltip
                :disabled="canManualMerge"
                content="仅上传中、上传完成、失败或上传超时的事件支持手动合并"
                placement="top"
              >
                <span>
                  <el-button
                    type="primary"
                    plain
                    size="small"
                    :loading="manualMerging"
                    :disabled="!canManualMerge"
                    @click="handleManualMerge"
                  >
                    手动合并文件
                  </el-button>
                </span>
              </el-tooltip>
            </div>
            <MergedTriggerDataSection :key="mergedSectionKey" :event-id="detail.eventId" />
          </section>

          <section ref="historySectionRef" class="detail-right detail-section">
            <div class="history-section">
              <div class="section-title">历史记录</div>
              <div v-if="detail.histories && detail.histories.length > 0" class="log-console">
                <div class="log-console__toolbar">
                  <div class="log-console__traffic-lights" aria-hidden="true">
                    <span class="log-console__light is-close"></span>
                    <span class="log-console__light is-minimize"></span>
                    <span class="log-console__light is-maximize"></span>
                  </div>
                  <div class="log-console__title">Trigger Event Log</div>
                  <div class="log-console__count">{{ detail.histories.length }} 条记录</div>
                </div>
                <div class="log-console__body">
                  <div
                    v-for="(item, idx) in detail.histories"
                    :key="`${item.occurredAt || 'unknown'}-${idx}`"
                    class="log-console__row"
                  >
                    <span class="log-console__line">{{ String(idx + 1).padStart(2, '0') }}</span>
                    <span class="log-console__time">{{ formatTimestamp(item.occurredAt) }}</span>
                    <span class="log-console__level" :class="`is-${normalizeLogLevel(item.level)}`">
                      {{ getLogLevelLabel(item.level) }}
                    </span>
                    <span class="log-console__message">{{ item.message || '-' }}</span>
                  </div>
                </div>
              </div>
              <span v-else class="empty-text">暂无</span>
            </div>
          </section>
        </div>
      </template>
      <div v-else-if="!loading" class="empty-state">
        <el-empty description="请选择左侧列表中的事件查看详情" />
      </div>
    </div>
    <AudioRecordDialog v-model="audioDialogVisible" :record="selectedAudio" />
  </div>
</template>

<script lang="ts" setup>
import * as EventApi from '@/api/trigger/event'
import type { DriverAudioRecordVO, TriggerEventDetailRespVO } from '@/api/trigger/event'
import * as UploadFileApi from '@/api/trigger/uploadFile'
import type { UploadFilePageParam, UploadFileRespVO } from '@/api/trigger/uploadFile'
import { DICT_TYPE, getDictLabel, getDictOptions, getStrDictOptions } from '@/utils/dict'
import type { DictDataType } from '@/utils/dict'
import { formatDate } from '@/utils/formatTime'
import { formatFileSize } from '@/utils/file'
import download from '@/utils/download'
import MergedTriggerDataSection from './MergedTriggerDataSection.vue'
import AudioRecordDialog from './AudioRecordDialog.vue'

defineOptions({ name: 'TriggerEventDetailPanel' })

const props = defineProps<{
  eventId: string | undefined
}>()

const message = useMessage()
const loading = ref(false)
const detail = ref<TriggerEventDetailRespVO | null>(null)
const audioDialogVisible = ref(false)
const selectedAudio = ref<DriverAudioRecordVO>()
const audioRecords = computed(
  () => detail.value?.audioRecordsJson || detail.value?.audioRecords || []
)
const manualMerging = ref(false)
const mergedSectionKey = ref(0)
const MANUAL_MERGE_STATUSES = new Set(['uploading', 'completed', 'failed', 'timeout', 'upload_timeout'])
const canManualMerge = computed(() => {
  const status = String(detail.value?.eventStatus || '').toLowerCase()
  const label = getDictLabel(DICT_TYPE.TRIGGER_EVENT_STATUS, detail.value?.eventStatus)
  return (
    MANUAL_MERGE_STATUSES.has(status) ||
    ['上传中', '上传完成', '失败', '上传失败', '上传超时'].includes(label || '')
  )
})
const openAudio = (record: DriverAudioRecordVO) => {
  selectedAudio.value = record
  audioDialogVisible.value = true
}

/** 根据后端返回的软件模块键值原样展示 */
const softwareVersionItems = computed(() => {
  const versions = detail.value?.softwareVersion
  return Object.entries(versions || {})
    .map(([key, value]) => ({
      key,
      label: key,
      value
    }))
    .filter((item) => item.value != null && String(item.value).trim() !== '')
    .map((item) => ({ ...item, value: String(item.value) }))
})

type DetailTab = 'all' | 'basic' | 'history' | 'upload' | 'merged'
const activeTab = ref<DetailTab>('all')
const detailContentRef = ref<HTMLElement>()
const basicSectionRef = ref<HTMLElement>()
const historySectionRef = ref<HTMLElement>()
const uploadSectionRef = ref<HTMLElement>()
const mergedSectionRef = ref<HTMLElement>()

type TagType = 'warning' | 'primary' | 'success' | 'info' | 'danger' | undefined

interface StageStatus {
  label: string
  type: TagType
}

const getStatusTagType = (status: string): TagType => {
  const options = getDictOptions(DICT_TYPE.TRIGGER_EVENT_STATUS)
  const option = options.find((opt: DictDataType) => String(opt.value) === String(status))
  return (option?.colorType as TagType) || 'info'
}

const getEventStatusLabel = (status?: string): string => {
  if (!status) return ''
  return getDictLabel(DICT_TYPE.TRIGGER_EVENT_STATUS, status) || status
}

/** 事件状态映射为上传阶段状态，避免把事件全流程状态直接暴露给用户 */
const getUploadStageStatus = (status?: string): StageStatus => {
  const label = getEventStatusLabel(status)
  const value = String(status || '').toLowerCase()

  if (label === '拒绝上传' || /reject/.test(value)) {
    return { label: '拒绝上传', type: 'danger' }
  }
  if (label === '失败' || /fail|error/.test(value)) {
    return { label: '上传失败', type: 'danger' }
  }
  if (label === '上传中' || /uploading/.test(value)) {
    return { label: '上传中', type: 'primary' }
  }
  if (label === '上传完成' || label === '合并成功' || /uploaded|completed|merged/.test(value)) {
    return { label: '上传完成', type: 'success' }
  }
  return { label: '待上传', type: 'info' }
}

/** 合并阶段只有成功和未成功两种面向用户的状态 */
const getMergeStageStatus = (status?: string): StageStatus => {
  const label = getEventStatusLabel(status)
  const value = String(status || '').toLowerCase()
  if (label === '合并成功' || /merge[_-]?success|merged/.test(value)) {
    return { label: '合并成功', type: 'success' }
  }
  return { label: '待合并', type: 'info' }
}

const getPriorityTagType = (priority: string): TagType => {
  const options = getDictOptions(DICT_TYPE.TRIGGER_PRIORITY)
  const option = options.find((opt: DictDataType) => String(opt.value) === String(priority))
  return (option?.colorType as TagType) || 'info'
}

const getDataTypeTagType = (dataType?: string): TagType => {
  const options = getDictOptions(DICT_TYPE.TRIGGER_FILE_TYPE)
  const option = options.find((opt: DictDataType) => String(opt.value) === String(dataType))
  return (option?.colorType as TagType) || 'info'
}

const getFileStatusTagType = (status: string): TagType => {
  const options = getDictOptions(DICT_TYPE.TRIGGER_UPLOAD_FILE_STATUS)
  const option = options.find((opt: DictDataType) => String(opt.value) === String(status))
  return (option?.colorType as TagType) || 'info'
}

/** 格式化时间戳(毫秒/秒自适应) */
const formatTimestamp = (ts: number | undefined | null): string => {
  if (!ts) return '-'
  // 若为秒级时间戳,转换为毫秒
  const ms = ts < 1e12 ? ts * 1000 : ts
  const d = new Date(ms)
  if (isNaN(d.getTime())) return String(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

type LogLevel = 'info' | 'success' | 'warning' | 'error'

const logLevelLabels: Record<LogLevel, string> = {
  info: 'INFO',
  success: 'SUCCESS',
  warning: 'WARNING',
  error: 'ERROR'
}

/** 仅使用接口 level；缺失或未知值按 info 兼容历史数据 */
const normalizeLogLevel = (level?: string): LogLevel => {
  const value = String(level || '').toLowerCase()
  return value === 'success' || value === 'warning' || value === 'error' ? value : 'info'
}

const getLogLevelLabel = (level?: string) => logLevelLabels[normalizeLogLevel(level)]

const fileLoading = ref(false)
const fileTotal = ref(0)
const fileList = ref<UploadFileRespVO[]>([])
const resendingFilePath = ref('')
const fileTableRef = ref()
const batchResendMode = ref(false)
const batchResending = ref(false)
const selectingAllFiles = ref(false)
const syncingFileSelection = ref(false)
const selectedFiles = ref(new Map<string, UploadFileRespVO>())
const selectedFileCount = computed(() => selectedFiles.value.size)
const uploadStatusBeforeBatch = ref<string[]>([])
const eventOssBucket = ref('')
const fileQueryParams = reactive<UploadFilePageParam>({
  pageNo: 1,
  pageSize: 10,
  eventId: '',
  fileName: '',
  dataType: '',
  uploadStatus: []
})

const getFileList = async () => {
  if (!props.eventId) {
    fileList.value = []
    fileTotal.value = 0
    return
  }
  fileLoading.value = true
  try {
    fileQueryParams.eventId = props.eventId
    const data = await UploadFileApi.getUploadFilePage(fileQueryParams)
    fileList.value = data.list || []
    fileTotal.value = data.total || 0
    const bucket = fileList.value.find((item) => item.ossBucket)?.ossBucket
    if (bucket) eventOssBucket.value = bucket
    await syncCurrentPageSelection()
  } finally {
    fileLoading.value = false
  }
}

const handleFileQuery = () => {
  fileQueryParams.pageNo = 1
  clearSelectedFiles()
  getFileList()
}

const resetFileQuery = () => {
  Object.assign(fileQueryParams, {
    pageNo: 1,
    fileName: '',
    dataType: '',
    uploadStatus: batchResendMode.value ? getRetryableStatusValues() : []
  })
  clearSelectedFiles()
  getFileList()
}

/** 仅拒绝上传或上传失败的文件允许重新下发 */
const canResendFile = (file: UploadFileRespVO) => {
  const label = getDictLabel(DICT_TYPE.TRIGGER_UPLOAD_FILE_STATUS, file.uploadStatus)
  const value = String(file.uploadStatus || '').toLowerCase()
  return (
    label === '拒绝上传' ||
    label === '上传失败' ||
    value.includes('拒绝上传') ||
    value.includes('上传失败') ||
    /reject|fail|error/.test(value)
  )
}

const isLogFile = (file: UploadFileRespVO) => String(file.dataType || '').toLowerCase() === 'log'

const handleDownloadFile = (file: UploadFileRespVO) => {
  if (!file.downloadUrl) {
    message.warning('暂无下载地址')
    return
  }
  download.url(file.downloadUrl)
}

const isFileSelectable = (file: UploadFileRespVO) => canResendFile(file) && Boolean(file.filePath)

const getRetryableStatusValues = () =>
  getStrDictOptions(DICT_TYPE.TRIGGER_UPLOAD_FILE_STATUS)
    .filter((option) => isRetryableStatusOption(option.label))
    .map((option) => String(option.value))

const isRetryableStatusOption = (label?: string) => /拒绝上传|上传失败/.test(String(label || ''))

const clearSelectedFiles = () => {
  selectedFiles.value = new Map()
  fileTableRef.value?.clearSelection()
}

const syncCurrentPageSelection = async () => {
  if (!batchResendMode.value || !fileTableRef.value) return
  await nextTick()
  syncingFileSelection.value = true
  fileTableRef.value.clearSelection()
  fileList.value.forEach((file) => {
    if (file.filePath && selectedFiles.value.has(file.filePath)) {
      fileTableRef.value.toggleRowSelection(file, true)
    }
  })
  await nextTick()
  syncingFileSelection.value = false
}

const handleFileSelectionChange = (selection: UploadFileRespVO[]) => {
  if (!batchResendMode.value || syncingFileSelection.value) return
  const next = new Map(selectedFiles.value)
  fileList.value.forEach((file) => {
    if (file.filePath) next.delete(file.filePath)
  })
  selection.forEach((file) => {
    if (isFileSelectable(file)) next.set(file.filePath, file)
  })
  selectedFiles.value = next
}

const enterBatchResendMode = () => {
  uploadStatusBeforeBatch.value = [...(fileQueryParams.uploadStatus || [])]
  batchResendMode.value = true
  Object.assign(fileQueryParams, {
    pageNo: 1,
    uploadStatus: getRetryableStatusValues()
  })
  clearSelectedFiles()
  getFileList()
}

const exitBatchResendMode = () => {
  batchResendMode.value = false
  clearSelectedFiles()
  fileQueryParams.pageNo = 1
  fileQueryParams.uploadStatus = [...uploadStatusBeforeBatch.value]
  getFileList()
}

/** 拉取当前筛选条件下的全部可重传文件。 */
const selectAllMatchedFiles = async () => {
  if (!props.eventId || selectingAllFiles.value) return
  selectingAllFiles.value = true
  try {
    const pageSize = 100
    const firstPage = await UploadFileApi.getUploadFilePage({
      ...fileQueryParams,
      eventId: props.eventId,
      pageNo: 1,
      pageSize
    })
    const allFiles = [...(firstPage.list || [])]
    const pageCount = Math.ceil((firstPage.total || 0) / pageSize)
    for (let pageNo = 2; pageNo <= pageCount; pageNo += 1) {
      const page = await UploadFileApi.getUploadFilePage({
        ...fileQueryParams,
        eventId: props.eventId,
        pageNo,
        pageSize
      })
      allFiles.push(...(page.list || []))
    }
    selectedFiles.value = new Map(
      allFiles
        .filter(isFileSelectable)
        .map((file) => [file.filePath, file] as [string, UploadFileRespVO])
    )
    await syncCurrentPageSelection()
    ElMessage.success(`已选择全部 ${selectedFiles.value.size} 个可重新上传文件`)
  } finally {
    selectingAllFiles.value = false
  }
}

const handleBatchResend = async () => {
  if (!props.eventId || selectedFiles.value.size === 0 || batchResending.value) return
  const filePaths = Array.from(selectedFiles.value.values())
    .filter(isFileSelectable)
    .map((file) => file.filePath)
  if (filePaths.length === 0) {
    ElMessage.warning('请选择上传失败或拒绝上传的文件')
    return
  }
  batchResending.value = true
  try {
    for (let start = 0; start < filePaths.length; start += 200) {
      await EventApi.resendEventFiles(props.eventId, filePaths.slice(start, start + 200))
    }
    ElMessage.success(`已重新下发 ${filePaths.length} 个文件`)
    batchResendMode.value = false
    clearSelectedFiles()
    Object.assign(fileQueryParams, {
      pageNo: 1,
      fileName: '',
      dataType: '',
      uploadStatus: []
    })
    uploadStatusBeforeBatch.value = []
    await Promise.all([getFileList(), loadDetail(props.eventId)])
  } finally {
    batchResending.value = false
  }
}

const handleResendFile = async (file: UploadFileRespVO) => {
  if (!props.eventId || !file.filePath || resendingFilePath.value) return
  resendingFilePath.value = file.filePath
  try {
    await EventApi.resendEventFiles(props.eventId, [file.filePath])
    ElMessage.success('文件已重新下发上传')
    await Promise.all([getFileList(), loadDetail(props.eventId)])
  } finally {
    resendingFilePath.value = ''
  }
}

const handleManualMerge = async () => {
  const eventId = detail.value?.eventId
  if (!eventId || !canManualMerge.value || manualMerging.value) return
  try {
    await message.confirm(
      '手动合并会立即处理当前已上传完成的文件，尚未上传完成的文件不会进入本次合并。确认继续吗？'
    )
  } catch {
    return
  }
  manualMerging.value = true
  try {
    await EventApi.manualSendDataLake(eventId)
    message.success('已提交手动合并')
    await Promise.all([loadDetail(eventId), getFileList()])
    mergedSectionKey.value += 1
  } finally {
    manualMerging.value = false
  }
}

const getSectionElement = (tab: DetailTab) => {
  const sectionMap = {
    basic: basicSectionRef.value,
    history: historySectionRef.value,
    upload: uploadSectionRef.value,
    merged: mergedSectionRef.value
  }
  return tab === 'all' ? undefined : sectionMap[tab]
}

const getSectionTop = (section: HTMLElement, container: HTMLElement) =>
  section.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop

const scrollToSection = (tab: DetailTab) => {
  const container = detailContentRef.value
  if (!container) return
  if (tab === 'all') {
    container.scrollTo({ top: 0, behavior: 'smooth' })
    return
  }
  const section = getSectionElement(tab)
  if (!section) return
  const tabsHeight = 56
  container.scrollTo({
    top: Math.max(0, getSectionTop(section, container) - tabsHeight - 8),
    behavior: 'smooth'
  })
}

const handleTabClick = (pane: { paneName?: string | number }) => {
  const tab = String(pane.paneName || 'all') as DetailTab
  activeTab.value = tab
  scrollToSection(tab)
}

const handleContentScroll = () => {
  const container = detailContentRef.value
  if (!container) return
  if (container.scrollTop < 16) {
    activeTab.value = 'all'
    return
  }
  const position = container.scrollTop + 72
  const sections: Array<[DetailTab, HTMLElement | undefined]> = [
    ['basic', basicSectionRef.value],
    ['upload', uploadSectionRef.value],
    ['merged', mergedSectionRef.value],
    ['history', historySectionRef.value]
  ]
  let current: DetailTab = 'basic'
  sections.forEach(([tab, section]) => {
    if (section && getSectionTop(section, container) <= position) current = tab
  })
  activeTab.value = current
}

/** 加载详情 */
const loadDetail = async (eventId: string) => {
  loading.value = true
  try {
    detail.value = await EventApi.getEventDetail(eventId)
  } catch {
    detail.value = null
  } finally {
    loading.value = false
  }
}

// 监听 eventId 变化自动加载
watch(
  () => props.eventId,
  (val) => {
    batchResendMode.value = false
    selectedFiles.value = new Map()
    uploadStatusBeforeBatch.value = []
    if (val) {
      eventOssBucket.value = ''
      Object.assign(fileQueryParams, {
        pageNo: 1,
        eventId: val,
        fileName: '',
        dataType: '',
        uploadStatus: []
      })
      loadDetail(val)
      getFileList()
      activeTab.value = 'all'
      nextTick(() => detailContentRef.value?.scrollTo({ top: 0 }))
    } else {
      detail.value = null
      fileList.value = []
      fileTotal.value = 0
      eventOssBucket.value = ''
    }
  },
  { immediate: true }
)
</script>

<style scoped>
.event-detail-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.event-detail-panel :deep(.el-table__body .cell),
.event-detail-panel :deep(.el-table__body .el-tag),
.detail-left .kv-value :deep(.el-tag) {
  font-size: var(--app-font-size-description);
}

.software-version-tags {
  display: flex;
  flex-wrap: wrap;
  gap: var(--app-space-6);
}

.audio-record-links {
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--app-space-4);
}

.panel-body {
  flex: 1;
  overflow: hidden;
}

.event-detail-content {
  height: 100%;
  overflow-y: auto;
  padding-right: var(--app-space-6);
}

.detail-tabs-wrap {
  position: sticky;
  top: 0;
  z-index: 5;
  margin-bottom: var(--app-space-16);
  background: var(--app-color-bg-container, var(--app-color-bg-container));
}

.detail-tabs :deep(.el-tabs__header) {
  margin-bottom: 0;
}

.detail-tabs :deep(.el-tabs__content) {
  display: none;
}

.detail-tab-label {
  display: inline-flex;
  gap: var(--app-space-6);
  align-items: center;
}

.detail-tab-label :deep(.el-tag) {
  height: 20px;
  padding: 0 var(--app-space-6);
  line-height: 18px;
}

.detail-layout {
  display: block;
}

.detail-left {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: var(--app-space-32);
  width: 100%;
}

.detail-left > .section-title,
.detail-left > .kv-row--column,
.detail-left > .kv-row--full {
  grid-column: 1 / -1;
}

.detail-right {
  width: 100%;
  margin-top: var(--app-space-12);
}

.detail-section {
  scroll-margin-top: 64px;
}

.section-title {
  font-weight: 700;
  font-size: var(--app-font-size);
  margin-bottom: var(--app-space-12);
  padding-bottom: var(--app-space-8);
  border-bottom: 1px solid var(--app-color-border, var(--app-color-border));
}

.section-title--with-meta {
  display: flex;
  align-items: center;
  justify-content: flex-start;
}

.section-title--actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.section-title__text {
  margin-right: var(--app-space-16);
}

.upload-bucket-meta {
  display: flex;
  align-items: center;
  gap: var(--app-space-6);
  min-width: 0;
  color: var(--app-color-text-tertiary, var(--app-color-text-tertiary));
  font-size: var(--app-font-size-sm);
  font-weight: 400;
}

.upload-bucket-meta__label {
  flex: none;
}

.upload-bucket-meta__value {
  max-width: 320px;
  overflow: hidden;
  color: var(--app-color-text-secondary, var(--app-color-text-secondary));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.history-section {
  display: flex;
  flex-direction: column;
}

.kv-row {
  display: grid;
  grid-template-columns: 110px 1fr;
  gap: var(--app-space-8);
  padding: var(--app-space-8) 0;
  border-bottom: 1px solid var(--app-color-border-secondary, var(--app-color-border-secondary));
}

.kv-row--column {
  grid-template-columns: 1fr;
}

.kv-label {
  color: var(--app-color-text-tertiary, var(--app-color-text-tertiary));
  font-size: var(--app-font-size-sm);
  font-weight: 600;
}

.kv-value {
  word-break: break-all;
  font-size: var(--app-font-size-description);
}

.mono {
  font-family: var(--app-font-mono);
  font-size: var(--app-font-size-description);
}

.json-block {
  margin: var(--app-space-4) 0 0;
  padding: var(--app-space-8);
  background: var(--app-color-fill-tertiary, var(--app-color-bg-container));
  border-radius: var(--app-radius);
  font-family: var(--app-font-mono);
  font-size: var(--app-font-size-description);
  color: var(--app-color-text-secondary, var(--app-color-text-secondary));
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 180px;
  overflow-y: auto;
}

.file-type-table {
  margin-top: var(--app-space-4);
}

.upload-file-section {
  margin-top: var(--app-space-24);
}

.merged-file-section {
  display: flow-root;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  margin-top: var(--app-space-24);
}

.file-filter-form {
  margin-top: calc(-1 * var(--app-space-4));
  margin-bottom: var(--app-space-8);
}

.file-filter-form :deep(.el-form-item) {
  margin-bottom: var(--app-space-8);
}

.batch-resend-toolbar {
  display: flex;
  min-height: 40px;
  margin-bottom: var(--app-space-10);
  padding: var(--app-space-8) var(--app-space-12);
  align-items: center;
  gap: var(--app-space-10);
  border: 1px solid var(--app-color-primary-border);
  border-radius: var(--app-radius);
  background: var(--app-color-primary-bg);
  color: var(--app-color-text-secondary);
}

.batch-resend-toolbar__hint {
  flex: 1;
  color: var(--app-color-text-tertiary);
}

.file-name-header {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--app-space-4);
  white-space: nowrap;
}

.file-name-header__title {
  margin-right: var(--app-space-8);
}

.file-name-cell {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  min-width: 0;
}

.file-name-cell :deep(.el-tag) {
  flex: none;
}

.file-name-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  direction: rtl;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-table :deep(.el-table__body-wrapper .tail-ellipsis-column .cell) {
  direction: rtl;
  text-align: right;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-table {
  width: 100%;
}

.failed-text {
  color: var(--app-color-error, var(--app-color-error));
}

.log-console {
  overflow: hidden;
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  background: var(--app-color-bg-container);
  box-shadow:
    var(--app-shadow-none);
  color: var(--app-color-text);
  font-family: var(--app-font-mono);
}

.log-console__toolbar {
  display: grid;
  grid-template-columns: 90px 1fr 90px;
  align-items: center;
  height: 42px;
  padding: 0 var(--app-space-12);
  border-bottom: 1px solid var(--app-color-border);
  background: linear-gradient(180deg, var(--app-color-bg-container) 0%, var(--app-color-fill-alter) 100%);
}

.log-console__traffic-lights {
  display: flex;
  gap: var(--app-space-8);
}

.log-console__light {
  width: 12px;
  height: 12px;
  border-radius: var(--app-radius-circle);
  box-shadow: var(--app-shadow-none);
}

.log-console__light.is-close {
  background: var(--app-color-error);
}
.log-console__light.is-minimize {
  background: var(--app-color-warning);
}
.log-console__light.is-maximize {
  background: var(--app-color-success);
}

.log-console__title {
  overflow: hidden;
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-sm);
  font-weight: 600;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.log-console__count {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
  text-align: right;
}

.log-console__body {
  min-height: 420px;
  max-height: 560px;
  overflow: auto;
  padding: var(--app-space-8) 0;
  scrollbar-color: var(--app-color-text-quaternary) var(--app-color-text-quaternary);
  scrollbar-width: thin;
}

.log-console__row {
  display: grid;
  grid-template-columns: 44px 168px 58px minmax(0, 1fr);
  align-items: start;
  min-height: 30px;
  padding: var(--app-space-6) var(--app-space-12) var(--app-space-6) 0;
  font-size: var(--app-font-size-sm);
  line-height: 18px;
  transition: background-color 0.15s ease;
}

.log-console__row:hover {
  background: var(--app-color-bg-container);
}

.log-console__line {
  padding-right: var(--app-space-12);
  color: var(--app-color-text-tertiary);
  text-align: right;
  user-select: none;
}

.log-console__time {
  color: var(--app-color-text-secondary);
  white-space: nowrap;
}

.log-console__level {
  width: fit-content;
  min-width: 36px;
  border-radius: var(--app-radius);
  color: var(--app-color-primary);
  font-size: var(--app-font-size-sm);
  font-weight: 700;
  letter-spacing: 0.3px;
  text-align: center;
}

.log-console__level.is-success {
  color: var(--app-color-success);
}

.log-console__level.is-warning {
  color: var(--app-color-warning);
}

.log-console__level.is-error {
  color: var(--app-color-error);
}

.log-console__message {
  min-width: 0;
  color: var(--app-color-text);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

@media (width <= 900px) {
  .detail-left {
    grid-template-columns: 1fr;
  }

  .log-console__row {
    grid-template-columns: 36px 58px minmax(0, 1fr);
  }
  .log-console__time {
    display: none;
  }
}

.empty-state {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.empty-text {
  color: var(--app-color-text-tertiary, var(--app-color-text-tertiary));
  font-size: var(--app-font-size-description);
  padding: var(--app-space-12) 0;
}

.link {
  color: var(--app-color-primary);
  cursor: pointer;
  text-decoration: none;
}

.link:hover {
  text-decoration: underline;
  color: var(--app-color-primary);
}
</style>
