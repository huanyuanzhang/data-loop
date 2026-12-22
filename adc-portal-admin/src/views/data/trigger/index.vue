<template>
  <DataTablePage title="Trigger数据列表">
    <template #filter>
      <!-- 搜索区域 -->
      <el-form
        class=""
        :model="queryParams"
        ref="queryFormRef"
        :inline="true"
        label-width="100px"
      >
        <el-form-item :label="'数据编号'" prop="triggerDataNo">
          <el-input
            v-model="queryParams.triggerDataNo"
            :placeholder="'TRIG-E2520_0038-BAG-20260429'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'Trigger ID'" prop="triggerId">
          <el-input
            v-model="queryParams.triggerId"
            :placeholder="'请输入 Trigger ID'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'Trigger名称'" prop="triggerName">
          <el-input
            v-model="queryParams.triggerName"
            :placeholder="'请输入 Trigger名称'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'事件ID'" prop="eventId">
          <el-input
            v-model="queryParams.eventId"
            :placeholder="'event_123456'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'任务ID'" prop="taskId">
          <el-input
            v-model="queryParams.taskId"
            :placeholder="'task_7890'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'车辆ID'" prop="vehicleId">
          <el-input
            v-model="queryParams.vehicleId"
            :placeholder="'E2520_0038'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'车架号VIN'" prop="vin">
          <el-input
            v-model="queryParams.vin"
            :placeholder="'LJ1ABC123DEF456789'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'文件名'" prop="fileName">
          <el-input
            v-model="queryParams.fileName"
            :placeholder="'请输入文件名'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'文件类型'" prop="fileType">
          <el-select
            v-model="queryParams.fileType"
            :placeholder="'请选择'"
            clearable
            class="!w-240px"
          >
            <el-option
              v-for="opt in getStrDictOptions(DICT_TYPE.TRIGGER_FILE_TYPE)"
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
            <el-option label="bag" value="bag" />
            <el-option label="ebag" value="ebag" />
            <el-option label="log" value="log" />
            <el-option label="can" value="can" />
          </el-select>
        </el-form-item>
        <el-form-item :label="'PingCode'" prop="pingCodeNo">
          <el-input
            v-model="queryParams.pingCodeNo"
            :placeholder="'L4-22432'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'触发时间'" prop="triggerTimeRange">
          <el-date-picker
            v-model="triggerTimeRange"
            type="datetimerange"
            :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]"
            :start-placeholder="'开始时间'"
            :end-placeholder="'结束时间'"
            value-format="YYYY-MM-DD HH:mm:ss"
            range-separator="至"
            class="!w-360px"
          />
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
      >
        <!-- 1. 数据编号 -->
        <el-table-column
          :label="'数据编号'"
          align="center"
          prop="triggerDataNo"
          min-width="220"
          show-overflow-tooltip
          sortable="custom"
        >
          <template #default="scope">
            <strong>{{ scope.row.triggerDataNo || '-' }}</strong>
          </template>
        </el-table-column>
        <!-- Trigger ID -->
        <el-table-column
          :label="'Trigger ID'"
          align="center"
          prop="triggerId"
          min-width="160"
          show-overflow-tooltip
          sortable="custom"
        >
          <template #default="scope">
            <span>{{ scope.row.triggerId || '-' }}</span>
          </template>
        </el-table-column>
        <!-- Trigger名称 -->
        <el-table-column
          :label="'Trigger名称'"
          align="center"
          prop="triggerName"
          min-width="160"
          show-overflow-tooltip
          sortable="custom"
        >
          <template #default="scope">
            <span>{{ scope.row.triggerName || '-' }}</span>
          </template>
        </el-table-column>
        <!-- 2. 文件名（点击可下载） -->
        <el-table-column
          :label="'文件名'"
          align="center"
          prop="fileName"
          min-width="220"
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
              {{ scope.row.fileName || '-' }}
            </a>
            <span v-else>{{ scope.row.fileName || '-' }}</span>
          </template>
        </el-table-column>
        <!-- 3. 事件ID -->
        <el-table-column
          :label="'事件ID'"
          align="center"
          prop="eventId"
          min-width="140"
          show-overflow-tooltip
        >
          <template #default="scope">
            <a
              v-if="canOpenUploadTask && scope.row.eventId"
              class="link"
              @click="handleGoToTaskByEvent(scope.row.eventId)"
            >
              {{ scope.row.eventId }}
            </a>
            <span v-else>{{ scope.row.eventId || '-' }}</span>
          </template>
        </el-table-column>
        <!-- 4. 任务ID -->
        <el-table-column
          :label="'任务ID'"
          align="center"
          prop="taskId"
          min-width="120"
          show-overflow-tooltip
        >
          <template #default="scope">
            <a
              v-if="canOpenUploadTask && scope.row.taskId"
              class="link"
              @click="handleGoToTask(scope.row.taskId)"
            >
              {{ scope.row.taskId }}
            </a>
            <span v-else>{{ scope.row.taskId || '-' }}</span>
          </template>
        </el-table-column>
        <!-- 5. 车辆ID -->
        <el-table-column
          :label="'车辆 ID'"
          align="center"
          prop="vehicleId"
          min-width="120"
          show-overflow-tooltip
          sortable="custom"
        />
        <!-- 6. 车架号VIN -->
        <el-table-column
          :label="'车架号VIN'"
          align="center"
          prop="vin"
          min-width="180"
          show-overflow-tooltip
        />
        <!-- 7. 文件类型 -->
        <el-table-column :label="'文件类型'" align="center" min-width="100" show-overflow-tooltip>
          <template #default="scope">
            <el-tag class="portal-status-chip" v-if="scope.row.fileType" size="small" type="info">{{
              scope.row.fileType
            }}</el-tag>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <!-- 8. 数据类型 -->
        <el-table-column :label="'数据类型'" align="center" min-width="100" show-overflow-tooltip>
          <template #default="scope">
            <span>{{ scope.row.dataType || '-' }}</span>
          </template>
        </el-table-column>
        <!-- 9. 文件大小 -->
        <el-table-column :label="'文件大小'" align="center" min-width="110" show-overflow-tooltip>
          <template #default="scope">
            <span>{{ formatFileSize(scope.row.fileSize) || '-' }}</span>
          </template>
        </el-table-column>
        <!-- 10. 关联PingCode -->
        <el-table-column
          :label="'关联 PingCode'"
          align="center"
          prop="pingCodeNo"
          min-width="180"
          show-overflow-tooltip
        >
          <template #default="scope">
            <a
              v-if="scope.row.pingCodeUrl"
              :href="scope.row.pingCodeUrl"
              target="_blank"
              class="link"
            >
              {{ scope.row.pingCodeNo || '-' }}
            </a>
            <span v-else>{{ scope.row.pingCodeNo || '-' }}</span>
          </template>
        </el-table-column>
        <!-- 11. 触发时间 -->
        <el-table-column
          :label="'触发时间'"
          align="center"
          prop="triggerTime"
          min-width="160"
          show-overflow-tooltip
          sortable="custom"
        >
          <template #default="scope">
            <span>{{ formatTimestamp(scope.row.triggerTime) }}</span>
          </template>
        </el-table-column>
        <!-- 12. BOS路径 -->
        <el-table-column label="BOS路径" align="center" min-width="200" show-overflow-tooltip>
          <template #default="scope">
            <a
              v-if="scope.row.ossPath"
              class="link cursor-pointer"
              @click="handleCopyPath(scope.row.ossPath)"
            >
              {{ scope.row.ossPath }}
            </a>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <!-- 13. 创建时间 -->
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
        <!-- 14. 操作：详情 + 可视化 -->
        <el-table-column :label="'操作'" align="center" width="160" fixed="right">
          <template #default="scope">
            <div class="action-cell">
              <el-button
                class="action-btn"
                size="small"
                type="primary"
                link
                @click.stop="handleDetails(scope.row)"
              >
                {{ '详情' }}
              </el-button>
              <el-tooltip
                :content="getVizDisabledReason(scope.row)"
                :disabled="
                  scope.row.vizDataList &&
                    scope.row.vizDataList.length > 0 &&
                    scope.row.dataType !== 'can' &&
                    scope.row.dataType !== 'log'
                "
                placement="top"
              >
                <el-button
                  class="action-btn"
                  size="small"
                  type="primary"
                  link
                  :disabled="
                    !scope.row.vizDataList ||
                      scope.row.vizDataList.length === 0 ||
                      scope.row.dataType === 'can' ||
                      scope.row.dataType === 'log'
                  "
                  @click.stop="handleOpenVizDialog(scope.row)"
                >
                  {{ '可视化' }}
                </el-button>
              </el-tooltip>
            </div>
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

  <!-- 可视化列表弹窗 -->
  <AppDialog v-model="vizDialogVisible" title="可视化列表" width="750px" destroy-on-close>
    <el-table :data="currentVizList" border size="small">
      <el-table-column label="可视化类型" prop="type" min-width="120" align="center">
        <template #default="scope">
          <span>{{ scope.row.type?.toUpperCase() || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="转换开始时间" min-width="160" align="center">
        <template #default="scope">
          <span>{{ formatDate(new Date(scope.row.convertStartTime)) || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="转换结束时间" min-width="160" align="center">
        <template #default="scope">
          <span>{{
            isVizReady(scope.row) ? formatDate(new Date(scope.row.convertEndTime)) : '-'
          }}</span>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="100" align="center">
        <template #default="scope">
          <el-tag
            class="portal-status-chip"
            :type="getDictTagType(DICT_TYPE.DATA_SLICE_VIZ_CONVERT_STATUS, scope.row.convertStatus)"
            size="small"
          >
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
          <div class="flex flex-col gap-4px">
            <a
              v-if="isVizReady(scope.row) && scope.row.foxgloveUrl"
              :href="buildVisualizationUrl({ url: scope.row.foxgloveUrl, row: currentVizRow })"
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
            >-</span
            >
          </div>
        </template>
      </el-table-column>
    </el-table>
    <template #footer>
      <el-button @click="vizDialogVisible = false">关闭</el-button>
    </template>
  </AppDialog>
</template>
<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import DataTablePage from '@/components/DataTablePage/index.vue'
import * as TriggerApi from '@/api/data/trigger'
import type { VizDataItem } from '@/api/data/trigger'
import type { ElTable } from 'element-plus'
import DetailDialog from './components/DetailDialog.vue'
import { Download } from '@element-plus/icons-vue'
import download from '@/utils/download'
import { formatFileSize } from '@/utils/file'
import { formatDate } from '@/utils/formatTime'
import { useUrlQuery } from '@/hooks/web/useUrlQuery'
import { useRouter, useRoute } from 'vue-router'
import { DICT_TYPE, getDictLabel, getStrDictOptions, getDictOptions } from '@/utils/dict'
import type { DictDataType } from '@/utils/dict'

defineOptions({ name: 'DataTrigger' })

const message = useMessage()
const router = useRouter()
const canOpenUploadTask = router.hasRoute('TriggerUploadTask')
const route = useRoute()

const loading = ref(true)
const total = ref(0)
const list = ref<TriggerApi.TriggerDataRespVO[]>([])
const tableRef = ref<InstanceType<typeof ElTable>>()
const isSyncingTableSort = ref(false)
const isListRefreshScheduled = ref(false)
const listTraceSeq = ref(0)
const detailVisible = ref(false)
const detailRow = ref<TriggerApi.TriggerDataRespVO | null>(null)
// 可视化弹窗
const vizDialogVisible = ref(false)
const currentVizList = ref<VizDataItem[]>([])
const currentVizRow = ref<TriggerApi.TriggerDataRespVO | null>(null)

const queryParams = reactive<TriggerApi.TriggerPageParam>({
  pageNo: 1,
  pageSize: 10,
  triggerDataNo: '',
  triggerId: '',
  triggerName: '',
  eventId: '',
  taskId: '',
  vehicleId: '',
  vin: '',
  fileName: '',
  fileType: '',
  dataType: '',
  pingCodeId: '',
  pingCodeNo: '',
  triggerTimeStart: '',
  triggerTimeEnd: '',
  sortField: '',
  sortOrder: ''
})
const queryFormRef = ref()
const triggerTimeRange = ref<string[]>([])

const { syncToUrl } = useUrlQuery(queryParams, {
  keys: [
    'triggerDataNo',
    'triggerId',
    'triggerName',
    'eventId',
    'taskId',
    'vehicleId',
    'vin',
    'fileName',
    'fileType',
    'dataType',
    'pingCodeNo',
    'triggerTimeStart',
    'triggerTimeEnd',
    'pageNo',
    'pageSize',
    'sortField',
    'sortOrder'
  ],
  defaults: { pageNo: 1 },
  parsers: { pageNo: Number, pageSize: Number }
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
  console.log(`[data-trigger] ${event}`, payload)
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

/** 触发时间 ref 转写到 queryParams（必须在 syncToUrl 之前调用，否则路由上带不上时间条件） */
const syncTriggerTimeRangeToParams = () => {
  if (triggerTimeRange.value && triggerTimeRange.value.length === 2) {
    queryParams.triggerTimeStart = triggerTimeRange.value[0]
    queryParams.triggerTimeEnd = triggerTimeRange.value[1]
  } else {
    queryParams.triggerTimeStart = ''
    queryParams.triggerTimeEnd = ''
  }
}

/** 查询列表 */
const getList = async () => {
  const traceId = ++listTraceSeq.value
  traceListFlow('getList:start', { traceId })
  loading.value = true
  try {
    syncTriggerTimeRangeToParams()
    traceListFlow('getList:request', { traceId })
    const data = await TriggerApi.getTriggerPage(queryParams)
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
  syncTriggerTimeRangeToParams()
  syncToUrl()
  scheduleGetList()
}

/** 重置 */
const resetQuery = () => {
  queryFormRef.value.resetFields()
  triggerTimeRange.value = []
  queryParams.sortField = ''
  queryParams.sortOrder = ''
  syncTableSortState()
  queryParams.pageNo = 1
  syncTriggerTimeRangeToParams()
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

/** 详情 */
const handleDetails = (row: TriggerApi.TriggerDataRespVO) => {
  detailRow.value = row
  detailVisible.value = true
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

/** 复制路径到剪贴板 */
const handleCopyPath = async (filePath: string) => {
  try {
    await navigator.clipboard.writeText(filePath)
    message.success('路径已复制到剪贴板')
  } catch {
    message.error('复制失败，请手动复制')
  }
}

/** 下载文件（兼容单文件和多文件，支持JSON字符串格式） */
const resolveDownloadSource = (
  row: Pick<TriggerApi.TriggerDataRespVO, 'downloadUrl' | 'downloadUrlList'>
) => {
  return row.downloadUrlList ?? row.downloadUrl
}

const handleDownload = (
  row: Pick<TriggerApi.TriggerDataRespVO, 'downloadUrl' | 'downloadUrlList'>
) => {
  const urls = download.urlList(resolveDownloadSource(row))
  if (urls.length === 0) {
    message.warning('暂无可下载文件')
    return
  }

  if (urls.length > 1) {
    message.success('已开始批量下载文件')
  }
}

const hasDownloadUrls = (
  row: Pick<TriggerApi.TriggerDataRespVO, 'downloadUrl' | 'downloadUrlList'>
) => {
  return download.normalizeUrlList(resolveDownloadSource(row)).length > 0
}

const getPrimaryDownloadUrl = (
  row: Pick<TriggerApi.TriggerDataRespVO, 'downloadUrl' | 'downloadUrlList'>
) => {
  return download.primaryUrl(resolveDownloadSource(row))
}

/** 打开可视化列表弹窗 */
const handleOpenVizDialog = (row: TriggerApi.TriggerDataRespVO) => {
  currentVizRow.value = row
  currentVizList.value = row.vizDataList || []
  vizDialogVisible.value = true
}

type VisualizationLaunchRow = Pick<
  TriggerApi.TriggerDataRespVO,
  'downloadUrl' | 'downloadUrlList' | 'fileName'
>

type VisualizationLaunchPayload = {
  url: string
  row: VisualizationLaunchRow
}

const setVisualizationQuery = (searchParams: URLSearchParams, key: string, value: unknown) => {
  if (value === null || value === undefined) {
    return
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return
    searchParams.set(key, trimmed)
    return
  }
  searchParams.set(key, String(value))
}

const buildVisualizationUrl = ({ url, row }: VisualizationLaunchPayload) => {
  const nextUrl = new URL(url, window.location.origin)
  const downloadUrls = download.normalizeUrlList(resolveDownloadSource(row))
  const primaryDownloadUrl = downloadUrls[0] || ''

  setVisualizationQuery(nextUrl.searchParams, 'downloadUrl', primaryDownloadUrl)
  if (downloadUrls.length > 0) {
    nextUrl.searchParams.set('downloadUrlList', JSON.stringify(downloadUrls))
  }
  setVisualizationQuery(nextUrl.searchParams, 'fileName', row.fileName)

  return nextUrl.toString()
}

/** 兼容秒/毫秒级时间戳格式化 */
const formatTimestamp = (value: string | number | undefined | null) => {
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

/** 可视化数据是否可用 */
const isVizReady = (viz: VizDataItem) => {
  return (
    getDictLabel(DICT_TYPE.DATA_SLICE_VIZ_CONVERT_STATUS, viz.convertStatus) === '已完成' ||
    viz.convertStatus === 'completed'
  )
}

/** 获取可视化按钮禁用原因 */
const getVizDisabledReason = (row: TriggerApi.TriggerDataRespVO) => {
  if (row.dataType === 'can' || row.dataType === 'log') {
    return `${row.dataType}不支持可视化`
  }
  if (!row.vizDataList || row.vizDataList.length === 0) {
    return '暂无可视化'
  }
  return ''
}

type TagType = 'warning' | 'primary' | 'success' | 'info' | 'danger' | undefined

/** 从字典获取标签类型 */
const getDictTagType = (dictType: string, value: string): TagType => {
  const options = getDictOptions(dictType)
  const option = options.find((opt: DictDataType) => String(opt.value) === String(value))
  return (option?.colorType as TagType) || 'info'
}

onMounted(() => {
  // useUrlQuery 已从 URL 恢复 queryParams，同步时间范围
  if (queryParams.triggerTimeStart && queryParams.triggerTimeEnd) {
    triggerTimeRange.value = [queryParams.triggerTimeStart, queryParams.triggerTimeEnd]
  }
  // 显式处理路由 query 中的 eventId（支持从 trigger 控制台带事件ID跳转）
  const routeEventId = route.query.eventId
  if (typeof routeEventId === 'string' && routeEventId.trim()) {
    queryParams.eventId = routeEventId.trim()
  }
  traceListFlow('onMounted')
  syncTableSortState()
  scheduleGetList()
})

// 监听路由 query 变化，组件复用时仍按 eventId 查询
watch(
  () => route.query.eventId,
  (val) => {
    const nextVal = typeof val === 'string' ? val.trim() : ''
    if ((queryParams.eventId || '') === nextVal) return
    queryParams.eventId = nextVal
    queryParams.pageNo = 1
    scheduleGetList()
  }
)
</script>
<style scoped>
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

.action-cell {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--app-space-6);
  white-space: nowrap;
}

.action-cell :deep(.action-btn) {
  min-width: 56px;
  padding: var(--app-space-4) var(--app-space-8);
  margin-left: 0;
}

.action-cell :deep(.el-button + .el-button) {
  margin-left: 0;
}
</style>
