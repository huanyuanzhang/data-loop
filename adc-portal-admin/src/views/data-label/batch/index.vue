<template>
  <!-- 搜索工作栏 -->
  <DataTablePage>
    <template #filter>
      <el-form
        :model="queryParams"
        ref="queryFormRef"
        :inline="true"
        label-width="100px"
      >
        <el-form-item
          :label="t('dataLabelBatch.searchPlaceholder.batchNo')"
          prop="batchNo"
        >
          <el-input
            v-model="queryParams.batchNo"
            :placeholder="t('dataLabelBatch.searchPlaceholder.batchNo')"
            clearable
            class="!w-220px"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item
          :label="t('dataLabelBatch.searchPlaceholder.taskId')"
          prop="taskId"
        >
          <el-input
            v-model.number="queryParams.taskId"
            :placeholder="t('dataLabelBatch.searchPlaceholder.taskId')"
            clearable
            type="number"
            class="!w-180px"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item
          :label="t('dataLabelBatch.searchPlaceholder.taskName')"
          prop="taskName"
        >
          <el-input
            v-model="queryParams.taskName"
            :placeholder="t('dataLabelBatch.searchPlaceholder.taskName')"
            clearable
            class="!w-180px"
          />
        </el-form-item>
        <el-form-item
          :label="t('dataLabelBatch.searchPlaceholder.requirement')"
          prop="requirementId"
        >
          <el-select
            v-model="queryParams.requirementId"
            :placeholder="t('dataLabelBatch.searchPlaceholder.requirement')"
            clearable
            class="!w-180px"
          >
            <el-option
              v-for="item in requirementList"
              :key="item.id"
              :label="item.name"
              :value="item.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item
          :label="t('dataLabelBatch.searchPlaceholder.project')"
          prop="projectCode"
        >
          <el-select
            v-model="queryParams.projectCode"
            :placeholder="t('dataLabelBatch.searchPlaceholder.project')"
            clearable
            class="!w-180px"
          >
            <el-option
              v-for="item in projectList"
              :key="item.id"
              :label="item.name"
              :value="item.code"
            />
          </el-select>
        </el-form-item>
        <el-form-item
          :label="t('dataLabelBatch.searchPlaceholder.status')"
          prop="status"
        >
          <el-select
            v-model="queryParams.status"
            :placeholder="t('dataLabelBatch.statusAll')"
            clearable
            class="!w-160px"
          >
            <el-option :label="t('dataLabelBatch.statusDraft')" value="DRAFT" />
            <el-option :label="t('dataLabelBatch.statusParsing')" value="PARSING" />
            <el-option :label="t('dataLabelBatch.statusParsed')" value="PARSED" />
            <el-option :label="t('dataLabelBatch.statusParseFailed')" value="PARSE_FAILED" />
            <el-option
              :label="t('dataLabelBatch.statusPartialSuccess')"
              value="PARTIAL_SUCCESS"
            />
            <el-option :label="t('dataLabelBatch.statusSent')" value="SENT" />
            <el-option :label="t('dataLabelBatch.statusCompleted')" value="COMPLETED" />
          </el-select>
        </el-form-item>
        <el-form-item
          :label="t('dataLabelBatch.searchPlaceholder.provider')"
          prop="providerName"
        >
          <el-input
            v-model="queryParams.providerName"
            :placeholder="t('dataLabelBatch.searchPlaceholder.provider')"
            clearable
            class="!w-180px"
          />
        </el-form-item>
        <el-form-item class="portal-filter-actions">
          <el-button type="primary" @click="handleQuery">
            <Icon icon="ep:search" class="mr-5px" />
            {{ t('dataLabelBatch.btnSearch') }}
          </el-button>
          <el-button @click="resetQuery">
            <Icon icon="ep:refresh" class="mr-5px" />
            {{ t('dataLabelBatch.btnReset') }}
          </el-button>
        </el-form-item>
      </el-form>
    </template>
    <template #toolbar>
      <div class="table-actions">
        <el-button type="primary" @click="openBatchDispatchDialog">
          {{ t('dataLabelBatch.btnBatchDispatchProvider')
          }}<template v-if="selectedBatchIds.length > 0"> ({{ selectedBatchIds.length }})</template>
        </el-button>
      </div>
    </template>
    <template #default="{ tableHeight }">
      <el-table
        :height="tableHeight"
        v-loading="loading"
        :data="list"
        style="width: 100%"
        border
        @selection-change="handleSelectionChange"
      >
        <el-table-column type="selection" width="55" />
        <el-table-column
          :label="t('dataLabelBatch.tableColumn.batchNo')"
          align="center"
          min-width="180"
          prop="batchNo"
        />
        <el-table-column
          :label="t('dataLabelBatch.tableColumn.taskId')"
          align="center"
          min-width="160"
          prop="taskId"
        >
          <template #default="{ row }">
            <el-button v-if="row.taskId" link type="primary" @click="goTaskList(row)">
              {{ row.taskId }}
            </el-button>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelBatch.tableColumn.taskName')"
          align="center"
          min-width="160"
          prop="taskName"
        >
          <template #default="{ row }">
            <el-button v-if="row.taskName" link type="primary" @click="goTaskList(row)">
              {{ row.taskName }}
            </el-button>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelBatch.tableColumn.requirementName')"
          align="center"
          min-width="140"
          prop="requirementName"
        />
        <el-table-column
          :label="t('dataLabelBatch.tableColumn.projectName')"
          align="center"
          min-width="140"
          prop="projectName"
        />
        <el-table-column
          :label="t('dataLabelBatch.tableColumn.datasetNo')"
          align="center"
          min-width="140"
          prop="datasetNo"
        />
        <el-table-column
          :label="t('dataLabelBatch.tableColumn.datasetVersion')"
          align="center"
          min-width="120"
          prop="datasetVersion"
        />
        <el-table-column
          :label="t('dataLabelBatch.tableColumn.status')"
          align="center"
          min-width="100"
        >
          <template #default="{ row }">
            <el-tag class="portal-status-chip" :type="batchStatusTagType(row.status)">{{
              batchStatusLabel(row.status)
            }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelBatch.tableColumn.providerName')"
          align="center"
          min-width="140"
          prop="providerName"
        >
          <template #default="{ row }">
            <span v-if="row.providerName">{{ row.providerName }}</span>
            <el-tag class="portal-status-chip" v-else type="info" size="small">{{ t('dataLabelBatch.unassigned') }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelBatch.tableColumn.clipCount')"
          align="center"
          min-width="100"
          prop="clipCount"
        />
        <el-table-column
          :label="t('dataLabelBatch.tableColumn.successClipCount')"
          align="center"
          min-width="110"
          prop="successClipCount"
        >
          <template #default="{ row }">
            <span v-if="row.successClipCount != null">{{ row.successClipCount }}</span>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelBatch.tableColumn.frameCount')"
          align="center"
          min-width="100"
          prop="frameCount"
        >
          <template #default="{ row }">
            <span v-if="row.frameCount">{{ row.frameCount }}</span>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelBatch.tableColumn.labelFrameCount')"
          align="center"
          min-width="100"
          prop="labelFrameCount"
        >
          <template #default="{ row }">
            <span v-if="row.labelFrameCount">{{ row.labelFrameCount }}</span>
            <span v-else class="text-[var(--app-color-text-tertiary)]">-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelBatch.tableColumn.labelJsonUrl')"
          align="center"
          min-width="140"
        >
          <template #default="{ row }">
            <template v-if="row.labelJsonUrl">
              <el-button link type="primary" @click="openLabelJsonDialog(row)">
                {{ t('dataLabelBatch.btnPreviewJson') }}
              </el-button>
              <el-link
                :href="row.labelJsonUrl"
                target="_blank"
                type="primary"
                style="margin-left: var(--app-space-8)"
              >
                {{ t('dataLabelBatch.btnDownloadJson') }}
              </el-link>
            </template>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelBatch.tableColumn.createBy')"
          align="center"
          min-width="100"
          prop="createBy"
        >
          <template #default="{ row }">
            {{ getUserNickname(row.createBy) || '-' }}
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelBatch.tableColumn.createTime')"
          align="center"
          min-width="160"
        >
          <template #default="{ row }">
            <span>{{ formatDate(row.createTime) }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelBatch.tableColumn.action')"
          align="center"
          min-width="280"
          fixed="right"
        >
          <template #default="{ row }">
            <el-button link type="primary" @click="goToClipList(row)">
              {{ t('dataLabelBatch.btnClipList') }}
            </el-button>
            <el-button
              v-if="row.status === 'DRAFT'"
              link
              type="primary"
              @click="openDispatchDialog(row)"
            >
              {{ t('dataLabelBatch.btnDispatchProvider') }}
            </el-button>
            <el-button
              v-if="row.status === 'PARSE_FAILED' || row.status === 'PARTIAL_SUCCESS'"
              link
              type="warning"
              @click="handleRerunFailed(row)"
            >
              {{ t('dataLabelBatch.btnRerunFailed') }}
            </el-button>
            <el-button link type="success" @click="openRunsDialog(row)">
              {{ t('dataLabelBatch.btnRunRecords') }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </template>
    <template #pagination>
      <Pagination
        :total="total"
        v-model:page="queryParams.pageNo"
        v-model:limit="queryParams.pageSize"
        :page-sizes="[10, 20, 50, 100, 200, 500]"
        @pagination="getList"
      />
    </template>
  </DataTablePage>

  <!-- 单个配置供应商弹窗 -->
  <AppDialog
    v-model="dispatchDialogVisible"
    :title="t('dataLabelBatch.dispatchDialog.title')"
    width="500px"
    :loading="(dispatchLoading)">
    <el-form :model="dispatchForm" :rules="dispatchRules" ref="dispatchFormRef" label-width="100px">
      <el-form-item :label="t('dataLabelBatch.dispatchDialog.batchId')">
        <span>{{ dispatchForm.batchId }}</span>
      </el-form-item>
      <el-form-item :label="t('dataLabelBatch.dispatchDialog.providerId')" prop="providerCode">
        <el-select
          v-model="dispatchForm.providerCode"
          :placeholder="t('dataLabelBatch.dispatchDialog.selectProvider')"
          class="w-full"
        >
          <el-option
            v-for="item in providerList"
            :key="item.code"
            :label="item.name"
            :value="item.code"
          />
        </el-select>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="(dispatchLoading)" @click="dispatchDialogVisible = false">{{
        t('dataLabelBatch.dispatchDialog.btnCancel')
      }}</el-button>
      <el-button :disabled="(dispatchLoading)" type="primary" :loading="dispatchLoading" @click="handleDispatch">{{
        t('dataLabelBatch.dispatchDialog.btnConfirm')
      }}</el-button>
    </template>
  </AppDialog>

  <!-- 送标 JSON 预览弹窗 -->
  <AppDialog
    v-model="labelJsonDialogVisible"
    :title="t('dataLabelBatch.labelJsonDialog.title')"
    width="900px"
  >
    <div v-loading="labelJsonLoading" style="max-height: 560px; overflow: auto">
      <pre
        v-if="labelJsonContent"
        style="
          margin: 0;
          font-size: var(--app-font-size-sm);
          line-height: var(--app-line-height);
          white-space: pre-wrap;
          word-break: break-all;
        "
      >{{ labelJsonContent }}</pre
      >
    </div>
  </AppDialog>

  <!-- 流水线运行记录弹窗 -->
  <AppDialog
    v-model="runsDialogVisible"
    :title="`${t('dataLabelBatch.runRecordsDialog.title')} - ${runsBatchNo}`"
    width="900px"
    destroy-on-close
  >
    <el-table :data="pipelineRuns" v-loading="runsLoading" border>
      <el-table-column :label="'#'" align="center" prop="id" width="70" />
      <el-table-column
        :label="t('dataLabelBatch.runRecordsDialog.pipelineId')"
        align="center"
        prop="pipelineId"
        min-width="140"
        show-overflow-tooltip
      />
      <el-table-column
        :label="t('dataLabelBatch.runRecordsDialog.businessType')"
        align="center"
        prop="businessType"
        width="110"
      >
        <template #default="{ row }">
          <el-tag
            class="portal-status-chip"
            :type="row.businessType === 'BATCH_DELIVERY' ? 'warning' : 'primary'"
            size="small"
          >
            {{ businessTypeLabel(row.businessType) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelBatch.runRecordsDialog.instanceCode')"
        align="center"
        prop="instanceCode"
        min-width="160"
        show-overflow-tooltip
      />
      <el-table-column
        :label="t('dataLabelBatch.runRecordsDialog.triggerType')"
        align="center"
        prop="type"
        width="90"
      >
        <template #default="{ row }">
          <el-tag class="portal-status-chip" :type="row.type === 'MANUAL' ? 'warning' : 'info'" size="small">
            {{
              row.type === 'MANUAL'
                ? t('dataLabelBatch.runRecordsDialog.triggerManual')
                : t('dataLabelBatch.runRecordsDialog.triggerAuto')
            }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelBatch.runRecordsDialog.status')"
        align="center"
        prop="status"
        width="100"
      >
        <template #default="{ row }">
          <el-tag class="portal-status-chip" :type="runStatusTagType(row.status)">{{ runStatusLabel(row.status) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelBatch.runRecordsDialog.errorMessage')"
        align="center"
        prop="errorMessage"
        min-width="180"
        show-overflow-tooltip
      >
        <template #default="{ row }">{{ row.errorMessage || '-' }}</template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelBatch.runRecordsDialog.createTime')"
        align="center"
        width="170"
      >
        <template #default="{ row }">
          <span>{{ formatDate(row.createTime) }}</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('dataLabelBatch.runRecordsDialog.updateTime')"
        align="center"
        width="170"
      >
        <template #default="{ row }">
          <span>{{ formatDate(row.updateTime) }}</span>
        </template>
      </el-table-column>
      <template #empty>
        <div class="py-40px">
          <el-empty :description="t('dataLabelBatch.runRecordsDialog.empty')" :image-size="80" />
        </div>
      </template>
    </el-table>
    <template #footer>
      <el-button @click="runsDialogVisible = false">{{
        t('dataLabelBatch.runRecordsDialog.btnClose')
      }}</el-button>
    </template>
  </AppDialog>

  <!-- 批量配置供应商弹窗 -->
  <AppDialog
    v-model="batchDispatchDialogVisible"
    :title="t('dataLabelBatch.batchDispatchDialog.title')"
    width="500px"
    :loading="(batchDispatchLoading)">
    <el-form
      :model="batchDispatchForm"
      :rules="batchDispatchRules"
      ref="batchDispatchFormRef"
      label-width="100px"
    >
      <el-form-item :label="t('dataLabelBatch.batchDispatchDialog.batchCount')">
        <span
        >{{ selectedBatchIds.length }}
          {{ t('dataLabelBatch.batchDispatchDialog.batchUnit') }}</span
        >
      </el-form-item>
      <el-form-item :label="t('dataLabelBatch.batchDispatchDialog.providerId')" prop="providerCode">
        <el-select
          v-model="batchDispatchForm.providerCode"
          :placeholder="t('dataLabelBatch.batchDispatchDialog.selectProvider')"
          class="w-full"
        >
          <el-option
            v-for="item in providerList"
            :key="item.code"
            :label="item.name"
            :value="item.code"
          />
        </el-select>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="(batchDispatchLoading)" @click="batchDispatchDialogVisible = false">{{
        t('dataLabelBatch.batchDispatchDialog.btnCancel')
      }}</el-button>
      <el-button :disabled="(batchDispatchLoading)" type="primary" :loading="batchDispatchLoading" @click="handleBatchDispatch">{{
        t('dataLabelBatch.batchDispatchDialog.btnConfirm')
      }}</el-button>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import DataTablePage from '@/components/DataTablePage/index.vue'
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
import { reactive, ref, onMounted, onActivated } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { FormInstance, FormRules } from 'element-plus'
import * as BatchApi from '@/api/data-label/batch'
import type { BatchRespVO } from '@/api/data-label/batch'
import * as RequirementApi from '@/api/data-label/requirement'
import type { RequirementRespVO } from '@/api/data-label/requirement'
import * as ProjectApi from '@/api/data-label/project'
import type { ProjectRespVO } from '@/api/data-label/project'
import * as ProviderApi from '@/api/data-label/provider'
import type { ProviderRespVO } from '@/api/data-label/provider'
import { formatDate } from '@/utils/formatTime'
import { useUserNickname } from '@/hooks/web/useUserNickname'

defineOptions({ name: 'DataLabelBatchList' })

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const message = useMessage()
const { getUserNickname, loadUserNicknameMap } = useUserNickname()

const loading = ref(true)
const total = ref(0)
const list = ref<BatchRespVO[]>([])
const requirementList = ref<RequirementRespVO[]>([])
const projectList = ref<ProjectRespVO[]>([])
const providerList = ref<ProviderRespVO[]>([])
const selectedBatchIds = ref<number[]>([])

const queryParams = reactive<BatchApi.BatchPageReqVO>({
  pageNo: 1,
  pageSize: 10,
  batchNo: '',
  taskId: undefined,
  taskName: '',
  projectCode: undefined,
  requirementId: undefined,
  providerCode: undefined,
  providerName: '',
  status: ''
})
const queryFormRef = ref<FormInstance>()

// 单个配置供应商弹窗
const dispatchDialogVisible = ref(false)
const dispatchLoading = ref(false)
const dispatchFormRef = ref<FormInstance>()
const dispatchForm = reactive({
  batchId: 0,
  providerCode: undefined as string | undefined
})
const dispatchRules: FormRules = {
  providerCode: [{ required: true, message: '请选择供应商', trigger: 'change' }]
}

// 批量配置供应商弹窗
const batchDispatchDialogVisible = ref(false)
const batchDispatchLoading = ref(false)
const batchDispatchFormRef = ref<FormInstance>()
const batchDispatchForm = reactive({
  providerCode: undefined as string | undefined
})
const batchDispatchRules: FormRules = {
  providerCode: [{ required: true, message: '请选择供应商', trigger: 'change' }]
}

// 送标 JSON 预览弹窗
const labelJsonDialogVisible = ref(false)
const labelJsonLoading = ref(false)
const labelJsonContent = ref('')

// 流水线运行记录弹窗
const runsDialogVisible = ref(false)
const runsLoading = ref(false)
const runsBatchNo = ref('')
const pipelineRuns = ref<BatchApi.PipelineRunLogRespVO[]>([])

/** 跳转任务列表（按任务名称预填筛选；任务列表无 ID 筛选） */
const goTaskList = (row: BatchRespVO) => {
  router.push({
    path: '/data-labeling/taskManage',
    query: row.taskName ? { name: row.taskName } : {}
  })
}

/** 打开流水线运行记录弹窗（businessNo 即批次编号） */
const openRunsDialog = async (row: BatchRespVO) => {
  runsBatchNo.value = row.batchNo || ''
  runsDialogVisible.value = true
  runsLoading.value = true
  try {
    const res = await BatchApi.getPipelineRunLogs(row.batchNo || '')
    pipelineRuns.value = res.data || []
  } finally {
    runsLoading.value = false
  }
}

/** 流水线运行状态 Tag 类型 */
const runStatusTagType = (
  status: string
): 'primary' | 'success' | 'warning' | 'info' | 'danger' => {
  const map: Record<string, 'primary' | 'success' | 'warning' | 'info' | 'danger'> = {
    PENDING: 'info',
    RUNNING: 'primary',
    SUCCESS: 'success',
    FAILED: 'danger'
  }
  return map[status] || 'info'
}

/** 流水线运行业务类型文本 */
const businessTypeLabel = (businessType?: string) => {
  const map: Record<string, string> = {
    BATCH_SEND: t('dataLabelBatch.runRecordsDialog.businessTypeBatchSend'),
    BATCH_DELIVERY: t('dataLabelBatch.runRecordsDialog.businessTypeBatchDelivery')
  }
  return map[businessType || ''] || businessType || '-'
}

/** 流水线运行状态文本 */
const runStatusLabel = (status: string) => {
  const map: Record<string, string> = {
    PENDING: t('dataLabelBatch.runRecordsDialog.statusPending'),
    RUNNING: t('dataLabelBatch.runRecordsDialog.statusRunning'),
    SUCCESS: t('dataLabelBatch.runRecordsDialog.statusSuccess'),
    FAILED: t('dataLabelBatch.runRecordsDialog.statusFailed')
  }
  return map[status] || status
}

/** 打开送标 JSON 预览弹窗（拉取 JSON 并格式化展示） */
const openLabelJsonDialog = async (row: BatchRespVO) => {
  labelJsonDialogVisible.value = true
  labelJsonLoading.value = true
  labelJsonContent.value = ''
  try {
    const res = await fetch(row.labelJsonUrl!)
    const text = await res.text()
    try {
      labelJsonContent.value = JSON.stringify(JSON.parse(text), null, 2)
    } catch {
      // 非 JSON 内容原样展示
      labelJsonContent.value = text
    }
  } catch (e) {
    labelJsonContent.value = t('dataLabelBatch.labelJsonDialog.loadFailed')
  } finally {
    labelJsonLoading.value = false
  }
}

/** 批次状态 Tag 类型 */
const batchStatusTagType = (
  status: string
): 'primary' | 'success' | 'warning' | 'info' | 'danger' => {
  const map: Record<string, 'primary' | 'success' | 'warning' | 'info' | 'danger'> = {
    DRAFT: 'info',
    PARSING: 'primary',
    PARSED: 'success',
    PARSE_FAILED: 'danger',
    PARTIAL_SUCCESS: 'warning',
    SENT: 'warning',
    COMPLETED: 'success'
  }
  return map[status] || 'info'
}

/** 批次状态文本 */
const batchStatusLabel = (status: string) => {
  const map: Record<string, string> = {
    DRAFT: t('dataLabelBatch.statusDraft'),
    PARSING: t('dataLabelBatch.statusParsing'),
    PARSED: t('dataLabelBatch.statusParsed'),
    PARSE_FAILED: t('dataLabelBatch.statusParseFailed'),
    PARTIAL_SUCCESS: t('dataLabelBatch.statusPartialSuccess'),
    SENT: t('dataLabelBatch.statusSent'),
    COMPLETED: t('dataLabelBatch.statusCompleted')
  }
  return map[status] || status
}

/** 查询列表 */
const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, {
  onRestore: () => {
    void getList()
  }
})

const getList = async () => {
  syncTableToUrl()
  loading.value = true
  try {
    const res = await BatchApi.getBatchPage(queryParams)
    list.value = res.data?.list || []
    total.value = res.data?.total || 0
  } finally {
    loading.value = false
  }
}

/** 加载需求列表 */
const loadRequirementList = async () => {
  try {
    const res = await RequirementApi.getRequirementPage({
      pageNo: 1,
      pageSize: 100,
      status: 'RUNNING'
    })
    requirementList.value = res.data?.list || []
  } catch {
    /* ignore */
  }
}

/** 加载项目列表 */
const loadProjectList = async () => {
  try {
    const res = await ProjectApi.getProjectPage({ pageNo: 1, pageSize: 100 })
    projectList.value = res.data?.list || []
  } catch {
    /* ignore */
  }
}

/** 加载供应商列表 */
const loadProviderList = async () => {
  try {
    const res = await ProviderApi.getProviderPage({ pageNo: 1, pageSize: 100 })
    providerList.value = res.data?.list || []
  } catch {
    /* ignore */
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
  // 清除 taskId 筛选（从 URL 进入的预填值也会被清空）
  queryParams.batchNo = ''
  queryParams.taskId = undefined
  queryParams.taskName = ''
  queryParams.projectCode = undefined
  queryParams.requirementId = undefined
  queryParams.providerCode = undefined
  queryParams.providerName = ''
  queryParams.status = ''
  handleQuery()
}

/** 从路由参数获取 taskId */
const initFromRoute = () => {
  const taskId = route.query.taskId
  if (taskId) {
    queryParams.taskId = Number(taskId)
  }
}

/** 表格选择变化 */
const handleSelectionChange = (selection: BatchRespVO[]) => {
  selectedBatchIds.value = selection.map((item) => item.id)
}

/** 打开单个配置供应商弹窗 */
const openDispatchDialog = (row: BatchRespVO) => {
  dispatchForm.batchId = row.id
  dispatchForm.providerCode = row.providerCode
  dispatchDialogVisible.value = true
}

/** 跳转到 Clip 列表 */
const goToClipList = (row: BatchRespVO) => {
  router.push({ path: '/data-labeling/taskManage/clip', query: { batchNo: row.batchNo } })
}

/** 批次重跑（仅重跑解析失败的 Clip） */
const handleRerunFailed = async (row: BatchRespVO) => {
  await message.confirm(t('dataLabelBatch.rerunFailedConfirm', { batchNo: row.batchNo }))
  await BatchApi.rerunBatchFailed(row.batchNo || '')
  message.success(t('dataLabelBatch.rerunFailedSuccess'))
  getList()
}

/** 提交单个配置供应商 */
const handleDispatch = async () => {
  if (!dispatchFormRef.value) return
  await dispatchFormRef.value.validate()
  dispatchLoading.value = true
  try {
    await BatchApi.dispatchSupplier({
      batchId: dispatchForm.batchId,
      providerCode: dispatchForm.providerCode!
    })
    message.success(t('dataLabelBatch.dispatchDialog.dispatchSuccess'))
    dispatchDialogVisible.value = false
    getList()
  } finally {
    dispatchLoading.value = false
  }
}

/** 打开批量配置供应商弹窗 */
const openBatchDispatchDialog = () => {
  if (selectedBatchIds.value.length === 0) {
    message.warning(t('dataLabelBatch.batchDispatchDialog.noSelection'))
    return
  }
  batchDispatchForm.providerCode = undefined
  batchDispatchDialogVisible.value = true
}

/** 提交批量配置供应商 */
const handleBatchDispatch = async () => {
  if (!batchDispatchFormRef.value) return
  await batchDispatchFormRef.value.validate()
  batchDispatchLoading.value = true
  try {
    await BatchApi.batchDispatchProvider({
      batchIds: selectedBatchIds.value,
      providerCode: batchDispatchForm.providerCode!
    })
    message.success(t('dataLabelBatch.batchDispatchDialog.dispatchSuccess'))
    batchDispatchDialogVisible.value = false
    getList()
  } finally {
    batchDispatchLoading.value = false
  }
}

onMounted(() => {
  initFromRoute()
  loadRequirementList()
  loadProjectList()
  loadProviderList()
  getList()
  loadUserNicknameMap()
})

onActivated(() => {
  initFromRoute()
  getList()
})
</script>
