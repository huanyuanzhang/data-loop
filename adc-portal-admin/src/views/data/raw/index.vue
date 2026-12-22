<template>
  <DataTablePage title="原始数据列表">
    <template #toolbar>
      <div class="table-actions">
        <el-button
          type="primary"
          :loading="retryClipLoading"
          :disabled="selectedClipFailedRows.length === 0"
          @click="handleRetryClip"
        >
          重试切clip ({{ selectedClipFailedRows.length }})
        </el-button>
      </div>
    </template>
    <template #filter>
      <!-- 搜索区域 -->
      <el-form
        class=""
        :model="queryParams"
        ref="queryFormRef"
        :inline="true"
        label-width="120px"
      >
        <el-form-item :label="'原始数据编号'" prop="rawDataNo">
          <el-input
            v-model="queryParams.rawDataNo"
            :placeholder="'RAW-E2520_0038-master-20260429104349592'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'录制名称'" prop="recordingName">
          <el-input
            v-model="queryParams.recordingName"
            :placeholder="'E2520_0038_Master_bag_2026_04_29-10_43_49_592'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'设备类型'" prop="device">
          <el-select
            v-model="queryParams.device"
            :placeholder="'请选择'"
            clearable
            class="!w-240px"
          >
            <el-option
              v-for="opt in getStrDictOptions(DICT_TYPE.DATA_RAW_DEVICE_TYPE)"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="'数据类型'" prop="dataType">
          <el-select
            v-model="queryParams.dataType"
            :placeholder="'请选择'"
            clearable
            class="!w-240px"
          >
            <el-option
              v-for="opt in getStrDictOptions(DICT_TYPE.DATA_SLICE_DATA_TYPE)"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="'车辆 ID'" prop="vehicleId">
          <el-input
            v-model="queryParams.vehicleId"
            :placeholder="'E1801_1742'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'关联采集记录ID'" prop="collectRecordId">
          <el-input
            v-model="queryParams.collectRecordId"
            :placeholder="'请输入'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'采集日期'" prop="collectDateRange">
          <el-date-picker
            v-model="collectDateRange"
            type="daterange"
            :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]"
            :start-placeholder="'开始日期'"
            :end-placeholder="'结束日期'"
            value-format="YYYYMMDD"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'录制时间'" prop="timeRange">
          <el-date-picker
            v-model="timeRange"
            type="datetimerange"
            :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]"
            :start-placeholder="'开始时间'"
            :end-placeholder="'结束时间'"
            value-format="YYYY-MM-DD HH:mm:ss"
            range-separator="至"
            class="!w-360px"
          />
        </el-form-item>
        <el-form-item :label="'数据状态'" prop="status">
          <el-select
            v-model="queryParams.status"
            :placeholder="'请选择'"
            clearable
            class="!w-240px"
          >
            <el-option
              v-for="opt in getStrDictOptions(DICT_TYPE.DATA_RAW_STATUS)"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item class="portal-filter-actions">
          <el-button type="primary" @click="handleQuery">{{ '查询' }}</el-button>
          <el-button @click="resetQuery">{{ '重置' }}</el-button>
        </el-form-item>
      </el-form>
    </template>
    <template #default="{ tableHeight }">
      <el-table
        :height="tableHeight"
        ref="tableRef"
        v-loading="loading"
        :data="list"
        border
        @sort-change="handleSortChange"
        @selection-change="handleSelectionChange"
      >
        <!-- 多选列：仅切clip失败的master可勾选 -->
        <el-table-column type="selection" width="55" fixed="left" align="center" />
        <!-- 原始数据编号 -->
        <el-table-column
          :label="'原始数据编号'"
          align="center"
          prop="rawDataNo"
          min-width="280"
          show-overflow-tooltip
          sortable="custom"
        >
          <template #default="scope">
            <strong>{{ scope.row.rawDataNo || '-' }}</strong>
          </template>
        </el-table-column>
        <!-- 录制名称 -->
        <el-table-column
          :label="'录制名称'"
          align="center"
          prop="recordingName"
          min-width="280"
          show-overflow-tooltip
          sortable="custom"
        >
          <template #default="scope">
            <a
              v-if="hasDownloadUrls(scope.row)"
              :href="getPrimaryDownloadUrl(scope.row)"
              target="_blank"
              rel="noopener noreferrer"
              class="link cursor-pointer"
              @click.prevent.stop="handleDownload(scope.row)"
            >
              <el-icon class="download-icon"><Download /></el-icon>
              {{ scope.row.recordingName || '-' }}
            </a>
            <span v-else>{{ scope.row.recordingName || '-' }}</span>
          </template>
        </el-table-column>
        <!-- 设备类型 -->
        <el-table-column
          :label="'设备类型'"
          align="center"
          prop="device"
          min-width="100"
          show-overflow-tooltip
          sortable="custom"
        >
          <template #default="scope">
            <el-tag
              class="portal-status-chip"
              size="small"
              :type="getDictTagType(DICT_TYPE.DATA_RAW_DEVICE_TYPE, scope.row.device)"
            >
              {{
                getDictLabel(DICT_TYPE.DATA_RAW_DEVICE_TYPE, scope.row.device) ||
                  scope.row.device ||
                  '-'
              }}
            </el-tag>
          </template>
        </el-table-column>
        <!-- 数据类型 -->
        <el-table-column
          :label="'数据类型'"
          align="center"
          prop="dataType"
          min-width="100"
          show-overflow-tooltip
          sortable="custom"
        >
          <template #default="scope">
            <span>{{
              getDictLabel(DICT_TYPE.DATA_SLICE_DATA_TYPE, scope.row.dataType) ||
                scope.row.dataType ||
                '-'
            }}</span>
          </template>
        </el-table-column>
        <!-- 车辆ID -->
        <el-table-column
          :label="'车辆 ID'"
          align="center"
          prop="vehicleId"
          min-width="120"
          show-overflow-tooltip
          sortable="custom"
        />
        <!-- 关联采集记录ID -->
        <el-table-column
          :label="'关联采集记录ID'"
          align="center"
          prop="collectRecordId"
          min-width="130"
          show-overflow-tooltip
          sortable="custom"
        />
        <!-- 采集日期 -->
        <el-table-column
          :label="'采集日期'"
          align="center"
          prop="collectDate"
          min-width="120"
          show-overflow-tooltip
          sortable="custom"
        />
        <!-- 录制开始时间 -->
        <el-table-column
          :label="'录制开始时间'"
          align="center"
          prop="startTime"
          min-width="160"
          show-overflow-tooltip
          sortable="custom"
        >
          <template #default="scope">
            <span>{{ formatDate(scope.row.startTime) || '-' }}</span>
          </template>
        </el-table-column>
        <!-- 录制结束时间 -->
        <el-table-column
          :label="'录制结束时间'"
          align="center"
          prop="endTime"
          min-width="160"
          show-overflow-tooltip
          sortable="custom"
        >
          <template #default="scope">
            <span>{{ formatDate(scope.row.endTime) || '-' }}</span>
          </template>
        </el-table-column>
        <!-- 录制时长 -->
        <el-table-column
          :label="'录制时长'"
          align="center"
          prop="durationSec"
          min-width="110"
          show-overflow-tooltip
          sortable="custom"
        >
          <template #default="scope">
            <span>{{ formatDurationValue(scope.row.durationSec) }}</span>
          </template>
        </el-table-column>
        <!-- bag文件数量 -->
        <el-table-column
          :label="'bag文件数'"
          align="center"
          prop="fileCount"
          min-width="100"
          show-overflow-tooltip
          sortable="custom"
        />
        <!-- 总文件大小 -->
        <el-table-column
          :label="'总大小'"
          align="center"
          prop="totalSize"
          min-width="120"
          show-overflow-tooltip
          sortable="custom"
        >
          <template #default="scope">
            <span>{{ formatFileSize(scope.row.totalSize) || '-' }}</span>
          </template>
        </el-table-column>
        <!-- 存储路径 -->
        <el-table-column label="BOS存储路径" align="center" min-width="200" show-overflow-tooltip>
          <template #default="scope">
            <a
              v-if="scope.row.storagePath"
              class="link cursor-pointer"
              @click="handleCopyBos(scope.row.storagePath)"
            >
              {{ scope.row.storagePath }}
            </a>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <!-- 数据状态 -->
        <el-table-column :label="'数据状态'" align="center" min-width="100" show-overflow-tooltip>
          <template #default="scope">
            <el-tag
              class="portal-status-chip"
              :type="getDictTagType(DICT_TYPE.DATA_RAW_STATUS, scope.row.status)"
              size="small"
            >
              {{ getDictLabel(DICT_TYPE.DATA_RAW_STATUS, scope.row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <!-- 备注（仅clip_failed有值，悬浮显示全部） -->
        <el-table-column
          :label="'备注'"
          align="center"
          prop="errorMessage"
          min-width="150"
          show-overflow-tooltip
        >
          <template #default="scope">
            <span v-if="scope.row.errorMessage" class="error-message-text">{{ scope.row.errorMessage }}</span>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <!-- 创建时间 -->
        <el-table-column
          :label="'创建时间'"
          align="center"
          prop="createTime"
          min-width="160"
          show-overflow-tooltip
          sortable="custom"
        >
          <template #default="scope">
            <span>{{ formatDate(scope.row.createTime) || '-' }}</span>
          </template>
        </el-table-column>
        <!-- 操作 -->
        <el-table-column :label="'操作'" align="center" width="100" fixed="right">
          <template #default="scope">
            <el-button size="small" type="primary" link @click="handleDetails(scope.row)">
              {{ '详情' }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </template>
    <template #pagination>
      <Pagination
        :total="total"
        v-model:page="queryParams.pageNo"
        v-model:limit="queryParams.pageSize"
        @pagination="handlePagination"
      />
    </template>
  </DataTablePage>

  <!-- 详情弹窗 -->
  <DetailDialog v-model="detailVisible" :row="detailRow" />
</template>
<script lang="ts" setup>
import DataTablePage from '@/components/DataTablePage/index.vue'
import * as RawApi from '@/api/data/raw'
import type { ElTable } from 'element-plus'
import { Download } from '@element-plus/icons-vue'
import download from '@/utils/download'
import DetailDialog from './components/DetailDialog.vue'
import { formatFileSize } from '@/utils/file'
import { formatDate } from '@/utils/formatTime'
import { useUrlQuery } from '@/hooks/web/useUrlQuery'
import { DICT_TYPE, getDictLabel, getStrDictOptions, getDictOptions } from '@/utils/dict'
import type { DictDataType } from '@/utils/dict'

defineOptions({ name: 'DataRaw' })

const message = useMessage()

const loading = ref(true)
const total = ref(0)
const list = ref<RawApi.RawDataRespVO[]>([])
const tableRef = ref<InstanceType<typeof ElTable>>()
const isSyncingTableSort = ref(false)
const isListRefreshScheduled = ref(false)
const listTraceSeq = ref(0)
const detailVisible = ref(false)
const detailRow = ref<RawApi.RawDataRespVO | null>(null)

const queryParams = reactive<RawApi.RawPageParam>({
  pageNo: 1,
  pageSize: 10,
  rawDataNo: '',
  recordingName: '',
  device: '',
  dataType: '',
  vehicleId: '',
  collectRecordId: undefined,
  collectDateStart: '',
  collectDateEnd: '',
  startTime: '',
  endTime: '',
  status: '',
  uploadStatus: '',
  sortField: '',
  sortOrder: ''
})
const queryFormRef = ref()
const collectDateRange = ref<string[]>([])
const timeRange = ref<string[]>([])

const { syncToUrl } = useUrlQuery(queryParams, {
  keys: [
    'rawDataNo',
    'recordingName',
    'device',
    'dataType',
    'vehicleId',
    'collectRecordId',
    'collectDateStart',
    'collectDateEnd',
    'startTime',
    'endTime',
    'status',
    'uploadStatus',
    'pageNo',
    'pageSize',
    'sortField',
    'sortOrder'
  ],
  defaults: { pageNo: 1 },
  parsers: { pageNo: Number, pageSize: Number, collectRecordId: Number }
})

const getElementSortOrder = () => {
  return queryParams.sortOrder === 'asc'
    ? 'ascending'
    : queryParams.sortOrder === 'desc'
      ? 'descending'
      : null
}

const traceListFlow = (event: string, extra?: Record<string, unknown>) => {
  if (!import.meta.env.DEV) {
    return
  }

  const payload = {
    ts: new Date().toISOString(),
    pageNo: queryParams.pageNo,
    pageSize: queryParams.pageSize,
    sortField: queryParams.sortField,
    sortOrder: queryParams.sortOrder,
    ...extra
  }
  console.log(`[data-raw] ${event}`, payload)
}

const syncTableSortState = async () => {
  traceListFlow('syncTableSortState:start')
  isSyncingTableSort.value = true
  await nextTick()
  const order = getElementSortOrder()
  if (!queryParams.sortField || !order) {
    tableRef.value?.clearSort()
    await nextTick()
    isSyncingTableSort.value = false
    traceListFlow('syncTableSortState:clearSort')
    return
  }
  tableRef.value?.sort(queryParams.sortField, order)
  await nextTick()
  isSyncingTableSort.value = false
  traceListFlow('syncTableSortState:sort', { order })
}

/** 采集日期/采集时间 ref 转写到 queryParams（必须在 syncToUrl 之前调用，否则路由上带不上时间条件） */
const syncDateRangesToParams = () => {
  if (collectDateRange.value && collectDateRange.value.length === 2) {
    queryParams.collectDateStart = collectDateRange.value[0]
    queryParams.collectDateEnd = collectDateRange.value[1]
  } else {
    queryParams.collectDateStart = ''
    queryParams.collectDateEnd = ''
  }
  if (timeRange.value && timeRange.value.length === 2) {
    queryParams.startTime = timeRange.value[0]
    queryParams.endTime = timeRange.value[1]
  } else {
    queryParams.startTime = ''
    queryParams.endTime = ''
  }
}

/** 查询列表 */
const getList = async () => {
  const traceId = ++listTraceSeq.value
  traceListFlow('getList:start', { traceId })
  loading.value = true
  try {
    syncDateRangesToParams()
    traceListFlow('getList:request', { traceId })
    const data = await RawApi.getRawPage(queryParams)
    list.value = data.list
    total.value = data.total
    traceListFlow('getList:success', { traceId, total: data.total, listSize: data.list?.length })
  } finally {
    loading.value = false
    traceListFlow('getList:finally', { traceId })
  }
}

const scheduleGetList = () => {
  traceListFlow('scheduleGetList:called', { scheduled: isListRefreshScheduled.value })
  if (isListRefreshScheduled.value) {
    traceListFlow('scheduleGetList:skipped')
    return
  }

  isListRefreshScheduled.value = true
  nextTick(() => {
    isListRefreshScheduled.value = false
    traceListFlow('scheduleGetList:flushed')
    getList()
  })
}

/** 搜索 */
const handleQuery = () => {
  queryParams.pageNo = 1
  syncDateRangesToParams()
  syncToUrl()
  scheduleGetList()
}

/** 重置 */
const resetQuery = () => {
  queryFormRef.value.resetFields()
  collectDateRange.value = []
  timeRange.value = []
  queryParams.sortField = ''
  queryParams.sortOrder = ''
  syncTableSortState()
  queryParams.pageNo = 1
  syncDateRangesToParams()
  syncToUrl()
  scheduleGetList()
}

/** 表格排序 */
const handleSortChange = ({
  prop,
  order
}: {
  prop: string
  order: 'ascending' | 'descending' | null
}) => {
  traceListFlow('handleSortChange:received', {
    prop,
    order,
    isSyncingTableSort: isSyncingTableSort.value
  })
  if (isSyncingTableSort.value) {
    traceListFlow('handleSortChange:ignored')
    return
  }

  queryParams.pageNo = 1
  queryParams.sortField = order ? prop || '' : ''
  queryParams.sortOrder = order === 'ascending' ? 'asc' : order === 'descending' ? 'desc' : ''
  traceListFlow('handleSortChange:updated', { prop, order })
  syncToUrl()
  scheduleGetList()
}

const handlePagination = () => {
  traceListFlow('handlePagination')
  syncToUrl()
  scheduleGetList()
}

/** 表格多选变化 */
const selectedRows = ref<RawApi.RawDataRespVO[]>([])
const handleSelectionChange = (rows: RawApi.RawDataRespVO[]) => {
  selectedRows.value = rows
}

/** 重试切clip */
const CLIP_FAILED_STATUS = 'clip_failed'
const CLIP_RETRY_MAX_COUNT = 100
const retryClipLoading = ref(false)
const selectedClipFailedRows = computed(() =>
  selectedRows.value.filter((row) => row.status === CLIP_FAILED_STATUS)
)

const handleRetryClip = async () => {
  const rows = selectedClipFailedRows.value
  if (rows.length === 0) {
    message.warning('请先勾选切clip失败（clip_failed）的master数据')
    return
  }
  if (rows.length > CLIP_RETRY_MAX_COUNT) {
    message.warning(`单次最多重试 ${CLIP_RETRY_MAX_COUNT} 条，当前已勾选 ${rows.length} 条`)
    return
  }
  retryClipLoading.value = true
  try {
    const result = await RawApi.retryRawClip({ rawDataNos: rows.map((row) => row.rawDataNo) })
    if (result.successCount === result.total) {
      message.success(`重试完成：全部 ${result.total} 条触发成功`)
    } else {
      const skipped = result.items.filter((item) => !item.success)
      message.warning(
        `重试完成：成功 ${result.successCount} 条，未成功 ${result.total - result.successCount} 条；` +
          `如：${skipped.slice(0, 3).map((item) => `${item.sourceNo}（${item.message}）`).join('，')}`
      )
    }
    await getList()
  } finally {
    retryClipLoading.value = false
  }
}

/** 详情 */
const handleDetails = (row: RawApi.RawDataRespVO) => {
  detailRow.value = row
  detailVisible.value = true
}

/** 复制 BOS 地址到剪贴板 */
const handleCopyBos = async (filePath: string) => {
  try {
    await navigator.clipboard.writeText(filePath)
    message.success('BOS 地址已复制到剪贴板')
  } catch {
    message.error('复制失败，请手动复制')
  }
}

/** 下载文件（兼容单文件和多文件） */
const handleDownload = (row: Pick<RawApi.RawDataRespVO, 'downloadUrlList'>) => {
  const urls = download.urlList(row.downloadUrlList)
  if (urls.length === 0) {
    message.warning('暂无可下载文件')
    return
  }

  if (urls.length > 1) {
    message.success('已开始批量下载文件')
  }
}

const hasDownloadUrls = (row: Pick<RawApi.RawDataRespVO, 'downloadUrlList'>) => {
  return download.normalizeUrlList(row.downloadUrlList).length > 0
}

const getPrimaryDownloadUrl = (row: Pick<RawApi.RawDataRespVO, 'downloadUrlList'>) => {
  return download.primaryUrl(row.downloadUrlList)
}

type TagType = 'warning' | 'primary' | 'success' | 'info' | 'danger' | undefined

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

/** 从字典获取标签类型 */
const getDictTagType = (dictType: string, value: string): TagType => {
  const options = getDictOptions(dictType)
  const option = options.find((opt: DictDataType) => String(opt.value) === String(value))
  return (option?.colorType as TagType) || 'info'
}

onMounted(() => {
  // useUrlQuery 已从 URL 恢复 queryParams，同步日期范围和时间范围
  if (queryParams.collectDateStart && queryParams.collectDateEnd) {
    collectDateRange.value = [queryParams.collectDateStart, queryParams.collectDateEnd]
  }
  if (queryParams.startTime && queryParams.endTime) {
    timeRange.value = [queryParams.startTime, queryParams.endTime]
  }
  traceListFlow('onMounted')
  syncTableSortState()
  scheduleGetList()
})
</script>
<style scoped>
.error-message-text {
  color: var(--app-color-error);
}

.link {
  color: var(--app-color-primary);
  text-decoration: none;
}

.link:hover {
  text-decoration: underline;
}

.download-icon {
  margin-right: var(--app-space-4);
  vertical-align: middle;
  font-size: var(--app-font-size);
}

.cursor-pointer {
  cursor: pointer;
}
</style>
