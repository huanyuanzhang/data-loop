<template>
  <div class="formal-target-selector">
    <div class="selector-head">
      <div class="selector-title">正式下发范围</div>
      <div class="selector-tip">可按车辆逐台下发，或向配置绑定车型的全部车辆下发。</div>
    </div>

    <el-radio-group
      :model-value="deliveryScope"
      class="scope-options"
      :disabled="disabled"
      @update:model-value="updateDeliveryScope"
    >
      <el-radio-button value="VEHICLE_IDS">指定车辆</el-radio-button>
      <el-radio-button value="VEHICLE_TYPE">车型全量</el-radio-button>
    </el-radio-group>

    <ReleaseVehicleSelector
      v-if="deliveryScope === 'VEHICLE_IDS'"
      :selected-ids="selectedIds"
      :active="active"
      :vehicle-type="vehicleType"
      :excluded-ids="graySuccessIds"
      :disabled="disabled"
      release-phase="formal"
      @update:selected-ids="$emit('update:selectedIds', $event)"
    />

    <div class="vehicle-type-scope">
      <el-alert
        :type="deliveryScope === 'VEHICLE_TYPE' ? 'info' : 'warning'"
        :closable="false"
        show-icon
      >
        <template #title>
          <template v-if="deliveryScope === 'VEHICLE_TYPE'">
            将向车型 <strong>{{ vehicleType || '-' }}</strong> 的全部符合条件车辆下发
          </template>
          <template v-else>黑名单仅在“车型全量”发布时生效</template>
        </template>
        <template v-if="deliveryScope === 'VEHICLE_TYPE'">
          灰度成功车辆不会重复下发；黑名单中的车辆不参与本次正式发布。
        </template>
        <template v-else>
          可提前搜索或手动补充车辆，切换到“车型全量”后将作为排除车辆提交。
        </template>
      </el-alert>
      <el-form label-position="top" class="blacklist-form">
        <el-form-item label="选择黑名单车辆">
          <el-select
            :model-value="selectedBlacklistIds"
            class="blacklist-select"
            multiple
            filterable
            remote
            clearable
            collapse-tags
            collapse-tags-tooltip
            :max-collapse-tags="3"
            :remote-method="handleBlacklistRemoteSearch"
            :loading="vehicleOptionLoading"
            :disabled="disabled || !vehicleType"
            placeholder="输入 VIN 模糊查询并多选"
            @visible-change="handleBlacklistSelectVisible"
            @update:model-value="updateSelectedBlacklistIds"
          >
            <el-option
              v-for="vehicle in vehicleOptions"
              :key="vehicle.vin"
              :label="formatVehicleLabel(vehicle)"
              :value="vehicle.vin"
              :disabled="isGraySuccessVehicle(vehicle)"
            >
              <div class="vehicle-option">
                <span>{{ vehicle.vin }}</span>
                <span class="vehicle-option-meta">
                  {{
                    isGraySuccessVehicle(vehicle)
                      ? '已灰度成功，自动排除'
                      : vehicle.vehicleType || '-'
                  }}
                </span>
              </div>
            </el-option>
          </el-select>
          <div class="blacklist-tip">支持按 VIN 模糊查询，可选择多辆车。</div>
        </el-form-item>
        <el-form-item label="手动补充 VIN">
          <el-input
            :model-value="manualBlacklistInput"
            type="textarea"
            :rows="3"
            resize="vertical"
            :disabled="disabled"
            placeholder="输入 VIN，多个 VIN 可使用英文逗号、空格或换行分隔"
            @update:model-value="updateManualBlacklistInput"
          />
          <div class="blacklist-tip">
            已选择或填写 {{ excludedVehicleIds.length }} 辆；留空表示不额外排除车辆。
          </div>
        </el-form-item>
      </el-form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { throttle } from 'lodash-es'

import * as Api from '@/api/trigger/config'
import type { TriggerVehicleVO } from '@/api/trigger/config'

import ReleaseVehicleSelector from './ReleaseVehicleSelector.vue'

defineOptions({ name: 'TriggerFormalReleaseTargetSelector' })

type DeliveryScope = 'VEHICLE_IDS' | 'VEHICLE_TYPE'

const props = withDefaults(
  defineProps<{
    deliveryScope: DeliveryScope
    selectedIds: string[]
    excludedVehicleIds: string[]
    graySuccessIds?: string[]
    vehicleType?: string
    active?: boolean
    disabled?: boolean
  }>(),
  {
    graySuccessIds: () => [],
    vehicleType: '',
    active: true,
    disabled: false
  }
)

const emit = defineEmits<{
  'update:deliveryScope': [value: DeliveryScope]
  'update:selectedIds': [value: string[]]
  'update:excludedVehicleIds': [value: string[]]
}>()

const parseVehicleIds = (value: string) =>
  Array.from(
    new Set(
      value
        .split(/[,\s]+/)
        .map((item) => item.trim())
        .filter(Boolean)
    )
  )

const normalizeVehicleId = (value?: string) =>
  String(value || '')
    .trim()
    .toUpperCase()
const graySuccessIdSet = computed(
  () => new Set(props.graySuccessIds.map(normalizeVehicleId).filter(Boolean))
)
const selectedBlacklistIds = ref<string[]>([])
const manualBlacklistInput = ref(props.excludedVehicleIds.join('\n'))
const vehicleOptions = ref<TriggerVehicleVO[]>([])
const vehicleOptionLoading = ref(false)
let vehicleSearchSequence = 0

const buildCombinedBlacklistIds = () =>
  Array.from(
    new Set([...selectedBlacklistIds.value, ...parseVehicleIds(manualBlacklistInput.value)])
  ).filter((id) => !graySuccessIdSet.value.has(normalizeVehicleId(id)))

const emitBlacklistIds = () => {
  emit('update:excludedVehicleIds', buildCombinedBlacklistIds())
}

const updateSelectedBlacklistIds = (value: string[]) => {
  selectedBlacklistIds.value = value
  emitBlacklistIds()
}

const updateManualBlacklistInput = (value: string) => {
  manualBlacklistInput.value = value
  emitBlacklistIds()
}

const isGraySuccessVehicle = (vehicle: TriggerVehicleVO) =>
  [vehicle.vehicleId, vehicle.vin].some((id) =>
    graySuccessIdSet.value.has(normalizeVehicleId(id))
  )

const formatVehicleLabel = (vehicle: TriggerVehicleVO) =>
  vehicle.vehicleType ? `${vehicle.vin}（${vehicle.vehicleType}）` : vehicle.vin

const loadBlacklistVehicleOptions = async (keyword = '') => {
  if (!props.vehicleType) {
    vehicleOptions.value = []
    return
  }
  const sequence = ++vehicleSearchSequence
  vehicleOptionLoading.value = true
  try {
    const data = await Api.getVehiclePage({
      pageNo: 1,
      pageSize: 200,
      vin: keyword.trim(),
      vehicleType: props.vehicleType
    })
    if (sequence !== vehicleSearchSequence) return
    vehicleOptions.value = data.list || []
  } finally {
    if (sequence === vehicleSearchSequence) vehicleOptionLoading.value = false
  }
}

const handleBlacklistRemoteSearch = throttle(
  (keyword: string) => void loadBlacklistVehicleOptions(keyword),
  300,
  { leading: false, trailing: true }
)

const handleBlacklistSelectVisible = (visible: boolean) => {
  if (visible && vehicleOptions.value.length === 0) void loadBlacklistVehicleOptions()
}

watch(
  () => props.excludedVehicleIds,
  (value) => {
    if (buildCombinedBlacklistIds().join('\n') === value.join('\n')) return
    selectedBlacklistIds.value = []
    manualBlacklistInput.value = value.join('\n')
  },
  { deep: true }
)

watch(
  () => props.vehicleType,
  () => {
    vehicleOptions.value = []
    if (props.deliveryScope === 'VEHICLE_TYPE' && props.active) {
      void loadBlacklistVehicleOptions()
    }
  }
)

watch(
  () => props.deliveryScope,
  (value) => {
    if (value === 'VEHICLE_TYPE' && vehicleOptions.value.length === 0) {
      void loadBlacklistVehicleOptions()
    }
  }
)

const updateDeliveryScope = (value: string | number | boolean | undefined) => {
  if (value === 'VEHICLE_IDS' || value === 'VEHICLE_TYPE') {
    emit('update:deliveryScope', value)
  }
}
</script>

<style scoped>
.formal-target-selector {
  margin-top: var(--app-space-16);
  padding: var(--app-space-16);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  background: var(--app-color-fill-quaternary);
}

.selector-head {
  margin-bottom: var(--app-space-12);
}

.selector-title {
  color: var(--app-color-text);
  font-size: var(--app-font-size);
  font-weight: 600;
}

.selector-tip,
.blacklist-tip {
  margin-top: var(--app-space-4);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
  line-height: 20px;
}

.scope-options {
  margin-bottom: var(--app-space-16);
}

.vehicle-type-scope {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-16);
}

.blacklist-form :deep(.el-form-item) {
  margin-bottom: var(--app-space-16);
}

.blacklist-form :deep(.el-form-item:last-child) {
  margin-bottom: 0;
}

.blacklist-form :deep(.el-form-item__label) {
  color: var(--app-color-text);
  font-weight: 500;
}

.blacklist-select {
  width: 100%;
}

.vehicle-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-20);
}

.vehicle-option-meta {
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-sm);
}
</style>
