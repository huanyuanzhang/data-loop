<template>
  <div class="merged-trigger-data">
    <el-table
      v-loading="loading"
      :data="list"
      :fit="true"
      border
      size="small"
      class="trigger-data-table"
      style="width: 100%"
    >
      <el-table-column label="文件名" prop="fileName" min-width="320">
        <template #default="scope">
          <div class="merged-file-name-cell">
            <el-tooltip
              v-if="scope.row.fileName"
              :content="scope.row.fileName"
              placement="top"
              :show-after="300"
            >
              <span class="merged-file-name-text">{{ scope.row.fileName }}</span>
            </el-tooltip>
            <span v-else class="merged-file-name-text">-</span>
            <a
              v-if="hasDownloadUrls(scope.row)"
              :href="getPrimaryDownloadUrl(scope.row)"
              target="_blank"
              rel="noopener noreferrer"
              class="download-action"
              aria-label="下载文件"
              @click.prevent.stop="handleDownload(scope.row)"
            >
              <el-icon><Download /></el-icon>
            </a>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="文件类型" min-width="100" align="center">
        <template #default="scope">
          <el-tag class="portal-status-chip" v-if="scope.row.fileType" size="small" type="info">
            {{
              getDictLabel(DICT_TYPE.TRIGGER_FILE_TYPE, scope.row.fileType) || scope.row.fileType
            }}
          </el-tag>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column label="数据类型" min-width="100" align="center">
        <template #default="scope">
          <el-tag class="portal-status-chip" v-if="scope.row.dataType" size="small" type="info">
            {{ scope.row.dataType }}
          </el-tag>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column label="文件大小" min-width="110" align="center">
        <template #default="scope">{{ formatFileSize(scope.row.fileSize) || '-' }}</template>
      </el-table-column>
      <el-table-column label="关联 PingCode" prop="pingCodeNo" min-width="160">
        <template #default="scope">
          <a
            v-if="scope.row.pingCodeUrl"
            :href="scope.row.pingCodeUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="link"
          >
            {{ scope.row.pingCodeNo || '-' }}
          </a>
          <span v-else>{{ scope.row.pingCodeNo || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="触发时间" prop="triggerTime" min-width="165">
        <template #default="scope">{{ formatTimestamp(scope.row.triggerTime) }}</template>
      </el-table-column>
      <el-table-column label="BOS 路径" prop="ossPath" min-width="360" show-overflow-tooltip>
        <template #default="scope">
          <a v-if="scope.row.ossPath" class="link" @click="copyPath(scope.row.ossPath)">
            {{ scope.row.ossPath }}
          </a>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column label="创建时间" prop="createTime" min-width="165">
        <template #default="scope">{{ formatTimestamp(scope.row.createTime) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="100" align="center" fixed="right">
        <template #default="scope">
          <el-tooltip
            :content="getVizDisabledReason(scope.row)"
            :disabled="canVisualize(scope.row)"
          >
            <el-button
              type="primary"
              link
              size="small"
              :disabled="!canVisualize(scope.row)"
              @click.stop="openVisualization(scope.row)"
            >
              可视化
            </el-button>
          </el-tooltip>
        </template>
      </el-table-column>
    </el-table>

    <Pagination
      v-model:page="queryParams.pageNo"
      v-model:limit="queryParams.pageSize"
      :total="total"
      :small="true"
      @pagination="getList"
    />

    <AppDialog v-model="vizVisible" title="可视化列表" width="750px" destroy-on-close>
      <el-table :data="currentVizList" border size="small">
        <el-table-column label="可视化类型" prop="type" min-width="120" align="center">
          <template #default="scope">{{ scope.row.type?.toUpperCase() || '-' }}</template>
        </el-table-column>
        <el-table-column label="转换开始时间" min-width="165" align="center">
          <template #default="scope">{{ formatTimestamp(scope.row.convertStartTime) }}</template>
        </el-table-column>
        <el-table-column label="转换结束时间" min-width="165" align="center">
          <template #default="scope">
            {{ isVizReady(scope.row) ? formatTimestamp(scope.row.convertEndTime) : '-' }}
          </template>
        </el-table-column>
        <el-table-column label="状态" width="100" align="center">
          <template #default="scope">
            <el-tag class="portal-status-chip" :type="getVizStatusTagType(scope.row.convertStatus)" size="small">
              {{
                getDictLabel(DICT_TYPE.DATA_SLICE_VIZ_CONVERT_STATUS, scope.row.convertStatus) ||
                  scope.row.convertStatus ||
                  '-'
              }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column fixed="right" label="操作" width="180" align="center">
          <template #default="scope">
            <div class="viz-actions">
              <a
                v-if="isVizReady(scope.row) && scope.row.foxgloveUrl"
                :href="buildVisualizationUrl(scope.row.foxgloveUrl)"
                target="_blank"
                rel="noopener noreferrer"
                class="link"
              >
                可视化链接
              </a>
              <a
                v-if="scope.row.pipelineInstanceCode"
                :href="`/pipeline/pipeline/instances?instanceCode=${scope.row.pipelineInstanceCode}`"
                target="_blank"
                rel="noopener noreferrer"
                class="link"
              >
                流水线实例
              </a>
              <span
                v-if="
                  (!isVizReady(scope.row) || !scope.row.foxgloveUrl) &&
                    !scope.row.pipelineInstanceCode
                "
              >
                -
              </span>
            </div>
          </template>
        </el-table-column>
      </el-table>
      <template #footer>
        <el-button @click="vizVisible = false">关闭</el-button>
      </template>
    </AppDialog>
  </div>
</template>

<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import { Download } from '@element-plus/icons-vue'
import * as TriggerDataApi from '@/api/data/trigger'
import type { TriggerDataRespVO, VizDataItem } from '@/api/data/trigger'
import download from '@/utils/download'
import { formatFileSize } from '@/utils/file'
import { formatDate } from '@/utils/formatTime'
import { DICT_TYPE, getDictLabel, getDictOptions } from '@/utils/dict'
import type { DictDataType } from '@/utils/dict'

defineOptions({ name: 'MergedTriggerDataSection' })

const props = defineProps<{ eventId?: string }>()
const message = useMessage()

const loading = ref(false)
const total = ref(0)
const list = ref<TriggerDataRespVO[]>([])
const requestSequence = ref(0)
const queryParams = reactive<TriggerDataApi.TriggerPageParam>({
  pageNo: 1,
  pageSize: 10,
  eventId: ''
})

const vizVisible = ref(false)
const currentVizList = ref<VizDataItem[]>([])
const currentVizRow = ref<TriggerDataRespVO | null>(null)

const getList = async () => {
  if (!props.eventId) {
    list.value = []
    total.value = 0
    return
  }

  const sequence = ++requestSequence.value
  loading.value = true
  queryParams.eventId = props.eventId
  try {
    const dataResult = await TriggerDataApi.getTriggerPage(queryParams)
    if (sequence !== requestSequence.value) return
    list.value = dataResult?.list || []
    total.value = dataResult?.total || 0
  } catch {
    if (sequence !== requestSequence.value) return
    list.value = []
    total.value = 0
  } finally {
    if (sequence === requestSequence.value) loading.value = false
  }
}

const openVisualization = (row: TriggerDataRespVO) => {
  currentVizRow.value = row
  currentVizList.value = row.vizDataList || []
  vizVisible.value = true
}

const copyPath = async (path: string) => {
  try {
    await navigator.clipboard.writeText(path)
    message.success('路径已复制到剪贴板')
  } catch {
    message.error('复制失败，请手动复制')
  }
}

const resolveDownloadSource = (row: Pick<TriggerDataRespVO, 'downloadUrl' | 'downloadUrlList'>) =>
  row.downloadUrlList ?? row.downloadUrl

const hasDownloadUrls = (row: Pick<TriggerDataRespVO, 'downloadUrl' | 'downloadUrlList'>) =>
  download.normalizeUrlList(resolveDownloadSource(row)).length > 0

const getPrimaryDownloadUrl = (row: Pick<TriggerDataRespVO, 'downloadUrl' | 'downloadUrlList'>) =>
  download.primaryUrl(resolveDownloadSource(row))

const handleDownload = (row: Pick<TriggerDataRespVO, 'downloadUrl' | 'downloadUrlList'>) => {
  const urls = download.urlList(resolveDownloadSource(row))
  if (urls.length === 0) message.warning('暂无可下载文件')
  else if (urls.length > 1) message.success('已开始批量下载文件')
}

const formatTimestamp = (value: string | number | undefined | null) => {
  if (value === undefined || value === null || value === '') return '-'
  const raw = String(value).trim()
  const dateValue = /^\d{13}$/.test(raw)
    ? new Date(Number(raw))
    : /^\d{10}$/.test(raw)
      ? new Date(Number(raw) * 1000)
      : raw
  const formatted = formatDate(dateValue)
  return formatted === 'Invalid Date' ? raw : formatted
}

const canVisualize = (row: TriggerDataRespVO) =>
  row.dataType !== 'can' && row.dataType !== 'log' && Boolean(row.vizDataList?.length)

const getVizDisabledReason = (row: TriggerDataRespVO) => {
  if (row.dataType === 'can' || row.dataType === 'log') return `${row.dataType}不支持可视化`
  if (!row.vizDataList?.length) return '暂无可视化'
  return ''
}

const isVizReady = (viz: VizDataItem) =>
  getDictLabel(DICT_TYPE.DATA_SLICE_VIZ_CONVERT_STATUS, viz.convertStatus) === '已完成' ||
  viz.convertStatus === 'completed'

type TagType = 'warning' | 'primary' | 'success' | 'info' | 'danger' | undefined
const getVizStatusTagType = (value: string): TagType => {
  const option = getDictOptions(DICT_TYPE.DATA_SLICE_VIZ_CONVERT_STATUS).find(
    (item: DictDataType) => String(item.value) === String(value)
  )
  return (option?.colorType as TagType) || 'info'
}

const buildVisualizationUrl = (url: string) => {
  const nextUrl = new URL(url, window.location.origin)
  const row = currentVizRow.value
  if (!row) return nextUrl.toString()
  const urls = download.normalizeUrlList(resolveDownloadSource(row))
  if (urls[0]) nextUrl.searchParams.set('downloadUrl', urls[0])
  if (urls.length) nextUrl.searchParams.set('downloadUrlList', JSON.stringify(urls))
  if (row.fileName) nextUrl.searchParams.set('fileName', row.fileName)
  return nextUrl.toString()
}

watch(
  () => props.eventId,
  (eventId) => {
    queryParams.pageNo = 1
    queryParams.eventId = eventId || ''
    vizVisible.value = false
    currentVizList.value = []
    currentVizRow.value = null
    getList()
  },
  { immediate: true }
)
</script>

<style scoped>
.trigger-data-table {
  width: 100% !important;
  max-width: 100%;
}

.merged-trigger-data {
  display: block;
  width: 100%;
  min-width: 0;
  max-width: 100%;
}


.trigger-data-table :deep(.el-table__inner-wrapper),
.trigger-data-table :deep(.el-table__header-wrapper),
.trigger-data-table :deep(.el-table__body-wrapper) {
  width: 100%;
}

.merged-trigger-data :deep(.el-pagination) {
  margin-bottom: 0 !important;
}

.link {
  color: var(--app-color-primary);
  cursor: pointer;
  text-decoration: none;
}

.link:hover {
  color: var(--app-color-primary);
  text-decoration: underline;
}

.merged-file-name-cell {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  min-width: 0;
}

.merged-file-name-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  direction: rtl;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.download-action {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  color: var(--app-color-primary, var(--app-color-primary));
  font-size: var(--app-font-size-lg);
}

.download-action:hover {
  color: var(--app-color-primary-active, var(--app-color-primary));
}

.viz-actions {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-4);
}
</style>
