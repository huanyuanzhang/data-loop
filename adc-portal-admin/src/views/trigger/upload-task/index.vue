<template>
  <div class="upload-task-page">
    <!-- 搜索区域 -->
    <DataTablePage title="上传任务">
      <template #filter>
        <el-form
          class="trigger-query-form"
          :model="queryParams"
          ref="queryFormRef"
          :inline="true"
        >
          <el-form-item label="Task ID" prop="taskId">
            <el-input
              v-model="queryParams.taskId"
              placeholder="请输入 Task ID"
              clearable
              @keyup.enter="handleQuery"
              class="!w-240px"
            />
          </el-form-item>
          <el-form-item label="Event ID" prop="eventId">
            <el-input
              v-model="queryParams.eventId"
              placeholder="请输入 Event ID"
              clearable
              @keyup.enter="handleQuery"
              class="!w-240px"
            />
          </el-form-item>
          <el-form-item label="VIN码" prop="vehicleId">
            <el-input
              v-model="queryParams.vehicleId"
              placeholder="请输入VIN码"
              clearable
              @keyup.enter="handleQuery"
              class="!w-200px"
            />
          </el-form-item>
          <el-form-item label="任务状态" prop="taskStatus">
            <el-select
              v-model="queryParams.taskStatus"
              placeholder="全部状态"
              clearable
              multiple
              collapse-tags
              :max-collapse-tags="1"
              class="!w-220px"
            >
              <el-option
                v-for="opt in getStrDictOptions(DICT_TYPE.TRIGGER_UPLOAD_TASK_STATUS)"
                :key="opt.value"
                :label="opt.label"
                :value="opt.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item
            label="创建时间"
            prop="createTime"
            class="trigger-query-form__item--wide"
          >
            <el-radio-group v-model="timePreset" @change="handleTimePresetChange">
              <el-radio-button label="7d">近7天</el-radio-button>
              <el-radio-button label="30d">近30天</el-radio-button>
              <el-radio-button label="custom">自定义</el-radio-button>
            </el-radio-group>
            <el-date-picker
              v-if="timePreset === 'custom'"
              v-model="createTimeRange"
              type="datetimerange"
              :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]"
              value-format="YYYY-MM-DD HH:mm:ss"
              start-placeholder="开始时间"
              end-placeholder="结束时间"
              @change="handleTimeChange"
            />
          </el-form-item>
          <el-form-item class="trigger-query-form__actions portal-filter-actions">
            <el-button type="primary" @click="handleQuery">查询</el-button>
            <el-button @click="resetQuery">重置</el-button>
          </el-form-item>
        </el-form>
      </template>
      <template #toolbar>
        <el-button
          type="primary"
          plain
          size="small"
          :disabled="selectedTaskIds.length === 0"
          :loading="refreshLoading"
          @click="handleRefreshToken"
        >
          重发 Token
        </el-button>
      </template>
      <template #default="{ tableHeight }"><el-table
        :height="tableHeight"
        ref="tableRef"
        v-loading="loading"
        :data="list"
        border
        highlight-current-row
        @row-click="handleRowClick"
        @selection-change="handleSelectionChange"
      >
        <el-table-column type="selection" width="45" align="center" />
        <el-table-column
          label="Task ID"
          align="center"
          prop="taskId"
          min-width="180"
          show-overflow-tooltip
        >
          <template #default="scope">
            <a v-if="scope.row.taskId" class="task-id-link" @click="handleDetailOpen(scope.row)">
              {{ scope.row.taskId }}
            </a>
            <span v-else class="mono">-</span>
          </template>
        </el-table-column>
        <el-table-column
          label="Event ID"
          align="center"
          prop="eventId"
          min-width="220"
          show-overflow-tooltip
        >
          <template #default="scope">
            <span class="mono">{{ scope.row.eventId || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column
          label="车辆"
          align="center"
          prop="vehicleId"
          min-width="120"
          show-overflow-tooltip
        >
          <template #default="scope">
            {{ scope.row.vehicleId || '-' }}
          </template>
        </el-table-column>
        <el-table-column label="优先级" align="center" prop="uploadPriority" min-width="100">
          <template #default="scope">
            <el-tag class="portal-status-chip" :type="getPriorityTagType(scope.row.uploadPriority)" size="small">
              {{
                getDictLabel(DICT_TYPE.TRIGGER_PRIORITY, scope.row.uploadPriority) ||
                  scope.row.uploadPriority ||
                  '-'
              }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="文件总数" align="center" prop="totalFiles" width="90" />
        <el-table-column label="已完成" align="center" prop="completedFiles" width="80" />
        <el-table-column label="失败" align="center" prop="failedFiles" width="80">
          <template #default="scope">
            <span :class="{ 'failed-text': scope.row.failedFiles > 0 }">
              {{ scope.row.failedFiles }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="进度" align="center" width="220">
          <template #default="scope">
            <div class="progress-cell">
              <el-progress
                class="progress-bar"
                :percentage="calcProgress(scope.row)"
                :status="getProgressStatus(scope.row.taskStatus)"
                :stroke-width="8"
                :show-text="false"
              />
              <span class="progress-tail">
                <el-button
                  v-if="scope.row.taskStatus === 'completed'"
                  class="view-data-button"
                  link
                  type="primary"
                  @click.stop="handleViewTriggerData(scope.row)"
                >
                  查看
                </el-button>
                <span v-else class="progress-percent">{{ calcProgress(scope.row) }}%</span>
              </span>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="状态" align="center" prop="taskStatus" min-width="110">
          <template #default="scope">
            <el-tag class="portal-status-chip" :type="getStatusTagType(scope.row.taskStatus)" size="small">
              {{
                getDictLabel(DICT_TYPE.TRIGGER_UPLOAD_TASK_STATUS, scope.row.taskStatus) ||
                  scope.row.taskStatus ||
                  '-'
              }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          label="创建时间"
          align="center"
          prop="createTime"
          min-width="160"
          show-overflow-tooltip
        >
          <template #default="scope">
            {{ formatDate(scope.row.createTime) || '-' }}
          </template>
        </el-table-column>
        <el-table-column label="STS到期时间" align="center" min-width="170" show-overflow-tooltip>
          <template #default="scope">
            {{ formatStsExpiration(scope.row.stsMetaJson) }}
          </template>
        </el-table-column>
        <el-table-column label="操作" align="center" width="80" fixed="right">
          <template #default="scope">
            <el-button size="small" type="primary" link @click.stop="handleDetailOpen(scope.row)">
              详情
            </el-button>
          </template>
        </el-table-column>
      </el-table></template>
      <template #pagination><Pagination
        :total="total"
        v-model:page="queryParams.pageNo"
        v-model:limit="queryParams.pageSize"
        @pagination="getList"
      /></template>
    </DataTablePage>

    <!-- 详情抽屉 -->
    <el-drawer
      v-model="drawerVisible"
      :title="'任务详情 - ' + (drawerRow?.taskId || '')"
      direction="rtl"
      size="80%"
      destroy-on-close
    >
      <TaskDetailPanel :row="drawerRow" />
    </el-drawer>
  </div>
</template>

<script lang="ts" setup>
import { useUrlTableState } from '@/hooks/web/useUrlTableState'

import DataTablePage from '@/components/DataTablePage/index.vue'
import * as UploadTaskApi from '@/api/trigger/uploadTask'
import type { UploadTaskRespVO, UploadTaskPageParam } from '@/api/trigger/uploadTask'
import * as TenantApi from '@/api/system/tenant'
import { getVisitTenantId } from '@/utils/auth'
import { formatDate } from '@/utils/formatTime'
import { DICT_TYPE, getDictLabel, getStrDictOptions, getDictOptions } from '@/utils/dict'
import type { DictDataType } from '@/utils/dict'
import { useRoute, useRouter } from 'vue-router'
import { useMessage } from '@/hooks/web/useMessage'
import TaskDetailPanel from './components/TaskDetailPanel.vue'

defineOptions({ name: 'TriggerUploadTask' })

const message = useMessage()
const route = useRoute()
const router = useRouter()

const loading = ref(true)
const total = ref(0)
const list = ref<UploadTaskRespVO[]>([])
const selectedRow = ref<UploadTaskRespVO | null>(null)
const tableRef = ref()
const selectedRows = ref<UploadTaskRespVO[]>([])
const refreshLoading = ref(false)
// 抽屉
const drawerVisible = ref(false)
const drawerRow = ref<UploadTaskRespVO | null>(null)
const routeQueryReady = ref(false)

const selectedTaskIds = computed(() => selectedRows.value.map((r) => r.taskId).filter(Boolean))

const queryParams = reactive<UploadTaskPageParam>({
  pageNo: 1,
  pageSize: 10,
  taskId: '',
  eventId: '',
  vehicleId: '',
  projectLevel: '',
  taskStatus: [],
  createTimeStart: '',
  createTimeEnd: ''
})
const queryFormRef = ref()
type TimePreset = '7d' | '30d' | 'custom'
const getTimeRangeByDays = (days: number): [string, string] => {
  const end = new Date()
  const start = new Date(end.getTime() - days * 24 * 60 * 60 * 1000)
  return [formatDate(start), formatDate(end)]
}
// 从其他页面带查询条件跳转时不固定默认时间范围，避免查询不到目标任务
const hasEventIdFromRoute = typeof route.query.eventId === 'string' && !!route.query.eventId
const hasTaskIdFromRoute = typeof route.query.taskId === 'string' && !!route.query.taskId
const hasQueryFromRoute = hasEventIdFromRoute || hasTaskIdFromRoute
const timePreset = ref<TimePreset>(hasQueryFromRoute ? 'custom' : '7d')
const createTimeRange = ref<[string, string] | null>(
  hasQueryFromRoute ? null : getTimeRangeByDays(7)
)

type TagType = 'warning' | 'primary' | 'success' | 'info' | 'danger' | undefined

const getStatusTagType = (status: string): TagType => {
  const options = getDictOptions(DICT_TYPE.TRIGGER_UPLOAD_TASK_STATUS)
  const option = options.find((opt: DictDataType) => String(opt.value) === String(status))
  return (option?.colorType as TagType) || 'info'
}

const getPriorityTagType = (priority: string): TagType => {
  const options = getDictOptions(DICT_TYPE.TRIGGER_PRIORITY)
  const option = options.find((opt: DictDataType) => String(opt.value) === String(priority))
  return (option?.colorType as TagType) || 'info'
}

const getProgressStatus = (status: string): '' | 'success' | 'warning' | 'exception' => {
  if (status === 'completed') return 'success'
  if (status === 'failed') return 'exception'
  if (status === 'uploading') return 'warning'
  return ''
}

/** 计算进度百分比 */
const calcProgress = (row: UploadTaskRespVO): number => {
  if (!row.totalFiles || row.totalFiles === 0) return 0
  return Math.round((row.completedFiles / row.totalFiles) * 100)
}

/** 跳转到 Trigger 数据页查看当前任务的入湖数据 */
const handleViewTriggerData = (row: UploadTaskRespVO) => {
  router.push({
    path: '/data/trigger',
    query: {
      taskId: row.taskId,
      eventId: row.eventId
    }
  })
}

/** 格式化 STS 到期时间(取自 stsMetaJson.expiration 毫秒时间戳,转换失败显示空) */
const formatStsExpiration = (stsMetaJson?: Record<string, string>): string => {
  if (!stsMetaJson || !stsMetaJson.expiration) return ''
  const ts = Number(stsMetaJson.expiration)
  if (isNaN(ts)) return ''
  return formatDate(new Date(ts)) || ''
}

/** 处理时间范围变更 */
const handleTimeChange = (val: [string, string] | null) => {
  if (val && val.length === 2) {
    queryParams.createTimeStart = val[0]
    queryParams.createTimeEnd = val[1]
  } else {
    queryParams.createTimeStart = ''
    queryParams.createTimeEnd = ''
  }
  handleQuery()
}

/** 切换快捷时间范围，并立即刷新查询参数与列表 */
const handleTimePresetChange = (preset: string | number | boolean | undefined) => {
  timePreset.value = preset as TimePreset
  if (timePreset.value === 'custom') {
    createTimeRange.value = null
    queryParams.createTimeStart = ''
    queryParams.createTimeEnd = ''
  } else {
    const days = timePreset.value === '30d' ? 30 : 7
    createTimeRange.value = getTimeRangeByDays(days)
    queryParams.createTimeStart = createTimeRange.value[0]
    queryParams.createTimeEnd = createTimeRange.value[1]
  }
  handleQuery()
}

/** 同步当前租户名作为 projectLevel(取自头部租户下拉框选中项的 name) */
const syncProjectLevelFromTenant = async () => {
  const tenantId = getVisitTenantId()
  if (!tenantId) return
  try {
    const tenants = await TenantApi.getTenantList()
    const current = tenants.find((t) => t.id === tenantId)
    if (current?.name) {
      queryParams.projectLevel = current.name
    }
  } catch {
    // 租户列表获取失败时不阻塞查询
  }
}

/** 查询列表 */
const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, { onRestore: () => { void getList() } })

const getList = async () => {
  syncTableToUrl()
  loading.value = true
  try {
    const data = await UploadTaskApi.getUploadTaskPage(queryParams)
    list.value = data.list
    total.value = data.total
    if (list.value.length === 0) {
      selectedRow.value = null
    }
  } finally {
    loading.value = false
  }
}

/** 搜索 */
const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}

/** 重置 */
const resetQuery = () => {
  queryFormRef.value?.resetFields()
  resetTableState()
  timePreset.value = '7d'
  createTimeRange.value = getTimeRangeByDays(7)
  queryParams.createTimeStart = createTimeRange.value[0]
  queryParams.createTimeEnd = createTimeRange.value[1]
  handleQuery()
}

/**
 * 同步路由中的任务查询条件。
 * 上传任务页面会被 KeepAlive 复用，不能只在 onMounted 时读取一次路由参数。
 */
const syncQueryFromRoute = () => {
  const eventId = typeof route.query.eventId === 'string' ? route.query.eventId : ''
  const taskId = typeof route.query.taskId === 'string' ? route.query.taskId : ''

  queryParams.eventId = eventId
  queryParams.taskId = taskId
  queryParams.pageNo = 1

  if (eventId || taskId) {
    timePreset.value = 'custom'
    createTimeRange.value = null
    queryParams.createTimeStart = ''
    queryParams.createTimeEnd = ''
  } else {
    timePreset.value = '7d'
    createTimeRange.value = getTimeRangeByDays(7)
    queryParams.createTimeStart = createTimeRange.value[0]
    queryParams.createTimeEnd = createTimeRange.value[1]
  }

  selectedRow.value = null
  drawerRow.value = null
  drawerVisible.value = false
}

/** 行点击:展示详情 */
const handleRowClick = (row: UploadTaskRespVO) => {
  selectedRow.value = row
}

/** 打开详情抽屉 */
const handleDetailOpen = (row: UploadTaskRespVO) => {
  selectedRow.value = row
  drawerRow.value = row
  drawerVisible.value = true
}

/** 多选变更 */
const handleSelectionChange = (rows: UploadTaskRespVO[]) => {
  selectedRows.value = rows
}

/** 重发 Token */
const handleRefreshToken = async () => {
  const ids = selectedTaskIds.value
  if (ids.length === 0) {
    message.warning('请先勾选任务')
    return
  }
  try {
    await message.confirm(`是否对选中的 ${ids.length} 个任务重发 Token?`)
    refreshLoading.value = true
    await UploadTaskApi.refreshTaskToken(ids.join(','))
    message.success('重发 Token 请求已提交')
    tableRef.value?.clearSelection()
  } catch {
    // 用户取消或接口异常
  } finally {
    refreshLoading.value = false
  }
}

watch(
  () => [route.query.eventId, route.query.taskId],
  () => {
    if (!routeQueryReady.value) return
    syncQueryFromRoute()
    getList()
  }
)

onMounted(async () => {
  syncQueryFromRoute()
  // projectLevel 取自头部租户下拉框选中项的 name
  await syncProjectLevelFromTenant()
  routeQueryReady.value = true
  await getList()
})
</script>

<style scoped lang="scss">
@use '../styles/query-form' as triggerQueryForm;

@include triggerQueryForm.layout;

.upload-task-page {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-12);
}

.mono {
  font-family: var(--app-font-mono);
  font-size: var(--app-font-size-sm);
}

.failed-text {
  color: var(--app-color-error, var(--app-color-error));
  font-weight: 600;
}

.progress-cell {
  display: flex;
  align-items: center;
  width: 100%;
}

.progress-bar {
  flex: none;
  width: 130px;
}

.progress-tail {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  width: 42px;
  margin-left: auto;
}

.progress-percent {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-secondary);
  text-align: right;
  white-space: nowrap;
}

.view-data-button {
  flex: none;
  padding: 0;
}

.task-id-link {
  color: var(--app-color-primary);
  cursor: pointer;
  font-family: var(--app-font-mono);
  font-size: var(--app-font-size-sm);
  text-decoration: none;
}

.task-id-link:hover {
  text-decoration: underline;
  color: var(--app-color-primary);
}

:deep(.el-drawer__header) {
  margin-bottom: 0;
}

:deep(.el-drawer__title) {
  font-weight: 700;
  font-size: var(--app-font-size-lg);
  color: var(--app-color-text);
}
</style>
