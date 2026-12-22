<template>
  <ReleaseWizard v-if="creating" @close="closeWizard" @created="handleReleaseCreated" />

  <ReleaseDetailView
    v-else-if="detailRow"
    :row="detailRow"
    @close="closeDetail"
    @updated="getList"
  />

  <div v-else>
    <DataTablePage title="配置发布列表" description="同一发布ID依次经历灰度和正式两个阶段。">
      <template #actions>
        <el-button
          type="primary"
          plain
          v-hasPermi="['trigger:release:create']"
          @click="creating = true"
        >
          <Icon icon="ep:promotion" class="mr-5px" />新建发布
        </el-button>
      </template>
      <template #filter>
        <el-form ref="queryFormRef" :model="queryParams" inline class="trigger-query-form">
          <el-form-item label="发布ID" prop="releaseBatch">
            <el-input
              v-model="queryParams.releaseBatch"
              clearable
              placeholder="请输入发布ID"
              class="!w-240px"
              @keyup.enter="handleQuery"
            />
          </el-form-item>
          <el-form-item label="配置 ID" prop="configId">
            <el-input
              v-model="queryParams.configId"
              clearable
              placeholder="请输入配置 ID"
              class="!w-190px"
              @keyup.enter="handleQuery"
            />
          </el-form-item>
          <el-form-item label="版本" prop="version">
            <el-input-number
              v-model="queryParams.version"
              :min="1"
              controls-position="right"
              placeholder="请输入版本号"
              class="!w-140px"
            />
          </el-form-item>
          <el-form-item label="发布阶段" prop="releasePhase">
            <el-select
              v-model="queryParams.releasePhase"
              clearable
              placeholder="请选择发布阶段"
              class="!w-160px"
            >
              <el-option label="灰度发布" value="gray" />
              <el-option label="正式发布" value="formal" />
              <el-option label="回滚" value="rollback" />
            </el-select>
          </el-form-item>
          <el-form-item label="状态" prop="status">
            <el-select
              v-model="queryParams.status"
              clearable
              multiple
              collapse-tags
              :max-collapse-tags="1"
              placeholder="请选择发布状态"
              class="!w-240px"
            >
              <el-option
                v-for="item in getStrDictOptions(DICT_TYPE.TRIGGER_CONFIG_RELEASE_STATUS)"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="创建时间">
            <el-date-picker
              v-model="timeRange"
              type="datetimerange"
              :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]"
              value-format="YYYY-MM-DD HH:mm:ss"
              start-placeholder="开始时间"
              end-placeholder="结束时间"
              class="!w-360px"
            />
          </el-form-item>
          <el-form-item class="trigger-query-form__actions portal-filter-actions">
            <el-button type="primary" @click="handleQuery">查询</el-button>
            <el-button @click="resetQuery">重置</el-button>
          </el-form-item>
        </el-form>
      </template>
      <template #default="{ tableHeight }"><el-table :height="tableHeight" v-loading="loading" :data="list" border>
        <el-table-column label="发布ID" prop="releaseBatch" min-width="250" show-overflow-tooltip>
          <template #default="{ row }">
            <el-link v-if="row.releaseBatch" type="primary" @click="openDetail(row)">
              {{ row.releaseBatch }}
            </el-link>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column label="发布阶段" prop="releasePhase" width="110" align="center">
          <template #default="{ row }">
            <el-tag
              class="portal-status-chip"
              :type="
                row.releasePhase === 'formal'
                  ? 'success'
                  : row.releasePhase === 'rollback'
                    ? 'warning'
                    : 'primary'
              "
              size="small"
            >
              {{
                row.releasePhase === 'formal'
                  ? '正式发布'
                  : row.releasePhase === 'gray'
                    ? '灰度发布'
                    : row.releasePhase === 'rollback'
                      ? '回滚'
                      : '-'
              }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="配置 ID" prop="configId" min-width="170">
          <template #default="{ row }">{{ row.configId || '-' }}</template>
        </el-table-column>
        <el-table-column label="车型" prop="vehicleType" min-width="140">
          <template #default="{ row }">{{ row.vehicleType || '-' }}</template>
        </el-table-column>
        <el-table-column label="适用软件版本" min-width="190" show-overflow-tooltip>
          <template #default="{ row }">{{ formatApplicableSoftwareVersion(row) }}</template>
        </el-table-column>
        <el-table-column label="版本" prop="version" width="80" align="center">
          <template #default="{ row }">{{ row.version ?? '-' }}</template>
        </el-table-column>
        <el-table-column label="目标车辆" prop="totalVehicles" width="100" align="center">
          <template #default="{ row }">{{ row.totalVehicles ?? 0 }}</template>
        </el-table-column>
        <el-table-column label="成功" prop="successCount" width="80" align="center">
          <template #default="{ row }">{{ row.successCount ?? 0 }}</template>
        </el-table-column>
        <el-table-column label="失败" prop="failureCount" width="80" align="center">
          <template #default="{ row }">{{ row.failureCount ?? 0 }}</template>
        </el-table-column>
        <el-table-column label="进度" min-width="190">
          <template #default="{ row }">
            <el-progress
              :percentage="getProgress(row)"
              :status="row.failureCount ? 'exception' : undefined"
            />
          </template>
        </el-table-column>
        <el-table-column label="发布状态" prop="status" width="130" align="center">
          <template #default="{ row }">
            <DictTag
              v-if="row.status"
              :type="DICT_TYPE.TRIGGER_CONFIG_RELEASE_STATUS"
              :value="row.status"
            />
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column label="创建人" prop="creator" width="110">
          <template #default="{ row }">{{ row.creator || '-' }}</template>
        </el-table-column>
        <el-table-column label="操作人" prop="updater" width="110">
          <template #default="{ row }">{{ row.updater || '-' }}</template>
        </el-table-column>
        <el-table-column label="创建时间" prop="createTime" width="180">
          <template #default="{ row }">{{ formatDate(row.createTime) || '-' }}</template>
        </el-table-column>
        <el-table-column label="更新时间" prop="updateTime" width="180">
          <template #default="{ row }">{{ formatDate(row.updateTime) || '-' }}</template>
        </el-table-column>
        <el-table-column label="操作" fixed="right" width="90" align="center">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row)">详情</el-button>
          </template>
        </el-table-column>
      </el-table></template>
      <template #pagination><Pagination
        v-model:page="queryParams.pageNo"
        v-model:limit="queryParams.pageSize"
        :total="total"
        @pagination="getList"
      /></template>
    </DataTablePage>
  </div>
</template>

<script lang="ts" setup>
import { useUrlTableState } from '@/hooks/web/useUrlTableState'

import DataTablePage from '@/components/DataTablePage/index.vue'
import * as Api from '@/api/trigger/config'
import type { TriggerConfigReleaseVO } from '@/api/trigger/config'
import { DICT_TYPE, getStrDictOptions } from '@/utils/dict'
import { formatDate } from '@/utils/formatTime'
import ReleaseWizard from './components/ReleaseWizard.vue'
import ReleaseDetailView from './components/ReleaseDetailView.vue'

defineOptions({ name: 'TriggerReleaseManagement' })

const creating = ref(false)
const loading = ref(false)
const total = ref(0)
const list = ref<TriggerConfigReleaseVO[]>([])
const queryFormRef = ref()
const timeRange = ref<string[]>([])
const detailRow = ref<TriggerConfigReleaseVO>()
const softwareVersionOptions = [
  { label: 'RD+STABLE 通用', value: 'RD_STABLE' },
  { label: '仅 RD', value: 'RD' },
  { label: '仅 STABLE', value: 'STABLE' }
] as const
const formatApplicableSoftwareVersion = (row: TriggerConfigReleaseVO) => {
  const scope =
    softwareVersionOptions.find((item) => item.value === row.softwareVersion)?.label ||
    row.softwareVersion ||
    '-'
  return (row.minSoftwareVersion
    ? `${row.softwareVersionCompareOperator || '>'} ${row.minSoftwareVersion}，`
    : '') + scope
}
const queryParams = reactive<Api.TriggerConfigReleasePageParam>({
  pageNo: 1,
  pageSize: 10,
  releaseBatch: '',
  configId: '',
  version: undefined,
  releasePhase: '',
  status: [],
  createTimeStart: '',
  createTimeEnd: ''
})

const syncTime = () => {
  queryParams.createTimeStart = timeRange.value?.[0] || ''
  queryParams.createTimeEnd = timeRange.value?.[1] || ''
}

const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, { onRestore: () => { void getList() } })

const getList = async () => {
  syncTime()
  syncTableToUrl()
  loading.value = true
  try {
    const data = await Api.getConfigReleasePage(queryParams)
    list.value = data.list || []
    total.value = data.total || 0
  } finally {
    loading.value = false
  }
}

const getProgress = (row: TriggerConfigReleaseVO) =>
  row.totalVehicles
    ? Math.min(
        100,
        Math.round((((row.successCount || 0) + (row.failureCount || 0)) / row.totalVehicles) * 100)
      )
    : 0

const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}

const resetQuery = () => {
  queryFormRef.value?.resetFields()
  resetTableState()
  timeRange.value = []
  handleQuery()
}

const openDetail = (row: TriggerConfigReleaseVO) => {
  detailRow.value = row
}

const closeDetail = () => {
  detailRow.value = undefined
  getList()
}

const closeWizard = () => {
  creating.value = false
  getList()
}

const handleReleaseCreated = () => getList()

onMounted(() => {
  getList()
})
</script>

<style scoped lang="scss">
@use '../styles/query-form' as triggerQueryForm;

@include triggerQueryForm.layout;
</style>
