<template>
  <div class="vehicle-info-page">
    <div class="metric-grid">
      <button
        class="metric-card"
        :class="{ active: !queryParams.onlineStatus?.length }"
        @click="quickFilter()"
      >
        <span>总车辆</span><strong>{{ metrics.total ?? '-' }}</strong>
        <small>当前纳入 Trigger 管理的车辆 · 点击查询</small>
      </button>
      <button
        class="metric-card is-online"
        :class="{ active: isStatusActive('online') }"
        @click="quickFilter('online')"
      >
        <span>在线车辆</span><strong>{{ metrics.online ?? '-' }}</strong>
        <small>在线率 {{ formatRate(metrics.online, metrics.total) }} · 点击查询</small>
      </button>
      <button
        class="metric-card is-offline"
        :class="{ active: isStatusActive('offline') }"
        @click="quickFilter('offline')"
      >
        <span>离线车辆</span><strong>{{ metrics.offline ?? '-' }}</strong>
        <small>离线率 {{ formatRate(metrics.offline, metrics.total) }} · 点击查询</small>
      </button>
      <button
        class="metric-card is-abnormal"
        :class="{ active: queryParams.lastDeliveryResult === 'failed' }"
        @click="quickFilterAbnormal"
      >
        <span>异常车辆</span><strong>{{ metrics.abnormal ?? '-' }}</strong>
        <small>存在失败、暂停或超时下发 · 点击查询</small>
      </button>
    </div>

    <DataTablePage title="车辆列表" :description="`共 ${total} 辆`">
      <template #filter>
        <el-form ref="queryFormRef" :model="queryParams" inline class="trigger-query-form">
          <el-form-item label="VIN 码" prop="vin">
            <el-input
              v-model="queryParams.vin"
              clearable
              placeholder="请输入 VIN 码"
              class="!w-220px"
              @keyup.enter="handleQuery"
            />
          </el-form-item>
          <el-form-item label="车辆 ID" prop="vehicleId">
            <el-input
              v-model="queryParams.vehicleId"
              clearable
              placeholder="请输入车辆 ID"
              class="!w-200px"
              @keyup.enter="handleQuery"
            />
          </el-form-item>
          <el-form-item label="车型" prop="vehicleType">
            <el-select
              v-model="queryParams.vehicleType"
              clearable
              filterable
              placeholder="请选择车型"
              class="!w-200px"
            >
              <el-option v-for="item in vehicleTypes" :key="item" :label="item" :value="item" />
            </el-select>
          </el-form-item>
          <el-form-item label="Trigger 配置" prop="activeConfigId">
            <el-input
              v-model="queryParams.activeConfigId"
              clearable
              placeholder="请输入 Trigger 配置 ID"
              class="!w-220px"
              @keyup.enter="handleQuery"
            />
          </el-form-item>
          <el-form-item label="发布 ID" prop="lastReleaseBatch">
            <el-input
              v-model="queryParams.lastReleaseBatch"
              clearable
              placeholder="请输入当前发布 ID"
              class="!w-220px"
              @keyup.enter="handleQuery"
            />
          </el-form-item>
          <el-form-item label="最近下发" prop="lastDeliveryStatus">
            <el-select
              v-model="queryParams.lastDeliveryStatus"
              clearable
              multiple
              collapse-tags
              :max-collapse-tags="1"
              placeholder="请选择最近下发状态"
              class="!w-220px"
            >
              <el-option
                v-for="item in deliveryOptions"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="下发结果" prop="lastDeliveryResult">
            <el-select
              v-model="queryParams.lastDeliveryResult"
              clearable
              placeholder="请选择下发结果"
              class="!w-200px"
            >
              <el-option label="全部成功" value="success" />
              <el-option label="存在失败/暂停/超时" value="failed" />
            </el-select>
          </el-form-item>
          <el-form-item label="在线状态" prop="onlineStatus">
            <el-select
              v-model="queryParams.onlineStatus"
              clearable
              multiple
              collapse-tags
              :max-collapse-tags="1"
              placeholder="请选择在线状态"
              class="!w-210px"
            >
              <el-option
                v-for="item in onlineOptions"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item class="trigger-query-form__actions portal-filter-actions">
            <el-button type="primary" @click="handleQuery"
            ><Icon icon="ep:search" class="mr-5px" />查询</el-button
            >
            <el-button @click="resetQuery"><Icon icon="ep:refresh" class="mr-5px" />重置</el-button>
          </el-form-item>
        </el-form>
      </template>
      <template #default="{ tableHeight }"><el-table :height="tableHeight" v-loading="loading" :data="list" border>
        <el-table-column label="VIN 码" prop="vin" min-width="190" show-overflow-tooltip
        ><template #default="{ row }"
        >{{ row.vin || '-' }}</template
        ></el-table-column
        >
        <el-table-column label="车辆ID" prop="vehicleId" min-width="140" show-overflow-tooltip
        ><template #default="{ row }">{{ row.vehicleId || '-' }}</template></el-table-column
        >
        <el-table-column label="车端版本" prop="softwareVersions" min-width="210" show-overflow-tooltip
        ><template #default="{ row }">{{ formatSoftwareVersions(row.softwareVersions) }}</template></el-table-column
        >
        <el-table-column label="在线状态" prop="onlineStatus" width="105" align="center"
        ><template #default="{ row }"
        ><DictTag
          v-if="row.onlineStatus"
          :type="DICT_TYPE.TRIGGER_VEHICLE_ONLINE_STATUS"
          :value="row.onlineStatus"
        /><span v-else>-</span></template
        ></el-table-column
        >
        <el-table-column
          label="Trigger配置"
          prop="activeConfigId"
          min-width="150"
          show-overflow-tooltip
        ><template #default="{ row }"
        ><el-tag class="portal-status-chip" v-if="row.activeConfigId" effect="light">{{ row.activeConfigId }}</el-tag
        ><span v-else>-</span></template
        ></el-table-column
        >
        <el-table-column label="Trigger配置版本" prop="activeConfigVersion" width="115" align="center"
        ><template #default="{ row }"
        ><span v-if="row.activeConfigVersion != null" class="version-badge"
        >V{{ row.activeConfigVersion }}</span
        ><span v-else>-</span></template
        ></el-table-column
        >
        <el-table-column label="Trigger配置发布ID" min-width="210" show-overflow-tooltip
        ><template #default="{ row }">{{
          row.lastReleaseBatch || '-'
        }}</template></el-table-column
        >
        <el-table-column label="最近心跳时间" prop="lastHeartbeatTime" min-width="140"
        ><template #default="{ row }"
        ><span class="heartbeat-time">{{
          formatVehicleHeartbeat(row.lastHeartbeatTime)
        }}</span></template></el-table-column
        >
        <el-table-column label="最近一次下发状态" min-width="145" align="center"
        ><template #default="{ row }"
        ><DictTag
          v-if="row.lastDeliveryStatus"
          :type="DICT_TYPE.TRIGGER_DELIVERY_STATUS"
          :value="row.lastDeliveryStatus"
        /><span v-else>-</span></template
        ></el-table-column
        >
        <el-table-column label="变更次数" prop="deliveryTotalCount" width="90" align="center"><template #default="{ row }">{{ row.deliveryTotalCount ?? 0 }}</template></el-table-column>
        <el-table-column label="成功" prop="deliverySuccessCount" width="70" align="center"
        ><template #default="{ row }"
        ><span class="success-text">{{ row.deliverySuccessCount ?? 0 }}</span></template
        ></el-table-column
        >
        <el-table-column label="失败/暂停" prop="deliveryFailedCount" width="100" align="center"
        ><template #default="{ row }"
        ><span :class="{ 'danger-text': (row.deliveryFailedCount || 0) > 0 }">{{
          row.deliveryFailedCount ?? 0
        }}</span></template
        ></el-table-column
        >
        <el-table-column label="成功率" width="130"
        ><template #default="{ row }"
        ><div v-if="row.deliveryTotalCount" class="rate-cell"
        ><el-progress
          :percentage="getSuccessRate(row)"
          :stroke-width="6"
          :show-text="false"
        /><span>{{ getSuccessRate(row) }}%</span></div
        ><span v-else>-</span></template
        ></el-table-column
        >
        <el-table-column label="操作" fixed="right" width="140" align="center"
        ><template #default="{ row }"
        ><el-button link type="primary" @click="openDetail(row)">详情</el-button
        ><el-button link type="primary" @click="openOnlineHistory(row)"
        >在线历史</el-button
        ></template
        ></el-table-column
        >
        <template #empty><el-empty description="暂无符合条件的车辆" :image-size="80" /></template>
      </el-table></template>
      <template #pagination><Pagination
        :total="total"
        v-model:page="queryParams.pageNo"
        v-model:limit="queryParams.pageSize"
        @pagination="getList"
      /></template>
    </DataTablePage>

    <el-drawer
      v-model="detailVisible"
      :title="detailRow ? `车辆详情 - ${detailRow.vin}` : '车辆详情'"
      size="720px"
    >
      <template v-if="detailRow">
        <section class="detail-section"
        ><h4>车辆概况</h4
        ><el-descriptions :column="2" border
        ><el-descriptions-item label="VIN 码">{{ detailRow.vin || '-' }}</el-descriptions-item
        ><el-descriptions-item label="车辆 ID">{{
          detailRow.vehicleId || '-'
        }}</el-descriptions-item
        ><el-descriptions-item label="车型">{{
          detailRow.vehicleType || '-'
        }}</el-descriptions-item
        ><el-descriptions-item label="在线状态"
        ><DictTag
          v-if="detailRow.onlineStatus"
          :type="DICT_TYPE.TRIGGER_VEHICLE_ONLINE_STATUS"
          :value="detailRow.onlineStatus"
        /><span v-else>-</span></el-descriptions-item
        ><el-descriptions-item label="最近心跳">{{
          formatVehicleHeartbeat(detailRow.lastHeartbeatTime)
        }}</el-descriptions-item
        ><el-descriptions-item label="车端版本">{{
          formatSoftwareVersions(detailRow.softwareVersions)
        }}</el-descriptions-item></el-descriptions
        ></section
        >
        <section class="detail-section"
        ><h4>当前 Trigger 配置</h4
        ><el-descriptions :column="2" border
        ><el-descriptions-item label="配置">{{
          detailRow.activeConfigId || '-'
        }}</el-descriptions-item
        ><el-descriptions-item label="版本"
        ><span v-if="detailRow.activeConfigVersion != null" class="version-badge"
        >V{{ detailRow.activeConfigVersion }}</span
        ><span v-else>-</span></el-descriptions-item
        ><el-descriptions-item label="当前发布 ID" :span="2">{{
          detailRow.lastReleaseBatch || '-'
        }}</el-descriptions-item
        ><el-descriptions-item label="最近下发状态" :span="2"
        ><DictTag
          v-if="detailRow.lastDeliveryStatus"
          :type="DICT_TYPE.TRIGGER_DELIVERY_STATUS"
          :value="detailRow.lastDeliveryStatus"
        /><span v-else>-</span></el-descriptions-item
        ></el-descriptions
        ></section
        >
        <section class="detail-section"
        ><h4>配置下发统计</h4
        ><div class="detail-stats"
        ><div
        ><span>任务总数</span><strong>{{ detailRow.deliveryTotalCount ?? 0 }}</strong></div
        ><div
        ><span>成功</span
        ><strong class="success-text">{{ detailRow.deliverySuccessCount ?? 0 }}</strong></div
        ><div
        ><span>失败/暂停</span
        ><strong :class="{ 'danger-text': (detailRow.deliveryFailedCount || 0) > 0 }">{{
          detailRow.deliveryFailedCount ?? 0
        }}</strong></div
        ><div
        ><span>成功率</span
        ><strong>{{
          detailRow.deliveryTotalCount ? getSuccessRate(detailRow) + '%' : '-'
        }}</strong></div
        ></div
        ><el-alert
          v-if="(detailRow.deliveryFailedCount || 0) > 0"
          type="error"
          :closable="false"
          show-icon
          title="该车辆存在失败或暂停的配置下发记录，请前往配置发布查看逐车下发与 ACK 详情。"
        /></section>
        <section class="detail-section"><h4>配置变更</h4><el-descriptions :column="2" border><el-descriptions-item label="上一次配置">{{ detailRow.previousConfigId || '-' }}</el-descriptions-item><el-descriptions-item label="上一次版本">{{ detailRow.previousConfigVersion == null ? '-' : `V${detailRow.previousConfigVersion}` }}</el-descriptions-item><el-descriptions-item label="最近下发时间">{{ formatOptionalDate(detailRow.lastDeliveryTime) }}</el-descriptions-item><el-descriptions-item label="最近下发 ID">{{ detailRow.lastDeliveryId || '-' }}</el-descriptions-item></el-descriptions></section>
      </template>
    </el-drawer>
    <AppDialog
      v-model="historyVisible"
      :title="`在线历史 - ${historyVehicle?.vin || '-'}`"
      width="980px"
      @closed="resetHistoryPagination"
    >
      <el-table v-loading="historyLoading" :data="pagedOnlineHistory" border>
        <el-table-column label="VIN 码" prop="vin" min-width="190" show-overflow-tooltip
        ><template #default="{ row }">{{ row.vin || '-' }}</template></el-table-column
        >
        <el-table-column
          label="车辆 ID"
          prop="vehicleId"
          min-width="140"
          show-overflow-tooltip
        ><template #default="{ row }">{{ row.vehicleId || '-' }}</template></el-table-column
        >
        <el-table-column label="日期" prop="date" width="120"><template #default="{ row }">{{ row.date || '-' }}</template></el-table-column
        >
        <el-table-column label="上线时间" prop="onlineTime" width="150"><template #default="{ row }">{{ formatHistoryTime(row.onlineTime) }}</template></el-table-column
        >
        <el-table-column label="下线时间" prop="offlineTime" width="150"><template #default="{ row }">{{ formatHistoryTime(row.offlineTime) }}</template></el-table-column
        >
        <el-table-column label="在线时长" prop="onlineDuration" min-width="120"><template #default="{ row }">{{ formatOnlineDuration(row.onlineDuration) }}</template></el-table-column
        >
        <template #empty><el-empty description="暂无在线状态变更记录" :image-size="70" /></template>
      </el-table>
      <div v-if="onlineHistory.length">
        <Pagination
          v-model:page="historyPage"
          v-model:limit="historyPageSize"
          :total="onlineHistory.length"
          :page-sizes="[10, 20, 50]"
        />
      </div>
    </AppDialog>
  </div>
</template>

<script lang="ts" setup>
import { useUrlTableState } from '@/hooks/web/useUrlTableState'

import DataTablePage from '@/components/DataTablePage/index.vue'
import AppDialog from '@/components/AppDialog/index.vue'
import * as Api from '@/api/trigger/config'
import type {
  TriggerVehicleOnlineSessionVO,
  TriggerVehicleVO
} from '@/api/trigger/config'
import { DICT_TYPE, getStrDictOptions } from '@/utils/dict'
import { formatDate } from '@/utils/formatTime'

defineOptions({ name: 'TriggerVehicleInfo' })

type VehicleRow = TriggerVehicleVO
type OnlineHistoryRow = TriggerVehicleOnlineSessionVO
const loading = ref(false)
const list = ref<VehicleRow[]>([])
const total = ref(0)
const queryFormRef = ref()
const vehicleTypes = ref<string[]>([])
const metrics = reactive<{ total?: number; online?: number; offline?: number; abnormal?: number }>({})
const detailVisible = ref(false)
const detailRow = ref<VehicleRow>()
const historyVisible = ref(false)
const historyLoading = ref(false)
const historyVehicle = ref<VehicleRow>()
const onlineHistory = ref<OnlineHistoryRow[]>([])
const historyPage = ref(1)
const historyPageSize = ref(10)
const pagedOnlineHistory = computed(() => {
  const start = (historyPage.value - 1) * historyPageSize.value
  return onlineHistory.value.slice(start, start + historyPageSize.value)
})
const queryParams = reactive<Api.TriggerVehiclePageParam>({
  pageNo: 1,
  pageSize: 10,
  vin: '',
  vehicleId: '',
  vehicleType: '',
  onlineStatus: [],
  activeConfigId: '',
  lastReleaseBatch: '',
  lastDeliveryStatus: [],
  lastDeliveryResult: ''
})
const onlineOptions = computed(() => getStrDictOptions(DICT_TYPE.TRIGGER_VEHICLE_ONLINE_STATUS))
const deliveryOptions = computed(() => getStrDictOptions(DICT_TYPE.TRIGGER_DELIVERY_STATUS))
const onlineValue = computed(
  () =>
    onlineOptions.value.find((item) => /在线/.test(item.label) && !/离线/.test(item.label))
      ?.value || 'online'
)
const offlineValue = computed(
  () => onlineOptions.value.find((item) => /离线/.test(item.label))?.value || 'offline'
)
const formatOptionalDate = (value?: string) => (value ? formatDate(value) || '-' : '-')
const formatVehicleHeartbeat = (value?: number | string) => {
  if (!value) return '-'
  const date = typeof value === 'number' ? new Date(value) : value
  return formatDate(date) || '-'
}
const formatTimestamp = (value?: number) => (value ? formatDate(new Date(value)) || '-' : '-')
const formatHistoryTime = (value?: number) =>
  value ? formatDate(new Date(value), 'HH:mm:ss') || '-' : '-'
const formatOnlineDuration = (value?: number) => {
  if (value == null) return '-'
  const totalSeconds = Math.max(0, Math.floor(value / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours) return `${hours}h${minutes}m`
  if (minutes) return `${minutes}m${seconds}s`
  return `${seconds}s`
}
const formatSoftwareVersions = (versions?: Record<string, unknown>) => {
  if (!versions || !Object.keys(versions).length) return '-'
  return Object.entries(versions)
    .map(([name, version]) => `${name}:${version == null ? '-' : String(version)}`)
    .join(';')
}
const formatRate = (part?: number, all?: number) =>
  part == null || !all ? '0%' : `${Math.round((part / all) * 100)}%`
const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, { onRestore: () => { void getList() } })

const getList = async () => {
  syncTableToUrl()
  loading.value = true
  try {
    const data = await Api.getVehiclePage(queryParams)
    total.value = data.total || 0
    list.value = data.list || []
  } finally {
    loading.value = false
  }
}
const loadMetrics = async () => {
  try {
    const data = await Api.getVehicleStats()
    metrics.total = data.totalCount
    metrics.online = data.onlineCount
    metrics.offline = data.offlineCount
    metrics.abnormal = data.abnormalCount
  } catch {
    Object.assign(metrics, { total: undefined, online: undefined, offline: undefined, abnormal: undefined })
  }
}
const getSuccessRate = (row: VehicleRow) =>
  row.deliveryTotalCount
    ? Math.round(((row.deliverySuccessCount || 0) / row.deliveryTotalCount) * 100)
    : 0
const refreshListAndMetrics = () => Promise.all([getList(), loadMetrics()])
const handleQuery = () => {
  queryParams.pageNo = 1
  refreshListAndMetrics()
}
const resetQuery = () => {
  queryFormRef.value?.resetFields()
  resetTableState()
  Object.assign(queryParams, {
    pageNo: 1,
    pageSize: queryParams.pageSize,
    vin: '',
    vehicleId: '',
    vehicleType: '',
    onlineStatus: [],
    activeConfigId: '',
    lastReleaseBatch: '',
    lastDeliveryStatus: [],
    lastDeliveryResult: ''
  })
  refreshListAndMetrics()
}
const isStatusActive = (status: 'online' | 'offline') =>
  queryParams.onlineStatus?.length === 1 &&
  queryParams.onlineStatus[0] === (status === 'online' ? onlineValue.value : offlineValue.value)
const quickFilter = (status?: 'online' | 'offline') => {
  queryParams.lastDeliveryResult = ''
  queryParams.onlineStatus = status
    ? [status === 'online' ? onlineValue.value : offlineValue.value]
    : []
  handleQuery()
}
const quickFilterAbnormal = () => {
  queryParams.onlineStatus = []
  queryParams.lastDeliveryResult = 'failed'
  handleQuery()
}
const openDetail = (row: VehicleRow) => {
  detailRow.value = row
  detailVisible.value = true
}
const openOnlineHistory = async (row: VehicleRow) => {
  historyVehicle.value = row
  onlineHistory.value = []
  historyPage.value = 1
  historyVisible.value = true
  historyLoading.value = true
  try {
    const data = await Api.getVehicleOnlineDetail(row.vin, { limit: 200 })
    onlineHistory.value = (data.records || []).map((record) => ({
      ...record,
      vin: data.vin || row.vin,
      vehicleId: data.vehicleId || row.vehicleId
    }))
  } finally {
    historyLoading.value = false
  }
}
const resetHistoryPagination = () => {
  historyPage.value = 1
  onlineHistory.value = []
  historyVehicle.value = undefined
}
onMounted(async () => {
  const typeTask = Api.getVehicleTypes()
    .then((data) => {
      vehicleTypes.value = data || []
    })
    .catch(() => {
      vehicleTypes.value = []
    })
  await Promise.all([typeTask, loadMetrics(), getList()])
})
</script>

<style scoped lang="scss">
@use '../styles/query-form' as triggerQueryForm;

@include triggerQueryForm.layout;

.vehicle-info-page {
  min-width: 980px;
}

.metric-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--app-space-12);
  margin-bottom: var(--app-space-16);
}
.metric-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  min-height: 124px;
  padding: var(--app-space-16) var(--app-space-20);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  background: var(--app-color-bg-container);
  color: var(--app-color-text-secondary);
  text-align: left;
  cursor: pointer;
  transition: 0.2s;
}
div.metric-card {
  cursor: default;
}
.metric-card:hover,
.metric-card.active {
  border-color: var(--app-color-primary-light-3);
  box-shadow: none;
}
.metric-card strong {
  margin: var(--app-space-8) 0;
  color: var(--app-color-text);
  font-size: var(--app-font-size-heading-2);
  line-height: 1;
}
.metric-card small {
  color: var(--app-color-text-tertiary);
}
.metric-card.is-online strong {
  color: var(--app-color-success);
}
.metric-card.is-offline strong {
  color: var(--app-color-warning);
}
.metric-card.is-abnormal strong {
  color: var(--app-color-error);
}

.version-badge {
  display: inline-flex;
  padding: var(--app-space-2) var(--app-space-8);
  border-radius: var(--app-radius);
  background: var(--app-color-primary);
  color: var(--app-color-white);
  font-weight: 600;
}
.heartbeat-time {
  white-space: nowrap;
}
.success-text {
  color: var(--app-color-success);
}
.danger-text {
  color: var(--app-color-error);
  font-weight: 600;
}
.rate-cell {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
}
.rate-cell .el-progress {
  width: 72px;
}
.rate-cell span {
  min-width: 34px;
  font-size: var(--app-font-size-sm);
}
.detail-section {
  margin-bottom: var(--app-space-24);
}
.detail-section h4 {
  margin: 0 0 var(--app-space-12);
  padding-left: var(--app-space-10);
  border-left: 3px solid var(--app-color-primary);
  font-size: var(--app-font-size-card);
}
.detail-stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: var(--app-space-12);
  margin-bottom: var(--app-space-12);
}
.detail-stats div {
  padding: var(--app-space-16);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  background: var(--app-color-fill-alter);
}
.detail-stats span {
  display: block;
  margin-bottom: var(--app-space-8);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}
.detail-stats strong {
  font-size: var(--app-font-size-heading-3);
}
@media (max-width: 1280px) {
  .metric-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}
</style>
