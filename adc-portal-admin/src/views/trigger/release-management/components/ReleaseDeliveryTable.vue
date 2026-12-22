<template>
  <div class="delivery-table-wrap">
    <div v-if="title" class="delivery-heading">
      <div class="delivery-title">{{ title }}</div>
    </div>

    <el-form inline label-position="left" label-width="72px" class="delivery-filter">
      <el-form-item label="车辆 ID">
        <el-input
          v-model="params.vehicleId"
          clearable
          placeholder="请输入车辆 ID 或 VIN"
          class="!w-210px"
          @keyup.enter="search"
        />
      </el-form-item>
      <el-form-item label="下发状态">
        <el-select
          v-model="params.deliveryStatus"
          clearable
          multiple
          collapse-tags
          :max-collapse-tags="1"
          placeholder="请选择下发状态"
          class="!w-220px"
        >
          <el-option
            v-for="item in getStrDictOptions(DICT_TYPE.TRIGGER_DELIVERY_STATUS)"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-button type="primary" size="small" @click="search">查询</el-button>
        <el-button size="small" @click="reset">重置</el-button>
        <el-button size="small" :loading="loading" @click="refresh">刷新</el-button>
      </el-form-item>
    </el-form>

    <el-table v-loading="loading" :data="list" border size="small" row-key="deliveryId">
      <el-table-column label="车辆 ID" prop="vehicleId" min-width="180" show-overflow-tooltip>
        <template #default="{ row }">{{ row.vehicleId || '-' }}</template>
      </el-table-column>
      <el-table-column label="车型" prop="vehicleType" width="110">
        <template #default="{ row }">{{ row.vehicleType || '-' }}</template>
      </el-table-column>
      <el-table-column
        v-if="releasePhase !== 'gray'"
        label="当前生效配置"
        prop="activeConfigId"
        min-width="150"
        show-overflow-tooltip
      >
        <template #default="{ row }">{{ row.activeConfigId || '-' }}</template>
      </el-table-column>
      <el-table-column label="当前生效版本" width="120" align="center">
        <template #default="{ row }">
          <span v-if="getActiveConfigVersion(row) != null" class="version-badge">
            {{ formatVersion(getActiveConfigVersion(row)) }}
          </span>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column label="目标版本" prop="version" width="100" align="center">
        <template #default="{ row }">
          <span v-if="getTargetVersion(row) != null" class="version-badge is-target">
            {{ formatVersion(getTargetVersion(row)) }}
          </span>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column
        v-if="releasePhase === 'gray' || releasePhase === 'formal'"
        label="当前软件版本"
        min-width="220"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          {{ formatSoftwareVersions(row.effectiveSoftwareVersion) }}
        </template>
      </el-table-column>
      <el-table-column label="下发状态" prop="deliveryStatus" width="120" align="center">
        <template #default="{ row }">
          <DictTag
            v-if="row.deliveryStatus"
            :type="DICT_TYPE.TRIGGER_DELIVERY_STATUS"
            :value="row.deliveryStatus"
          />
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column label="ACK 状态" prop="ackStatus" width="115" align="center">
        <template #default="{ row }">
          <DictTag
            v-if="row.ackStatus"
            :type="DICT_TYPE.TRIGGER_ACK_STATUS"
            :value="row.ackStatus"
          />
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column label="重试次数" prop="retryCount" width="90" align="center">
        <template #default="{ row }">{{ row.retryCount ?? '-' }}</template>
      </el-table-column>
      <el-table-column label="错误原因" prop="errorReason" min-width="220" show-overflow-tooltip>
        <template #default="{ row }">
          <span :class="{ 'error-text': row.errorReason }">{{ row.errorReason || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="发送时间" prop="sentAt" width="170">
        <template #default="{ row }">{{ formatOptionalDate(row.sentAt) }}</template>
      </el-table-column>
      <el-table-column label="ACK 时间" prop="ackAt" width="170">
        <template #default="{ row }">{{ formatOptionalDate(row.ackAt) }}</template>
      </el-table-column>
      <template #empty><el-empty :image-size="64" description="暂无发布结果" /></template>
    </el-table>

    <div v-if="total > 0" class="delivery-pagination-row">
      <Pagination
        v-model:page="params.pageNo"
        v-model:limit="params.pageSize"
        :total="total"
        :small="true"
        @pagination="getList"
      />
    </div>
  </div>
</template>

<script lang="ts" setup>
import * as Api from '@/api/trigger/config'
import type { TriggerConfigDeliveryVO } from '@/api/trigger/config'
import { DICT_TYPE, getStrDictOptions } from '@/utils/dict'
import { formatDate } from '@/utils/formatTime'

defineOptions({ name: 'TriggerReleaseDeliveryTable' })

type DeliveryMetricFilter = 'all' | 'success' | 'failed' | 'running' | 'paused'

const props = withDefaults(
  defineProps<{
    releaseBatch?: string
    releasePhase?: 'gray' | 'formal' | 'rollback' | ''
    title?: string
    active?: boolean
  }>(),
  { releaseBatch: '', releasePhase: '', title: '', active: true }
)
const emit = defineEmits<{
  loaded: [payload: { list: TriggerConfigDeliveryVO[]; total: number }]
}>()

const formatOptionalDate = (value?: string) => (value ? formatDate(value) || '-' : '-')
const formatVersion = (value?: number) => (value == null ? '-' : 'V' + value)
const formatSoftwareVersions = (versions?: Record<string, unknown>) => {
  if (!versions || !Object.keys(versions).length) return '-'
  return Object.entries(versions)
    .map(([name, version]) => `${name}: ${version == null ? '-' : String(version)}`)
    .join('；')
}

const loading = ref(false)
const list = ref<TriggerConfigDeliveryVO[]>([])
const total = ref(0)
const params = reactive<Api.TriggerDeliveryPageParam>({
  pageNo: 1,
  pageSize: 10,
  vehicleId: '',
  releasePhase: '',
  deliveryStatus: []
})

const getList = async () => {
  if (!props.releaseBatch) {
    list.value = []
    total.value = 0
    emit('loaded', { list: [], total: 0 })
    return
  }
  loading.value = true
  params.releasePhase = props.releasePhase
  try {
    if (props.releasePhase === 'rollback') {
      const rows = await Api.getRollbackDeliveries(props.releaseBatch)
      const vehicleKeyword = String(params.vehicleId || '').trim().toLowerCase()
      const statuses = new Set(params.deliveryStatus || [])
      const filtered = (rows || []).filter((item) => {
        if (
          vehicleKeyword &&
          !String(item.vehicleId || '')
            .toLowerCase()
            .includes(vehicleKeyword)
        ) {
          return false
        }
        return !statuses.size || statuses.has(String(item.deliveryStatus || ''))
      })
      total.value = filtered.length
      const pageNo = params.pageNo ?? 1
      const pageSize = params.pageSize ?? 10
      const start = (pageNo - 1) * pageSize
      list.value = filtered.slice(start, start + pageSize)
    } else {
      const data = await Api.getReleaseDeliveryPage(props.releaseBatch, params)
      list.value = data.list || []
      total.value = data.total || 0
    }
    emit('loaded', { list: list.value, total: total.value })
  } finally {
    loading.value = false
  }
}

const refresh = () => getList()
const getMetricStatuses = (filter: DeliveryMetricFilter): string[] => {
  const phase = props.releasePhase === 'formal' ? 'formal' : 'gray'
  switch (filter) {
    case 'success':
      return [`${phase}_success`]
    case 'failed':
      return [`${phase}_failed`, `${phase}_timeout`]
    case 'running':
      return [`${phase}_running`, 'sent', 'retry_pending', 'retrying']
    case 'paused':
      return [`${phase}_paused`]
    default:
      return []
  }
}
const filterByMetric = (filter: DeliveryMetricFilter) => {
  params.deliveryStatus = getMetricStatuses(filter)
  params.pageNo = 1
  return getList()
}
const getActiveConfigVersion = (row: TriggerConfigDeliveryVO) =>
  row.activeConfigVersion ?? row.activeVersion
const getTargetVersion = (row: TriggerConfigDeliveryVO) =>
  props.releasePhase === 'rollback' ? row.rollbackVersion ?? row.version : row.version
const search = () => {
  params.pageNo = 1
  getList()
}
const reset = () => {
  Object.assign(params, {
    pageNo: 1,
    vehicleId: '',
    deliveryStatus: []
  })
  getList()
}

watch(
  () => [props.releaseBatch, props.releasePhase],
  () => {
    params.pageNo = 1
    if (props.active) getList()
  },
  { immediate: true }
)

watch(
  () => props.active,
  (active, previousActive) => {
    if (active && !previousActive) getList()
  }
)

defineExpose({ refresh, filterByMetric })
</script>

<style scoped>
.delivery-table-wrap {
  margin-top: var(--app-space-16);
}

.delivery-heading {
  margin-bottom: var(--app-space-12);
}

.delivery-title {
  flex: none;
  font-size: var(--app-font-size-card);
  font-weight: 600;
}

.delivery-filter :deep(.el-form-item) {
  margin-bottom: var(--app-space-10);
}

.error-text {
  color: var(--app-color-error);
}

.version-badge {
  display: inline-flex;
  min-width: 34px;
  justify-content: center;
  padding: var(--app-space-2) var(--app-space-8);
  border-radius: var(--app-radius);
  background: var(--app-color-primary);
  color: var(--app-color-white);
  font-weight: 600;
}

.version-badge.is-target {
  background: var(--app-color-success);
}

.delivery-pagination-row {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  margin-top: var(--app-space-16);
}

.delivery-pagination-row :deep(.el-pagination) {
  margin-top: 0 !important;
  margin-bottom: 0 !important;
}

</style>
