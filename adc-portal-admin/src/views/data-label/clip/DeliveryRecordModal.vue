<template>
  <!-- 交付记录主表弹窗（操作级，一次交付操作一条） -->
  <AppDialog v-model="visible" :title="t('dataLabelClip.deliveryRecordPage.title')" width="1080px" top="8vh" destroy-on-close>
    <!-- 项目筛选（按交付明细项目筛选交付记录） -->
    <div class="mb-12px" style="display: flex; gap: 8px">
      <el-select
        v-model="filterProjectCode"
        :placeholder="t('dataLabelClip.deliveryRecordPage.searchProjectPlaceholder')"
        filterable
        clearable
        style="width: 260px"
        @change="handleFilterQuery"
      >
        <el-option
          v-for="item in projectOptions"
          :key="item.id"
          :label="`${item.name}（${item.code}）`"
          :value="item.code"
        />
      </el-select>
    </div>
    <el-table :data="recordList" v-loading="loading" border style="width: 100%">
      <el-table-column :label="t('dataLabelClip.deliveryRecordPage.colId')" prop="id" align="center" width="80" />
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordPage.colDeliveryPurpose')"
        align="center"
        width="100"
      >
        <template #default="{ row }">
          <el-tag
            v-if="row.deliveryPurpose"
            class="portal-status-chip"
            size="small"
            :type="row.deliveryPurpose === 'SIMULATION' ? 'warning' : 'primary'"
          >
            {{
              row.deliveryPurpose === 'SIMULATION'
                ? t('dataLabelClip.acceptExport.purposeSimulation')
                : t('dataLabelClip.acceptExport.purposePerception')
            }}
          </el-tag>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordPage.colProjectCodes')"
        align="center"
        min-width="140"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <span>{{ row.projectCodes || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordPage.colInstanceCodes')"
        align="center"
        min-width="160"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <span>{{ row.instanceCodes || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordPage.colInstanceStatuses')"
        align="center"
        min-width="110"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <span>{{ instanceStatusesText(row.instanceStatuses) || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordPage.colClipCount')"
        prop="clipCount"
        align="center"
        width="90"
      />
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordPage.colSuccessCount')"
        align="center"
        width="90"
      >
        <template #default="{ row }">
          <el-tag class="portal-status-chip" type="success" size="small">{{ row.successCount ?? 0 }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordPage.colFailedCount')"
        align="center"
        width="90"
      >
        <template #default="{ row }">
          <el-tag
            class="portal-status-chip"
            size="small"
            :type="(row.failedCount ?? 0) > 0 ? 'danger' : 'info'"
          >
            {{ row.failedCount ?? 0 }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordPage.colFrameCount')"
        prop="frameCount"
        align="center"
        width="110"
      >
        <template #default="{ row }">
          <span>{{ row.frameCount ?? 0 }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordPage.colCreateBy')"
        prop="createBy"
        align="center"
        width="120"
      >
        <template #default="{ row }">
          <span>{{ row.createBy || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordPage.colCreateTime')"
        align="center"
        min-width="160"
      >
        <template #default="{ row }">
          <span>{{ formatDate(row.createTime || '') }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryRecordPage.colOperation')"
        align="center"
        width="110"
        fixed="right"
      >
        <template #default="{ row }">
          <el-button link type="primary" @click="handleViewDetails(row)">
            {{ t('dataLabelClip.deliveryRecordPage.btnViewDetails') }}
          </el-button>
        </template>
      </el-table-column>
      <template #empty>
        <div class="py-40px">
          <el-empty :description="t('dataLabelClip.deliveryRecordPage.empty')" :image-size="80" />
        </div>
      </template>
    </el-table>
    <el-pagination
      v-model:current-page="pageNo"
      v-model:page-size="pageSize"
      :total="total"
      layout="total, prev, pager, next, jumper"
      class="mt-12px justify-end"
      @current-change="fetchRecords"
    />
  </AppDialog>

  <!-- 交付明细弹窗（某次交付的 Clip 明细） -->
  <AppDialog v-model="detailVisible" :title="detailTitle" width="1280px" top="6vh" destroy-on-close>
    <el-table :data="detailList" v-loading="detailLoading" border style="width: 100%">
      <el-table-column
        :label="t('dataLabelClip.deliveryDetail.colClipNo')"
        prop="clipNo"
        align="center"
        min-width="220"
        show-overflow-tooltip
      />
      <el-table-column
        :label="t('dataLabelClip.deliveryDetail.colProjectCode')"
        prop="projectCode"
        align="center"
        width="90"
      >
        <template #default="{ row }">
          <span>{{ row.projectCode || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryDetail.colBatchNo')"
        prop="batchNo"
        align="center"
        width="120"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <span>{{ row.batchNo || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryDetail.colDeliveryStatus')"
        align="center"
        width="100"
      >
        <template #default="{ row }">
          <el-tag
            v-if="row.deliveryStatus"
            class="portal-status-chip"
            size="small"
            :type="deliveryStatusTagType(row.deliveryStatus)"
          >
            {{ deliveryStatusText(row.deliveryStatus) }}
          </el-tag>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryDetail.colDeliveryDate')"
        align="center"
        width="110"
      >
        <template #default="{ row }">
          <el-tag v-if="row.deliveryDate" class="portal-status-chip" type="success" size="small">
            {{ row.deliveryDate }}
          </el-tag>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryDetail.colActualCount')"
        prop="actualCount"
        align="center"
        width="100"
      >
        <template #default="{ row }">
          <span>{{ row.actualCount ?? '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryDetail.colTags')"
        align="center"
        min-width="140"
      >
        <template #default="{ row }">
          <template v-if="row.tags && row.tags.length > 0">
            <el-tag
              v-for="tag in row.tags"
              :key="tag"
              class="portal-status-chip mr-4px"
              size="small"
              type="info"
            >
              {{ tag }}
            </el-tag>
          </template>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <!-- 地址语义映射：交付产物地址=push_addr（交付时生效的 clip.gt_path 快照，交付出去的真值数据）；
           推送地址=zip_addr（交付流水线推送后回调回填的产物 zip） -->
      <el-table-column
        :label="t('dataLabelClip.deliveryDetail.colZipAddr')"
        prop="pushAddr"
        align="center"
        min-width="200"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <span>{{ row.pushAddr || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryDetail.colPushAddr')"
        prop="zipAddr"
        align="center"
        min-width="200"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <span>{{ row.zipAddr || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryDetail.colErrorMsg')"
        prop="errorMsg"
        align="center"
        min-width="140"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <span>{{ row.errorMsg || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryDetail.colCreateBy')"
        prop="createBy"
        align="center"
        width="110"
      >
        <template #default="{ row }">
          <span>{{ row.createBy || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.deliveryDetail.colCreateTime')"
        align="center"
        width="170"
      >
        <template #default="{ row }">
          <span>{{ row.createTime ? formatDate(row.createTime) : '-' }}</span>
        </template>
      </el-table-column>
      <template #empty>
        <div class="py-40px">
          <el-empty :description="t('dataLabelClip.deliveryDetail.empty')" :image-size="80" />
        </div>
      </template>
    </el-table>
  </AppDialog>
</template>

<script lang="ts" setup>
import { formatDate } from '@/utils/formatTime'
import { getDeliveryRecordDetails, getDeliveryRecordPage } from '@/api/data-label/clip'
import type { ClipDeliveryRecordMasterRespVO, ClipDeliveryRecordRespVO } from '@/api/data-label/clip'
import * as ProjectApi from '@/api/data-label/project'
import type { ProjectRespVO } from '@/api/data-label/project'

defineOptions({ name: 'ClipDeliveryRecordModal' })

const { t } = useI18n()

/** 弹窗显示（v-model） */
const visible = computed({
  get: () => props.modelValue,
  set: (val: boolean) => emits('update:modelValue', val)
})

const props = defineProps<{
  /** v-model 控制弹窗显示 */
  modelValue: boolean
}>()

const emits = defineEmits<{
  (e: 'update:modelValue', val: boolean): void
}>()

// ====================== 主表（交付记录列表） ======================

const loading = ref(false)
const recordList = ref<ClipDeliveryRecordMasterRespVO[]>([])
const total = ref(0)
const pageNo = ref(1)
const pageSize = ref(10)
// 项目筛选（按交付明细项目筛选交付记录）
const filterProjectCode = ref<string | undefined>(undefined)
const projectOptions = ref<ProjectRespVO[]>([])

/** 弹窗打开时拉取首页数据 */
watch(
  () => props.modelValue,
  (val) => {
    if (val) {
      pageNo.value = 1
      void loadProjectOptions()
      fetchRecords()
    }
  }
)

/** 拉取交付记录主表分页 */
const fetchRecords = async () => {
  loading.value = true
  try {
    const res = await getDeliveryRecordPage(pageNo.value, pageSize.value, filterProjectCode.value || undefined)
    recordList.value = res.data?.list || []
    total.value = res.data?.total || 0
  } finally {
    loading.value = false
  }
}

/** 加载项目下拉选项（弹窗打开时，仅首次加载） */
const loadProjectOptions = async () => {
  if (projectOptions.value.length > 0) return
  try {
    const res = await ProjectApi.getProjectPage({ pageNo: 1, pageSize: 100 })
    projectOptions.value = res.data?.list || []
  } catch {
    /* ignore */
  }
}

/** 项目筛选变更：回到首页重新查询 */
const handleFilterQuery = () => {
  pageNo.value = 1
  fetchRecords()
}

// ====================== 明细（交付明细列表） ======================

const detailVisible = ref(false)
const detailLoading = ref(false)
const detailList = ref<ClipDeliveryRecordRespVO[]>([])
const detailTitle = ref('')

/** 查看某次交付的明细列表 */
const handleViewDetails = async (row: ClipDeliveryRecordMasterRespVO) => {
  detailTitle.value = `${t('dataLabelClip.deliveryDetail.title')} #${row.id}`
  detailVisible.value = true
  detailLoading.value = true
  detailList.value = []
  try {
    const res = await getDeliveryRecordDetails(row.id)
    detailList.value = res.data || []
  } finally {
    detailLoading.value = false
  }
}

// ====================== 交付状态展示 ======================

const deliveryStatusText = (status: string) => {
  if (status === 'SUCCESS') return t('dataLabelClip.deliveryStatusSuccess')
  if (status === 'FAILED') return t('dataLabelClip.deliveryStatusFailed')
  return t('dataLabelClip.deliveryStatusDelivering')
}

const deliveryStatusTagType = (status: string) => {
  if (status === 'SUCCESS') return 'success' as const
  if (status === 'FAILED') return 'danger' as const
  return 'warning' as const
}

// ====================== 流水线实例展示 ======================

/** 单个流水线实例状态文案（交付记录页状态文案；终态为库值 SUCCESS，非回调消息的 SUCCEEDED） */
const runLogStatusText = (status: string) => {
  if (status === 'PENDING') return t('dataLabelClip.deliveryRecordPage.statusPending')
  if (status === 'RUNNING') return t('dataLabelClip.deliveryRecordPage.statusRunning')
  if (status === 'SUCCESS') return t('dataLabelClip.deliveryRecordPage.statusSuccess')
  if (status === 'FAILED') return t('dataLabelClip.deliveryRecordPage.statusFailed')
  return status
}

/** 实例状态翻译（多实例逗号分隔逐个翻译，与实例编码同序；空段保留占位） */
const instanceStatusesText = (statuses?: string) => {
  if (!statuses) return ''
  return statuses
    .split(',')
    .map((status) => (status ? runLogStatusText(status) : ''))
    .join(',')
}
</script>
