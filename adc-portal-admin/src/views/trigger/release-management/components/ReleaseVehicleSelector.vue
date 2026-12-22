<template>
  <div class="vehicle-selector">
    <div class="selector-head">
      <div>
        <div class="selector-title">选择目标车辆（已选 {{ selectedIds.length }} 辆）</div>
        <div class="selector-tip">
          仅展示配置绑定车型 {{ vehicleType || '-' }} 的车辆；勾选当前页车辆不会清空其他页选择。
          <span v-if="excludedIds.length"> 灰度成功车辆已完成下发，正式发布时自动排除。 </span>
        </div>
      </div>
    </div>
    <el-form
      inline
      label-position="left"
      label-width="72px"
      class="vehicle-filter"
      :disabled="disabled"
    >
      <el-form-item label="VIN码">
        <el-input
          v-model="params.vin"
          clearable
          placeholder="请输入 VIN码"
          class="!w-220px"
          @keyup.enter="search"
        />
      </el-form-item>
      <el-form-item label="车型">
        <el-input :model-value="vehicleType || '-'" disabled class="!w-180px" />
      </el-form-item>
      <el-form-item label="在线状态">
        <el-select
          v-model="params.onlineStatus"
          clearable
          multiple
          collapse-tags
          :max-collapse-tags="1"
          placeholder="请选择在线状态"
          class="!w-200px"
        >
          <el-option
            v-for="item in getStrDictOptions(DICT_TYPE.TRIGGER_VEHICLE_ONLINE_STATUS)"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-button type="primary" size="small" @click="search">查询</el-button>
        <el-button size="small" @click="reset">重置</el-button>
      </el-form-item>
    </el-form>
    <div class="vehicle-table-section">
      <el-table v-loading="loading" :data="list" border size="small" max-height="360">
        <el-table-column width="52" align="center">
          <template #header>
            <el-checkbox
              :model-value="isCurrentPageAllSelected"
              :indeterminate="isCurrentPageIndeterminate"
              :disabled="disabled || !currentPageIds.length"
              @change="toggleCurrentPage(Boolean($event))"
            />
          </template>
          <template #default="{ row }">
            <el-checkbox
              :model-value="isVehicleSelected(row)"
              :disabled="!canSelectVehicle(row)"
              @change="toggleVehicle(row.vin, Boolean($event))"
            />
          </template>
        </el-table-column>
        <el-table-column label="VIN码" prop="vin" min-width="190" show-overflow-tooltip />
        <el-table-column label="车型" prop="vehicleType" min-width="110">
          <template #default="{ row }">{{ row.vehicleType || '-' }}</template>
        </el-table-column>
        <el-table-column
          label="生效版本名称"
          prop="activeConfigId"
          min-width="150"
          align="center"
        >
          <template #default="{ row }">
            <el-tooltip v-if="row.activeConfigId" :content="row.activeConfigId" placement="top">
              <el-tag type="primary" effect="light" class="active-config-tag portal-status-chip">
                {{ row.activeConfigId }}
              </el-tag>
            </el-tooltip>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column label="当前生效版本" prop="activeConfigVersion" width="120" align="center">
          <template #default="{ row }">
            <span v-if="row.activeConfigVersion != null" class="active-version-badge">
              V{{ row.activeConfigVersion }}
            </span>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column label="软件版本" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">{{ formatSoftwareVersions(row.softwareVersions) }}</template>
        </el-table-column>
        <el-table-column label="在线状态" prop="onlineStatus" width="100" align="center">
          <template #default="{ row }">
            <DictTag
              v-if="row.onlineStatus"
              :type="DICT_TYPE.TRIGGER_VEHICLE_ONLINE_STATUS"
              :value="row.onlineStatus"
            />
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column label="最近心跳" prop="lastHeartbeatTime" width="170">
          <template #default="{ row }">{{ formatOptionalDate(row.lastHeartbeatTime) }}</template>
        </el-table-column>
        <el-table-column v-if="excludedIds.length" label="灰度状态" width="130" align="center">
          <template #default="{ row }">
            <el-tag class="portal-status-chip" v-if="isVehicleExcluded(row)" type="success" size="small">
              无需重复发布
            </el-tag>
            <span v-else>-</span>
          </template>
        </el-table-column>
      </el-table>
      <div v-if="total > 0" class="vehicle-pagination-row">
        <Pagination
          v-model:page="params.pageNo"
          v-model:limit="params.pageSize"
          :total="total"
          :small="true"
          @pagination="getList"
        />
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import * as Api from '@/api/trigger/config'
import type { TriggerVehicleVO } from '@/api/trigger/config'
import { DICT_TYPE, getStrDictOptions } from '@/utils/dict'
import { formatDate } from '@/utils/formatTime'

defineOptions({ name: 'TriggerReleaseVehicleSelector' })

const props = withDefaults(
  defineProps<{
    vehicleType?: string
    releasePhase?: 'gray' | 'formal' | ''
    selectedIds: string[]
    excludedIds?: string[]
    active?: boolean
    disabled?: boolean
  }>(),
  { vehicleType: '', releasePhase: '', excludedIds: () => [], active: true, disabled: false }
)
const emit = defineEmits<{ 'update:selectedIds': [value: string[]] }>()

const formatOptionalDate = (value?: string) => (value ? formatDate(value) || '-' : '-')
const formatSoftwareVersions = (versions?: Record<string, unknown>) => {
  if (!versions || !Object.keys(versions).length) return '-'
  return Object.entries(versions)
    .map(([name, version]) => `${name}: ${version == null ? '-' : String(version)}`)
    .join('；')
}

const loading = ref(false)
const total = ref(0)
const list = ref<TriggerVehicleVO[]>([])
const params = reactive<Api.TriggerVehiclePageParam>({
  pageNo: 1,
  pageSize: 10,
  vin: '',
  vehicleType: '',
  onlineStatus: []
})

const normalizeVehicleId = (value?: string) =>
  String(value || '')
    .trim()
    .toUpperCase()
const excludedIdSet = computed(
  () => new Set(props.excludedIds.map(normalizeVehicleId).filter(Boolean))
)
const isVehicleExcluded = (vehicle: TriggerVehicleVO) =>
  [vehicle.vehicleId, vehicle.vin].some((id) => excludedIdSet.value.has(normalizeVehicleId(id)))
const isVehicleSelected = (vehicle: TriggerVehicleVO) =>
  Boolean(vehicle.vin) &&
  props.selectedIds.includes(vehicle.vin) &&
  !isVehicleExcluded(vehicle)
const canSelectVehicle = (vehicle: TriggerVehicleVO) =>
  !props.disabled && Boolean(vehicle.vin) && !isVehicleExcluded(vehicle)

const currentPageIds = computed(() =>
  list.value
    .filter((item) => !isVehicleExcluded(item))
    .map((item) => item.vin)
    .filter(Boolean)
)
const currentPageSelectedCount = computed(
  () => currentPageIds.value.filter((vin) => props.selectedIds.includes(vin)).length
)
const isCurrentPageAllSelected = computed(
  () =>
    currentPageIds.value.length > 0 &&
    currentPageSelectedCount.value === currentPageIds.value.length
)
const isCurrentPageIndeterminate = computed(
  () =>
    currentPageSelectedCount.value > 0 &&
    currentPageSelectedCount.value < currentPageIds.value.length
)

const getList = async () => {
  if (!props.vehicleType) {
    list.value = []
    total.value = 0
    return
  }
  loading.value = true
  params.vehicleType = props.vehicleType
  try {
    const data = await Api.getVehiclePage(params)
    list.value = data.list || []
    total.value = data.total || 0
  } finally {
    loading.value = false
  }
}

const updateSelected = (next: Set<string>) => {
  emit(
    'update:selectedIds',
    Array.from(next).filter((id) => !excludedIdSet.value.has(normalizeVehicleId(id)))
  )
}

const toggleVehicle = (vin: string, checked: boolean) => {
  if (!vin || props.disabled || excludedIdSet.value.has(normalizeVehicleId(vin))) return
  const next = new Set(props.selectedIds)
  checked ? next.add(vin) : next.delete(vin)
  updateSelected(next)
}

const toggleCurrentPage = (checked: boolean) => {
  const next = new Set(props.selectedIds)
  currentPageIds.value.forEach((vin) => {
    if (checked) next.add(vin)
    else next.delete(vin)
  })
  updateSelected(next)
}

const search = () => {
  params.pageNo = 1
  getList()
}

const reset = () => {
  Object.assign(params, { pageNo: 1, vin: '', onlineStatus: [] })
  getList()
}

watch(
  () => props.vehicleType,
  () => {
    Object.assign(params, { pageNo: 1, vin: '', vehicleType: props.vehicleType, onlineStatus: [] })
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

watch(
  () => props.excludedIds,
  () => {
    const next = props.selectedIds.filter((id) => !excludedIdSet.value.has(normalizeVehicleId(id)))
    if (next.length !== props.selectedIds.length) emit('update:selectedIds', next)
  },
  { deep: true }
)
</script>

<style scoped>
.vehicle-selector {
  margin-top: var(--app-space-16);
  padding: var(--app-space-16);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
}

.selector-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--app-space-16);
  margin-bottom: var(--app-space-12);
}

.selector-title {
  font-weight: 600;
}

.selector-tip {
  margin-top: var(--app-space-4);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}

.vehicle-filter :deep(.el-form-item) {
  margin-bottom: var(--app-space-10);
}

.vehicle-table-section {
  display: flex;
  min-width: 0;
  flex-direction: column;
}

.vehicle-pagination-row {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  margin-top: var(--app-space-16);
}

.vehicle-pagination-row :deep(.el-pagination) {
  margin-top: 0 !important;
  margin-bottom: 0 !important;
}

.active-version-badge {
  display: inline-flex;
  min-width: 36px;
  height: 26px;
  align-items: center;
  justify-content: center;
  padding: 0 var(--app-space-10);
  border-radius: var(--app-radius);
  background: var(--app-color-primary);
  box-shadow: var(--app-shadow-none);
  color: var(--app-color-white);
  font-size: var(--app-font-size-description);
  font-weight: 700;
  line-height: 26px;
}

.active-config-tag {
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 760px) {
  .selector-head {
    flex-direction: column;
  }
}
</style>
