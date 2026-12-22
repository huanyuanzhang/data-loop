<template>
  <DataTablePage
    title="出车记录"
    description="每辆车每次出车对应的计划与出车日期；没有计划的车按存在采集数据的日期记录"
  >
    <template #filter>
      <el-form ref="queryFormRef" :model="queryParams" inline label-width="88px">
        <el-form-item label="关键字" prop="keyword">
          <el-input
            v-model="queryParams.keyword"
            placeholder="搜索车辆 ID / 计划"
            clearable
            @input="handleKeywordInput"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item label="计划 ID" prop="planNo">
          <el-input
            v-model="queryParams.planNo"
            placeholder="请输入计划 ID"
            clearable
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item label="出车类型" prop="recordType">
          <el-select v-model="queryParams.recordType" placeholder="全部" clearable>
            <el-option label="测试" value="TEST" />
            <el-option label="数采" value="DATA_COLLECT" />
          </el-select>
        </el-form-item>
        <el-form-item class="portal-filter-actions">
          <el-button @click="resetQuery">重置</el-button>
          <el-button type="primary" @click="handleQuery">
            <Icon icon="ep:search" class="mr-5px" /> 搜索
          </el-button>
        </el-form-item>
      </el-form>
    </template>

    <template #default="{ tableHeight }">
      <el-table v-loading="loading" :data="list" :height="tableHeight" border row-key="recordNo">
        <el-table-column label="车辆 ID" prop="vehicleNo" min-width="160" show-overflow-tooltip />
        <el-table-column label="计划" min-width="320">
          <template #default="{ row }">
            <div v-if="row.plans?.length" class="plan-cell">
              <el-tag size="small" :type="planTagType(row.plans[0].planNo)">
                {{ planTypeLabel(row.plans[0].planNo) }}
              </el-tag>
              <span class="plan-no">{{ row.plans[0].planNo }}</span>
              <span class="plan-name">{{ row.plans[0].planName || '计划已删除' }}</span>
              <span v-if="row.plans.length > 1" class="plan-more">等 {{ row.plans.length }} 个</span>
            </div>
            <div v-else class="plan-cell">
              <el-tag size="small" type="info">未关联</el-tag>
              <span class="plan-name">有采集数据，未纳入计划</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="出车日期" prop="tripDate" width="130" />
        <el-table-column label="类型" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="row.recordType === 'TEST' ? 'primary' : 'warning'">
              {{ row.recordType === 'TEST' ? '测试' : '数采' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }">
            <span :class="['record-status', `is-${row.recordStatus.toLowerCase()}`]">
              {{ statusLabel(row.recordStatus) }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="时长" width="110">
          <template #default="{ row }">{{ formatDuration(row.durationSec) }}</template>
        </el-table-column>
        <el-table-column label="开始时间" prop="startedAt" width="180" :formatter="dateFormatter" />
        <el-table-column label="结束时间" prop="endedAt" width="180" :formatter="dateFormatter" />
      </el-table>
    </template>

    <template #pagination>
      <Pagination
        :total="total"
        v-model:page="queryParams.pageNo"
        v-model:limit="queryParams.pageSize"
        @pagination="getList"
      />
    </template>
  </DataTablePage>
</template>

<script lang="ts" setup>
import * as TripRecordApi from '@/api/tc/tripRecord'
import { dateFormatter } from '@/utils/formatTime'

defineOptions({ name: 'VehicleTestTripRecord' })

const loading = ref(true)
const total = ref(0)
const list = ref<TripRecordApi.TripRecordVO[]>([])
const queryFormRef = ref()
const queryParams = reactive<TripRecordApi.TripRecordPageReqVO>({
  keyword: '',
  planNo: '',
  recordType: '',
  pageNo: 1,
  pageSize: 10
})

let listRequest = 0
const getList = async () => {
  const request = ++listRequest
  loading.value = true
  try {
    const data = await TripRecordApi.getTripRecordPage(queryParams)
    if (request !== listRequest) return
    list.value = data.list || []
    total.value = data.total || 0
  } finally {
    if (request === listRequest) loading.value = false
  }
}

const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}

let keywordTimer: ReturnType<typeof setTimeout> | undefined
const handleKeywordInput = () => {
  listRequest++
  clearTimeout(keywordTimer)
  keywordTimer = setTimeout(handleQuery, 300)
}
onBeforeUnmount(() => clearTimeout(keywordTimer))

const resetQuery = () => {
  queryFormRef.value?.resetFields()
  queryParams.keyword = ''
  queryParams.planNo = ''
  queryParams.recordType = ''
  handleQuery()
}

const planTypeLabel = (planNo: string) => (planNo?.startsWith('DCO') ? '数采' : '测试')
const planTagType = (planNo: string) => (planNo?.startsWith('DCO') ? 'warning' : 'primary')

const statusLabel = (status: TripRecordApi.TripRecordStatus) => {
  const map: Record<TripRecordApi.TripRecordStatus, string> = {
    ONGOING: '进行中',
    CLOSED: '已结束',
    DISCARDED: '已废弃'
  }
  return map[status] || status
}

const formatDuration = (seconds?: number) => {
  if (!seconds || seconds <= 0) return '-'
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (hours > 0) return `${hours}h ${minutes}m`
  return `${minutes}m`
}

onMounted(getList)
</script>

<style lang="scss" scoped>
.plan-cell {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  min-width: 0;
}

.plan-no {
  flex-shrink: 0;
  color: var(--app-color-text);
  font-variant-numeric: tabular-nums;
}

.plan-name {
  overflow: hidden;
  color: var(--app-color-text-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.plan-more {
  flex-shrink: 0;
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-sm);
}

.record-status {
  color: var(--app-color-text-secondary);

  &.is-ongoing {
    color: var(--app-color-primary);
  }

  &.is-discarded {
    color: var(--app-color-text-secondary);
    text-decoration: line-through;
  }
}
</style>