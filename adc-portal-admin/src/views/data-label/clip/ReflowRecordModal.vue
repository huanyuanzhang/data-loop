<template>
  <!-- GT 回流记录主表弹窗（操作级，一次回流接口调用一条） -->
  <AppDialog
    v-model="visible"
    :title="t('dataLabelClip.reflowRecordPage.title')"
    width="1080px"
    top="8vh"
    destroy-on-close
  >
    <el-table :data="recordList" v-loading="loading" border style="width: 100%">
      <el-table-column :label="t('dataLabelClip.reflowRecordPage.colId')" prop="id" align="center" width="80" />
      <el-table-column
        :label="t('dataLabelClip.reflowRecordPage.colProvider')"
        prop="providerCode"
        align="center"
        min-width="120"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <span>{{ row.providerCode || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.reflowRecordPage.colProjectCodes')"
        prop="projectCodes"
        align="center"
        width="130"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <span>{{ row.projectCodes || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.reflowRecordPage.colGroupCount')"
        prop="groupCount"
        align="center"
        width="100"
      >
        <template #default="{ row }">
          <span>{{ row.groupCount ?? 0 }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.reflowRecordPage.colClipCount')"
        prop="clipCount"
        align="center"
        width="100"
      >
        <template #default="{ row }">
          <span>{{ row.clipCount ?? 0 }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.reflowRecordPage.colCreateBy')"
        prop="createBy"
        align="center"
        width="110"
      >
        <template #default="{ row }">
          <span>{{ row.createBy || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.reflowRecordPage.colCreateTime')"
        align="center"
        width="170"
      >
        <template #default="{ row }">
          <span>{{ row.createTime ? formatDate(row.createTime) : '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.reflowRecordPage.colOperation')"
        align="center"
        width="170"
        fixed="right"
      >
        <template #default="{ row }">
          <el-button link type="primary" @click="handleViewDetails(row)">
            {{ t('dataLabelClip.reflowRecordPage.btnViewDetails') }}
          </el-button>
          <el-button link type="primary" @click="handleViewParams(row)">
            {{ t('dataLabelClip.reflowRecordPage.btnViewParams') }}
          </el-button>
        </template>
      </el-table-column>
      <template #empty>
        <div class="py-40px">
          <el-empty :description="t('dataLabelClip.reflowRecordPage.empty')" :image-size="80" />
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

  <!-- 请求参数查看弹窗（JSON 格式化展示，便于回溯） -->
  <AppDialog v-model="paramsVisible" :title="paramsTitle" width="860px" top="6vh" destroy-on-close>
    <div class="mb-8px flex justify-end">
      <el-button size="small" @click="copyParams">
        {{ t('dataLabelClip.reflowRecordPage.btnCopy') }}
      </el-button>
    </div>
    <pre
      class="max-h-60vh overflow-auto rounded-4px bg-[var(--app-color-fill-secondary)] p-12px text-12px leading-20px whitespace-pre-wrap break-all"
    >{{ paramsFormatted }}</pre
    >
  </AppDialog>

  <!-- 回流明细弹窗（data_label_clip_gt 按 reflow_record_id 关联） -->
  <AppDialog
    v-model="detailsVisible"
    :title="detailsTitle"
    width="1080px"
    top="8vh"
    destroy-on-close
  >
    <el-table :data="detailList" v-loading="detailsLoading" border style="width: 100%">
      <el-table-column
        :label="t('dataLabelClip.reflowRecordPage.colClipNo')"
        prop="clipNo"
        min-width="200"
        show-overflow-tooltip
      />
      <el-table-column
        :label="t('dataLabelClip.reflowRecordPage.colBatchNo')"
        prop="batchNo"
        align="center"
        width="130"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <span>{{ row.batchNo || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.reflowRecordPage.colProjectCode')"
        prop="projectCode"
        align="center"
        width="110"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <span>{{ row.projectCode || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.reflowRecordPage.colTaskId')"
        prop="taskId"
        align="center"
        width="110"
      >
        <template #default="{ row }">
          <span>{{ row.taskId ?? '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.reflowRecordPage.colGtPath')"
        prop="gtPath"
        min-width="180"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          <span>{{ row.gtPath || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.reflowRecordPage.colGtVersion')"
        prop="gtVersion"
        align="center"
        width="90"
      >
        <template #default="{ row }">
          <span>{{ row.gtVersion || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelClip.reflowRecordPage.colCreateTime')"
        align="center"
        width="170"
      >
        <template #default="{ row }">
          <span>{{ row.createTime ? formatDate(row.createTime) : '-' }}</span>
        </template>
      </el-table-column>
      <template #empty>
        <div class="py-40px">
          <el-empty :description="t('dataLabelClip.reflowRecordPage.detailEmpty')" :image-size="80" />
        </div>
      </template>
    </el-table>
    <el-pagination
      v-model:current-page="detailPageNo"
      v-model:page-size="detailPageSize"
      :total="detailTotal"
      layout="total, prev, pager, next, jumper"
      class="mt-12px justify-end"
      @current-change="fetchDetails"
    />
  </AppDialog>
</template>

<script lang="ts" setup>
import { formatDate } from '@/utils/formatTime'
import { getReflowRecordDetails, getReflowRecordPage } from '@/api/data-label/clip'
import type { ReflowRecordDetailRespVO, ReflowRecordRespVO } from '@/api/data-label/clip'

defineOptions({ name: 'ClipReflowRecordModal' })

const { t } = useI18n()
const message = useMessage()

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

// ====================== 主表（回流记录列表） ======================

const loading = ref(false)
const recordList = ref<ReflowRecordRespVO[]>([])
const total = ref(0)
const pageNo = ref(1)
const pageSize = ref(10)

/** 弹窗打开时拉取首页数据 */
watch(
  () => props.modelValue,
  (val) => {
    if (val) {
      pageNo.value = 1
      fetchRecords()
    }
  }
)

/** 拉取回流记录主表分页 */
const fetchRecords = async () => {
  loading.value = true
  try {
    const res = await getReflowRecordPage(pageNo.value, pageSize.value)
    recordList.value = res.data?.list || []
    total.value = res.data?.total || 0
  } finally {
    loading.value = false
  }
}

// ====================== 请求参数查看（JSON 格式化 + 复制） ======================

const paramsVisible = ref(false)
const paramsTitle = ref('')
const paramsRaw = ref('')

/** 格式化请求参数 JSON（解析失败时原文展示） */
const paramsFormatted = computed(() => {
  if (!paramsRaw.value) return '-'
  try {
    return JSON.stringify(JSON.parse(paramsRaw.value), null, 2)
  } catch {
    return paramsRaw.value
  }
})

/** 查看某次回流的请求参数 */
const handleViewParams = (row: ReflowRecordRespVO) => {
  paramsTitle.value = `${t('dataLabelClip.reflowRecordPage.paramsTitle')} #${row.id}`
  paramsRaw.value = row.requestParams || ''
  paramsVisible.value = true
}

/** 复制请求参数到剪贴板 */
const copyParams = async () => {
  try {
    await navigator.clipboard.writeText(paramsFormatted.value)
    message.success(t('dataLabelClip.reflowRecordPage.copySuccess'))
  } catch {
    /* ignore */
  }
}

// ====================== 回流明细（data_label_clip_gt，reflow_record_id 关联） ======================

const detailsVisible = ref(false)
const detailsTitle = ref('')
const detailsLoading = ref(false)
const detailList = ref<ReflowRecordDetailRespVO[]>([])
const detailTotal = ref(0)
const detailPageNo = ref(1)
const detailPageSize = ref(10)
const currentRecordId = ref<number | null>(null)

/** 查看某次回流的明细列表 */
const handleViewDetails = (row: ReflowRecordRespVO) => {
  currentRecordId.value = row.id
  detailsTitle.value = `${t('dataLabelClip.reflowRecordPage.detailTitle')} #${row.id}`
  detailPageNo.value = 1
  detailsVisible.value = true
  fetchDetails()
}

/** 分页拉取回流明细 */
const fetchDetails = async () => {
  if (currentRecordId.value == null) return
  detailsLoading.value = true
  try {
    const res = await getReflowRecordDetails(currentRecordId.value, detailPageNo.value, detailPageSize.value)
    detailList.value = res.data?.list || []
    detailTotal.value = res.data?.total || 0
  } finally {
    detailsLoading.value = false
  }
}
</script>
