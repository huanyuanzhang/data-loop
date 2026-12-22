<template>
  <DataTablePage title="切片数据列表">
    <template #toolbar>
      <div class="slice-table-actions">
        <el-button
          type="primary"
          :loading="retryClipLoading"
          :disabled="selectedClipFailedRows.length === 0"
          @click="handleRetryClip"
        >
          重试切clip ({{ selectedClipFailedRows.length }})
        </el-button>
        <el-button
          type="primary"
          :disabled="selectedRows.length === 0"
          @click="handleBatchAddToDrawer"
        >
          加入已勾选 ({{ selectedRows.length }})
        </el-button>
        <el-button :loading="addAllFetching" @click="handleAddFilteredToDrawer">
          一键加入筛选结果 ({{ total }})
        </el-button>
        <el-button plain @click="drawerVisible = true">
          查看抽屉箱
          <el-badge v-if="drawerItems.length > 0" :value="drawerItems.length" class="drawer-badge" />
        </el-button>
      </div>
    </template>
    <template #filter>
      <!-- 搜索区域：对齐设计稿 filter 布局 -->
      <el-form
        class=""
        :model="queryParams"
        ref="queryFormRef"
        :inline="true"
        label-width="120px"
      >
        <el-form-item :label="'数据编号'" prop="sliceDataNo">
          <el-input
            v-model="queryParams.sliceDataNo"
            :placeholder="'clip_20260603_001.mcap'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'车辆 ID'" prop="vehicleId">
          <el-input
            v-model="queryParams.vehicleId"
            :placeholder="'DW-L4-001'"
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
            :start-placeholder="'开始时间'"
            :end-placeholder="'结束时间'"
            value-format="YYYYMMDD"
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
        <el-form-item :label="'PingCode 编号'" prop="pingCodeNo">
          <el-input
            v-model="queryParams.pingCodeNo"
            :placeholder="'L4-14595'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'PingCode 标题'" prop="pingCodeTitle">
          <el-input
            v-model="queryParams.pingCodeTitle"
            :placeholder="'支持模糊搜索'"
            clearable
            @keyup.enter="handleQuery"
            class="!w-240px"
          />
        </el-form-item>
        <el-form-item :label="'文件格式'" prop="fileType">
          <el-select
            v-model="queryParams.fileType"
            :placeholder="'请选择'"
            clearable
            class="!w-240px"
          >
            <el-option
              v-for="opt in getStrDictOptions(DICT_TYPE.DATA_SLICE_FILE_TYPE)"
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
        <el-form-item prop="topic">
          <template #label>
            <span class="topic-label">
              Topic
              <el-tooltip
                content="输入完整 topic 名称，多个用逗号分隔，同时包含全部 topic 才命中"
                placement="top"
              >
                <Icon icon="ep:question-filled" class="topic-label-tip" />
              </el-tooltip>
            </span>
          </template>
          <el-input
            v-model="queryParams.topic"
            clearable
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item :label="'状态'" prop="status">
          <el-select
            v-model="queryParams.status"
            :placeholder="'请选择'"
            clearable
            class="!w-240px"
          >
            <el-option
              v-for="opt in getStrDictOptions(DICT_TYPE.DATA_SLICE_DATA_STATUS)"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="'质检状态'" prop="qcStatus">
          <el-select
            v-model="queryParams.qcStatus"
            :placeholder="'请选择'"
            clearable
            class="!w-240px"
          >
            <el-option
              v-for="opt in getStrDictOptions(DICT_TYPE.DATA_SLICE_STATUS)"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="'L4 模块'" prop="moduleName">
          <el-select
            v-model="queryParams.moduleName"
            :placeholder="'请选择'"
            clearable
            class="!w-240px"
          >
            <el-option
              v-for="opt in getStrDictOptions(DICT_TYPE.DATA_SLICE_MODULE_NAME)"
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
        <!-- 1. 多选列 -->
        <el-table-column type="selection" width="55" fixed="left" align="center" />
        <!-- 2. 数据编号 -->
        <el-table-column
          :label="'数据编号'"
          align="center"
          prop="sliceDataNo"
          min-width="160"
          show-overflow-tooltip
          sortable="custom"
        >
          <template #default="scope">
            <strong>{{ scope.row.sliceDataNo || '-' }}</strong>
          </template>
        </el-table-column>
        <!-- 3. 文件名称（点击可下载） -->
        <el-table-column
          :label="'文件名'"
          align="center"
          prop="fileName"
          min-width="160"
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
        <!-- 4. 车辆 ID -->
        <el-table-column
          :label="'车辆 ID'"
          align="center"
          prop="vehicleId"
          min-width="120"
          show-overflow-tooltip
          sortable="custom"
        />
        <!-- 5. 采集日期 -->
        <el-table-column
          :label="'采集日期'"
          align="center"
          prop="collectDate"
          min-width="120"
          show-overflow-tooltip
          sortable="custom"
        />
        <!-- 6. 文件格式 -->
        <el-table-column :label="'文件格式'" align="center" min-width="110" show-overflow-tooltip>
          <template #default="scope">
            <el-tag class="portal-status-chip" v-if="scope.row.fileType" size="small" type="info">{{
              scope.row.fileType
            }}</el-tag>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <!-- 7. 数据大小 -->
        <el-table-column
          :label="'数据大小'"
          align="center"
          prop="size"
          min-width="110"
          show-overflow-tooltip
          sortable="custom"
        >
          <template #default="scope">
            <span>{{ formatFileSize(scope.row.size) || '-' }}</span>
          </template>
        </el-table-column>
        <!-- 8. 数据类型 -->
        <el-table-column :label="'数据类型'" align="center" min-width="100" show-overflow-tooltip>
          <template #default="scope">
            <span>{{ scope.row.dataType || '-' }}</span>
          </template>
        </el-table-column>
        <!-- 8. 关联 PingCode（显示编号） -->
        <el-table-column
          :label="'关联 PingCode'"
          align="center"
          prop="pingCodeNo"
          min-width="140"
          show-overflow-tooltip
          sortable="custom"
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
        <!-- 9. PingCode 标题 -->
        <el-table-column
          :label="'PingCode 标题'"
          align="center"
          min-width="140"
          show-overflow-tooltip
        >
          <template #default="scope">
            <span>{{ scope.row.pingCodeTitle || '-' }}</span>
          </template>
        </el-table-column>
        <!-- 10. 问题发生时间 -->
        <el-table-column
          :label="'问题发生时间'"
          align="center"
          prop="pingCodeIssueTime"
          min-width="160"
          show-overflow-tooltip
          sortable="custom"
        >
          <template #default="scope">
            <span>{{ formatTimestamp(scope.row.pingCodeIssueTime) }}</span>
          </template>
        </el-table-column>
        <!-- 11. BOS（点击复制地址） -->
        <el-table-column label="BOS路径" align="center" min-width="160" show-overflow-tooltip>
          <template #default="scope">
            <a
              v-if="scope.row.filePath"
              class="link cursor-pointer"
              @click="handleCopyBos(scope.row.filePath)"
            >
              {{ scope.row.filePath }}
            </a>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <!-- 11. 状态 -->
        <el-table-column :label="'状态'" align="center" min-width="100" show-overflow-tooltip>
          <template #default="scope">
            <el-tag
              class="portal-status-chip"
              :type="getDictTagType(DICT_TYPE.DATA_SLICE_DATA_STATUS, scope.row.status)"
              size="small"
            >
              {{ getDictLabel(DICT_TYPE.DATA_SLICE_DATA_STATUS, scope.row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <!-- 12. 质检状态 -->
        <el-table-column :label="'质检状态'" align="center" min-width="100" show-overflow-tooltip>
          <template #default="scope">
            <el-tag
              class="portal-status-chip"
              :type="getDictTagType(DICT_TYPE.DATA_SLICE_STATUS, scope.row.qcStatus)"
              size="small"
            >
              {{ getDictLabel(DICT_TYPE.DATA_SLICE_STATUS, scope.row.qcStatus) }}
            </el-tag>
          </template>
        </el-table-column>
        <!-- 12.1 备注（仅clip_failed有值，悬浮显示全部） -->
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
        <!-- 13. L4 模块 -->
        <el-table-column
          :label="'L4 模块'"
          align="center"
          prop="moduleName"
          min-width="100"
          show-overflow-tooltip
        />
        <!-- 14. 创建时间 -->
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
        <!-- 15. 操作：详情 + 可视化 + 加入抽屉 -->
        <el-table-column :label="'操作'" align="center" width="240" fixed="right">
          <template #default="scope">
            <div class="action-cell">
              <el-button class="action-btn" size="small" @click="handleDetails(scope.row)">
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
                  :disabled="
                    !scope.row.vizDataList ||
                      scope.row.vizDataList.length === 0 ||
                      scope.row.dataType === 'can' ||
                      scope.row.dataType === 'log'
                  "
                  @click="handleOpenVizDialog(scope.row)"
                >
                  {{ '可视化' }}
                </el-button>
              </el-tooltip>
              <el-button
                class="action-btn"
                size="small"
                disabled
                @click="handleAddToDrawer(scope.row)"
              >
                {{ '加入抽屉' }}
              </el-button>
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

  <!-- 抽屉箱 -->
  <el-drawer v-model="drawerVisible" title="已选数据抽屉箱" size="480px" direction="rtl">
    <div class="mb-12px text-[var(--app-font-size)] text-[var(--app-color-text-secondary)]">
      已选 <strong class="text-primary">{{ drawerItems.length }}</strong> 条切片数据
    </div>
    <el-table :data="drawerItems" border size="small" max-height="500">
      <el-table-column label="切片编号" prop="sliceDataNo" min-width="140" show-overflow-tooltip />
      <el-table-column label="PingCode 编号" prop="pingCodeNo" width="120" show-overflow-tooltip />
      <el-table-column label="车辆ID" prop="vehicleId" width="100" show-overflow-tooltip />
      <el-table-column label="文件名" prop="fileName" min-width="120" show-overflow-tooltip />
      <el-table-column label="采集日期" prop="collectDate" width="110" show-overflow-tooltip />
      <el-table-column fixed="right" label="操作" width="70" align="center">
        <template #default="{ $index }">
          <el-button link type="danger" size="small" @click="handleRemoveFromDrawer($index)"
          >移除</el-button
          >
        </template>
      </el-table-column>
    </el-table>
    <template #footer>
      <div class="flex justify-between" style="width: 100%">
        <el-button @click="handleClearDrawer">清空</el-button>
        <div class="flex gap-8px">
          <el-button @click="drawerVisible = false">关闭</el-button>
          <el-button
            type="primary"
            :disabled="drawerItems.length === 0"
            @click="openCreateDatasetDialog"
          >
            生成送标数据集
          </el-button>
        </div>
      </div>
    </template>
  </el-drawer>

  <!-- 创建送标数据集弹窗 -->
  <AppDialog v-model="createDatasetVisible" title="新建送标数据集" width="480px" destroy-on-close :loading="(createLoading)">
    <el-form :model="createForm" label-width="120px">
      <el-form-item label="数据集名称" required>
        <el-input v-model="createForm.datasetName" placeholder="请输入数据集名称" />
      </el-form-item>
      <el-form-item label="数据类型">
        <el-tag class="portal-status-chip" type="primary">切片数据(CLIP)</el-tag>
      </el-form-item>
      <el-form-item label="已选数据量">
        <span class="font-600">{{ drawerItems.length }} 条</span>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="(createLoading)" @click="createDatasetVisible = false">取消</el-button>
      <el-button :disabled="(createLoading)" type="primary" :loading="createLoading" @click="handleCreateDataset"
      >确认创建</el-button
      >
    </template>
  </AppDialog>
</template>
<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import DataTablePage from '@/components/DataTablePage/index.vue'
import * as SliceApi from '@/api/data/slice'
import * as DatasetApi from '@/api/label/dataset'
import type { VizDataItem } from '@/api/data/slice'
import type { ElTable } from 'element-plus'
import DetailDialog from './components/DetailDialog.vue'
import { Download } from '@element-plus/icons-vue'
import download from '@/utils/download'
import { formatFileSize } from '@/utils/file'
import { formatDate } from '@/utils/formatTime'
import { useUrlQuery } from '@/hooks/web/useUrlQuery'
import { DICT_TYPE, getDictLabel, getStrDictOptions, getDictOptions } from '@/utils/dict'
import type { DictDataType } from '@/utils/dict'

defineOptions({ name: 'DataSlice' })

const message = useMessage()

const loading = ref(true)
const total = ref(0)
const list = ref([])
const tableRef = ref<InstanceType<typeof ElTable>>()
const isSyncingTableSort = ref(false)
const isListRefreshScheduled = ref(false)
const listTraceSeq = ref(0)
const selectedRowId = ref<number | undefined>(undefined)
const selectedRow = ref<SliceApi.SliceDataRespVO | null>(null)
const selectedRows = ref<SliceApi.SliceDataRespVO[]>([])
const detailVisible = ref(false)
const detailRow = ref<SliceApi.SliceDataRespVO | null>(null)
// 可视化弹窗
const vizDialogVisible = ref(false)
const currentVizList = ref<SliceApi.VizDataItem[]>([])
const currentVizRow = ref<SliceApi.SliceDataRespVO | null>(null)

// 抽屉箱
const drawerVisible = ref(false)
const drawerItems = ref<SliceApi.SliceDataRespVO[]>([])

// 创建数据集
const createDatasetVisible = ref(false)
const createLoading = ref(false)
const createForm = reactive({ datasetName: '' })
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  sliceDataNo: '',
  rawDataId: undefined,
  fileName: '',
  fileType: '',
  dataType: '',
  vehicleId: '',
  moduleName: '',
  topic: '',
  collectDateStart: '',
  collectDateEnd: '',
  status: '',
  qcStatus: '',
  pingCodeNo: '',
  pingCodeTitle: '',
  sortField: '',
  sortOrder: ''
})
const queryFormRef = ref()
const collectDateRange = ref<string[]>([])

const { syncToUrl } = useUrlQuery(queryParams, {
  keys: [
    'sliceDataNo',
    'fileName',
    'fileType',
    'dataType',
    'vehicleId',
    'moduleName',
    'topic',
    'status',
    'qcStatus',
    'pingCodeNo',
    'pingCodeTitle',
    'collectDateStart',
    'collectDateEnd',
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
  console.log(`[data-slice] ${event}`, payload)
  console.trace(`[data-slice] ${event}`)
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

/** 采集日期 ref 转写到 queryParams（必须在 syncToUrl 之前调用，否则路由上带不上日期条件） */
const syncCollectDateRangeToParams = () => {
  if (collectDateRange.value && collectDateRange.value.length === 2) {
    queryParams.collectDateStart = collectDateRange.value[0]
    queryParams.collectDateEnd = collectDateRange.value[1]
  } else {
    queryParams.collectDateStart = ''
    queryParams.collectDateEnd = ''
  }
}

/** 查询列表 */
const getList = async () => {
  const traceId = ++listTraceSeq.value
  traceListFlow('getList:start', { traceId })
  loading.value = true
  try {
    syncCollectDateRangeToParams()
    traceListFlow('getList:request', { traceId })
    const data = await SliceApi.getSlicePage(queryParams)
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
  syncCollectDateRangeToParams()
  syncToUrl()
  scheduleGetList()
}

/** 重置 */
const resetQuery = () => {
  queryFormRef.value.resetFields()
  collectDateRange.value = []
  queryParams.sortField = ''
  queryParams.sortOrder = ''
  syncTableSortState()
  queryParams.pageNo = 1
  syncCollectDateRangeToParams()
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
const handleSelectionChange = (rows: SliceApi.SliceDataRespVO[]) => {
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
    message.warning('请先勾选切clip失败（clip_failed）的数据')
    return
  }
  if (rows.length > CLIP_RETRY_MAX_COUNT) {
    message.warning(`单次最多重试 ${CLIP_RETRY_MAX_COUNT} 条，当前已勾选 ${rows.length} 条`)
    return
  }
  retryClipLoading.value = true
  try {
    const result = await SliceApi.retrySliceClip({ sliceDataNos: rows.map((row) => row.sliceDataNo) })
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
const handleDetails = (row: SliceApi.SliceDataRespVO) => {
  detailRow.value = row
  detailVisible.value = true
}

/** 行点击 */
const handleRowClick = (row: SliceApi.SliceDataRespVO) => {
  handleDetails(row)
}

/** 单条加入抽屉：相同 pingCodeNo 只保留 createTime 最新的记录 */
const handleAddToDrawer = (row: SliceApi.SliceDataRespVO) => {
  const pingCodeNo = row.pingCodeNo
  if (pingCodeNo) {
    // 检查是否已存在相同 pingCodeNo 的记录
    const existingIndex = drawerItems.value.findIndex((r) => r.pingCodeNo === pingCodeNo)
    if (existingIndex !== -1) {
      const existing = drawerItems.value[existingIndex]
      // 比较 createTime，保留最新的
      if (row.createTime > existing.createTime) {
        // 新记录更新，替换旧记录
        drawerItems.value[existingIndex] = row
        message.success(`已更新为最新记录 (PingCode: ${pingCodeNo})`)
      } else {
        message.warning(`已存在更新的记录 (PingCode: ${pingCodeNo})`)
      }
      return
    }
  }
  drawerItems.value = [...drawerItems.value, row]
  message.success('已加入抽屉箱')
}

/** 批量加入抽屉：相同 pingCodeNo 只保留 createTime 最新的记录 */
const handleBatchAddToDrawer = () => {
  let addedCount = 0
  let updatedCount = 0

  for (const row of selectedRows.value) {
    const pingCodeNo = row.pingCodeNo
    if (pingCodeNo) {
      const existingIndex = drawerItems.value.findIndex((r) => r.pingCodeNo === pingCodeNo)
      if (existingIndex !== -1) {
        const existing = drawerItems.value[existingIndex]
        if (row.createTime > existing.createTime) {
          drawerItems.value[existingIndex] = row
          updatedCount++
        }
        continue
      }
    }
    drawerItems.value.push(row)
    addedCount++
  }

  if (addedCount === 0 && updatedCount === 0) {
    message.warning('所选数据已在抽屉箱中且无更新')
    return
  }
  const msgs: string[] = []
  if (addedCount > 0) msgs.push(`新增 ${addedCount} 条`)
  if (updatedCount > 0) msgs.push(`更新 ${updatedCount} 条`)
  message.success(`批量操作完成：${msgs.join('，')}`)
}

/** 抽屉容量上限 */
const DRAWER_MAX_COUNT = 2000
const addAllFetching = ref(false)

/** 一键加入当前筛选结果的全部数据到抽屉箱 */
const handleAddFilteredToDrawer = async () => {
  if (addAllFetching.value) return
  const filteredTotal = total.value
  if (!filteredTotal) {
    message.warning('当前筛选条件下没有数据')
    return
  }
  if (filteredTotal > DRAWER_MAX_COUNT) {
    message.warning(
      `筛选结果共 ${filteredTotal} 条，超过 ${DRAWER_MAX_COUNT} 条上限，不允许加入，请缩小筛选范围`
    )
    return
  }
  addAllFetching.value = true
  try {
    // 后端 SliceDataPageReqVO 已允许 pageSize=-1（PAGE_SIZE_NONE，不分页查全量），单次拉全
    const data = await SliceApi.getSlicePage({ ...queryParams, pageNo: 1, pageSize: -1 })
    const rows = data.list || []
    let addedCount = 0
    let updatedCount = 0
    const indexByPingCode = new Map<string, number>()
    drawerItems.value.forEach((row, index) => {
      if (row.pingCodeNo) indexByPingCode.set(row.pingCodeNo, index)
    })
    for (const row of rows) {
      if (row.pingCodeNo) {
        const existingIndex = indexByPingCode.get(row.pingCodeNo)
        if (existingIndex !== undefined) {
          const existing = drawerItems.value[existingIndex]
          if (row.createTime > existing.createTime) {
            drawerItems.value[existingIndex] = row
            updatedCount++
          }
          continue
        }
        indexByPingCode.set(row.pingCodeNo, drawerItems.value.length)
      }
      drawerItems.value.push(row)
      addedCount++
    }
    if (addedCount === 0 && updatedCount === 0) {
      message.warning('筛选结果均已存在于抽屉箱中且无更新')
      return
    }
    message.success(`一键加入完成：新增 ${addedCount} 条，更新 ${updatedCount} 条`)
  } finally {
    addAllFetching.value = false
  }
}

/** 从抽屉移除 */
const handleRemoveFromDrawer = (index: number) => {
  drawerItems.value.splice(index, 1)
}

/** 清空抽屉 */
const handleClearDrawer = () => {
  drawerItems.value = []
}

/** 打开创建数据集弹窗 */
const openCreateDatasetDialog = () => {
  if (drawerItems.value.length === 0) {
    message.warning('请先选择切片数据')
    return
  }
  createForm.datasetName = ''
  createDatasetVisible.value = true
}

/** 创建送标数据集 */
const handleCreateDataset = async () => {
  if (!createForm.datasetName) {
    message.warning('请输入数据集名称')
    return
  }
  createLoading.value = true
  try {
    const items = drawerItems.value.map((row) => {
      // 如果 filePath 以 .zip 结尾，使用 unzipPath 作为 bagAddress
      const bagAddress = row.filePath?.endsWith('.zip') ? row.unzipPath : row.filePath
      return {
        dataNo: row.sliceDataNo,
        vehicleId: row.vehicleId || '',
        bagName: row.fileName || '',
        bagAddress: bagAddress || '',
        collectTime: row.collectDate || '',
        pingCodeId: row.pingCodeNo || ''
      }
    })
    await DatasetApi.createDataset({
      datasetName: createForm.datasetName,
      sourceType: 'CLIP',
      items
    })
    message.success('送标数据集创建成功')
    createDatasetVisible.value = false
    drawerItems.value = []
    drawerVisible.value = false
  } finally {
    createLoading.value = false
  }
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
const resolveDownloadSource = (
  row: Pick<SliceApi.SliceDataRespVO, 'downloadUrl' | 'downloadUrlList'>
) => {
  return row.downloadUrlList ?? row.downloadUrl
}

const handleDownload = (row: Pick<SliceApi.SliceDataRespVO, 'downloadUrl' | 'downloadUrlList'>) => {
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
  row: Pick<SliceApi.SliceDataRespVO, 'downloadUrl' | 'downloadUrlList'>
) => {
  return download.normalizeUrlList(resolveDownloadSource(row)).length > 0
}

const getPrimaryDownloadUrl = (
  row: Pick<SliceApi.SliceDataRespVO, 'downloadUrl' | 'downloadUrlList'>
) => {
  return download.primaryUrl(resolveDownloadSource(row))
}

/** 打开可视化列表弹窗 */
const handleOpenVizDialog = (row: SliceApi.SliceDataRespVO) => {
  currentVizRow.value = row
  currentVizList.value = row.vizDataList || []
  vizDialogVisible.value = true
}

/** 打开可视化页面 */
const handleVizOpen = (url: string) => {
  window.open(
    buildVisualizationUrl({ url, row: currentVizRow.value! }),
    '_blank',
    'noopener,noreferrer'
  )
}

type VisualizationLaunchRow = Pick<
  SliceApi.SliceDataRespVO,
  'downloadUrl' | 'downloadUrlList' | 'pingCodeUrl' | 'fileName'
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
  setVisualizationQuery(nextUrl.searchParams, 'pingCodeUrl', row.pingCodeUrl)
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

/** 格式化可视化数据下拉标签 */
const formatVizLabel = (viz: VizDataItem) => {
  const start = formatDate(new Date(viz.convertStartTime), 'MM-DD HH:mm')
  const end = formatDate(new Date(viz.convertEndTime), 'HH:mm')
  const type = viz.type?.toUpperCase() || ''
  return `${type}  ${start} ~ ${end}`
}

/** 可视化数据是否可用 */
const isVizReady = (viz: VizDataItem) => {
  return (
    getDictLabel(DICT_TYPE.DATA_SLICE_VIZ_CONVERT_STATUS, viz.convertStatus) === '已完成' ||
    viz.convertStatus === 'completed'
  )
}

/** 获取可视化按钮禁用原因 */
const getVizDisabledReason = (row: SliceApi.SliceDataRespVO, viz?: VizDataItem) => {
  if (row.dataType === 'can' || row.dataType === 'log') {
    return `${row.dataType}不支持可视化`
  }
  if (viz) {
    const statusLabel =
      getDictLabel(DICT_TYPE.DATA_SLICE_VIZ_CONVERT_STATUS, viz.convertStatus) || viz.convertStatus
    return `可视化状态为 ${statusLabel}，无法可视化`
  }
  if (!row.vizDataList || row.vizDataList.length === 0) {
    return '暂无可视化'
  }
  const statusLabel = getDictLabel(DICT_TYPE.DATA_SLICE_DATA_STATUS, row.status)
  return `数据处理状态为 ${statusLabel}，无法可视化`
}

type TagType = 'warning' | 'primary' | 'success' | 'info' | 'danger' | undefined

/** 从字典获取标签类型 */
const getDictTagType = (dictType: string, value: string): TagType => {
  const options = getDictOptions(dictType)
  const option = options.find((opt: DictDataType) => String(opt.value) === String(value))
  return (option?.colorType as TagType) || 'info'
}

onMounted(() => {
  // useUrlQuery 已从 URL 恢复 queryParams，同步日期范围
  if (queryParams.collectDateStart && queryParams.collectDateEnd) {
    collectDateRange.value = [queryParams.collectDateStart, queryParams.collectDateEnd]
  }
  traceListFlow('onMounted')
  syncTableSortState()
  scheduleGetList()
})
</script>
<style scoped>
/* Topic label + 提示图标：完整说明放 tooltip，不挤 placeholder */
.topic-label {
  display: inline-flex;
  align-items: center;
  gap: var(--app-space-4);
}

.topic-label-tip {
  cursor: help;
  font-size: var(--app-font-size);
  color: var(--app-color-info);
}

/* 表格上方操作区：右对齐、8px 间距，与筛选区「查询/重置」保持同一套按钮尺寸 */
.slice-table-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: var(--app-space-8);
  width: 100%;

  .el-button + .el-button {
    margin-left: 0;
  }
}

.drawer-badge {
  margin-left: var(--app-space-4);
  vertical-align: middle;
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

.error-message-text {
  color: var(--app-color-error);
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

.action-dropdown {
  display: inline-flex;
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
