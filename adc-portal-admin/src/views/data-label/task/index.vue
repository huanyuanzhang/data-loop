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
          :label="t('dataLabelTask.tableColumn.name')"
          prop="name"
        >
          <el-input
            v-model="queryParams.name"
            :placeholder="t('dataLabelTask.searchPlaceholder.name')"
            clearable
            class="!w-240px"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item
          :label="t('dataLabelTask.tableColumn.status')"
          prop="status"
        >
          <el-select
            v-model="queryParams.status"
            :placeholder="t('dataLabelTask.statusAll')"
            clearable
            class="!w-160px"
          >
            <el-option :label="t('dataLabelTask.statusDraft')" value="DRAFT" />
            <el-option :label="t('dataLabelTask.statusRunning')" value="RUNNING" />
            <el-option :label="t('dataLabelTask.statusCompleted')" value="COMPLETED" />
          </el-select>
        </el-form-item>
        <el-form-item
          :label="t('dataLabelTask.tableColumn.requirementName')"
          prop="requirementId"
        >
          <el-select
            v-model="queryParams.requirementId"
            :placeholder="t('dataLabelTask.searchPlaceholder.requirement')"
            clearable
            filterable
            class="!w-200px"
          >
            <el-option v-for="r in requirementList" :key="r.id" :label="r.name" :value="r.id" />
          </el-select>
        </el-form-item>
        <el-form-item
          :label="t('dataLabelTask.tableColumn.projectName')"
          prop="projectCode"
        >
          <el-select
            v-model="queryParams.projectCode"
            :placeholder="t('dataLabelTask.searchPlaceholder.project')"
            clearable
            filterable
            class="!w-200px"
          >
            <el-option v-for="p in projectList" :key="p.id" :label="p.name" :value="p.code" />
          </el-select>
        </el-form-item>
        <el-form-item class="portal-filter-actions">
          <el-button type="primary" @click="handleQuery">
            <Icon icon="ep:search" class="mr-5px" />
            {{ t('dataLabelTask.btnSearch') }}
          </el-button>
          <el-button @click="resetQuery">
            <Icon icon="ep:refresh" class="mr-5px" />
            {{ t('dataLabelTask.btnReset') }}
          </el-button>
        </el-form-item>
      </el-form>
    </template>
    <template #toolbar>
      <div class="table-actions">
        <el-button type="primary" plain @click="taskDialogRef?.openCreate()">
          <Icon icon="ep:plus" class="mr-5px" />
          {{ t('dataLabelTask.btnCreate') }}
        </el-button>
      </div>
    </template>
    <template #default="{ tableHeight }">
      <el-table :height="tableHeight" v-loading="loading" :data="list" style="width: 100%" border>
        <el-table-column
          :label="t('dataLabelTask.tableColumn.id')"
          align="center"
          min-width="140"
          prop="id"
        />
        <el-table-column
          :label="t('dataLabelTask.tableColumn.name')"
          align="center"
          min-width="180"
          prop="name"
        />
        <el-table-column
          :label="t('dataLabelTask.tableColumn.requirementName')"
          align="center"
          min-width="150"
        >
          <template #default="{ row }">
            <span>{{ row.requirementName || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelTask.tableColumn.projectName')"
          align="center"
          min-width="150"
        >
          <template #default="{ row }">
            <span>{{ row.projectName || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelTask.tableColumn.status')"
          align="center"
          min-width="100"
        >
          <template #default="{ row }">
            <el-tag class="portal-status-chip" :type="statusTagType(row.status)">{{ statusLabel(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelTask.tableColumn.labelType')"
          align="center"
          min-width="100"
        >
          <template #default="{ row }">
            <el-tag class="portal-status-chip" :type="labelTypeTagType(row.labelType)">
              {{ labelTypeLabel(row.labelType) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelTask.tableColumn.startTime')"
          align="center"
          min-width="160"
        >
          <template #default="{ row }">
            <span>{{ row.startTime || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelTask.tableColumn.endTime')"
          align="center"
          min-width="160"
        >
          <template #default="{ row }">
            <span>{{ row.endTime || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelTask.tableColumn.createBy')"
          align="center"
          min-width="100"
          prop="createBy"
        >
          <template #default="{ row }">
            {{ getUserNickname(row.createBy) || '-' }}
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelTask.tableColumn.createTime')"
          align="center"
          min-width="160"
        >
          <template #default="{ row }">
            <span>{{ formatDate(row.createTime) }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelTask.tableColumn.updateBy')"
          align="center"
          min-width="100"
          prop="updateBy"
        >
          <template #default="{ row }">
            {{ getUserNickname(row.updateBy) || '-' }}
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelTask.tableColumn.updateTime')"
          align="center"
          min-width="160"
        >
          <template #default="{ row }">
            <span>{{ formatDate(row.updateTime) }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('dataLabelTask.tableColumn.action')"
          align="center"
          min-width="300"
          fixed="right"
        >
          <template #default="{ row }">
            <el-button link type="primary" @click="taskDialogRef?.openEdit(row)">
              {{ t('dataLabelTask.btnEdit') }}
            </el-button>
            <el-button link type="info" @click="goToBatchList(row)">
              {{ t('dataLabelTask.btnBatchList') }}
            </el-button>
            <el-button
              v-if="row.status === 'DRAFT'"
              link
              type="success"
              @click="openSubmitDialog(row)"
            >
              {{ t('dataLabelTask.btnSubmit') }}
            </el-button>
            <el-button
              v-if="row.status === 'RUNNING'"
              link
              type="success"
              @click="openAppendDialog(row)"
            >
              {{ t('dataLabelTask.btnAppend') }}
            </el-button>
            <el-button
              v-if="row.status === 'RUNNING'"
              link
              type="warning"
              @click="handleComplete(row)"
            >
              {{ t('dataLabelTask.btnComplete') }}
            </el-button>
            <el-button v-if="row.status === 'DRAFT'" link type="danger" @click="handleDelete(row)">
              {{ t('dataLabelTask.btnDelete') }}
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
        @pagination="getList"
      />
    </template>
  </DataTablePage>

  <!-- 创建/编辑任务弹窗（公共组件：数据集列表/版本入口也复用） -->
  <CreateTaskDialog ref="taskDialogRef" @success="getList" />

  <!-- 提交任务弹窗 -->
  <AppDialog
    v-model="submitDialogVisible"
    :title="t('dataLabelTask.submitDialog.title')"
    width="600px"
    destroy-on-close
    :loading="(submitTaskLoading)">
    <el-form ref="submitFormRef" :model="submitForm" :rules="submitFormRules" label-width="120px">
      <el-form-item :label="t('dataLabelTask.submitDialog.supplierId')" prop="providerCode">
        <el-select
          v-model="submitForm.providerCode"
          :placeholder="t('dataLabelTask.submitDialog.selectSupplier')"
          clearable
          filterable
          style="width: 100%"
        >
          <el-option v-for="p in providerList" :key="p.code" :label="p.name" :value="p.code" />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('dataLabelTask.submitDialog.datasetNo')" prop="datasetNo">
        <el-select
          v-model="submitForm.datasetNo"
          :placeholder="t('dataLabelTask.submitDialog.datasetNo')"
          filterable
          :loading="datasetLoading"
          :popper-class="datasetPopperClass"
          style="width: 100%"
          @change="handleSubmitDatasetChange"
          @visible-change="handleDatasetVisible"
        >
          <el-option
            v-for="d in datasetList"
            :key="d.id"
            :label="datasetOptionLabel(d)"
            :value="d.datasetNo"
          />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('dataLabelTask.submitDialog.datasetVersion')" prop="datasetVersion">
        <el-select
          v-model="submitForm.datasetVersion"
          :placeholder="t('dataLabelTask.submitDialog.datasetVersion')"
          :loading="datasetVersionLoading"
          filterable
          style="width: 100%"
        >
          <el-option
            v-for="v in datasetVersionList"
            :key="v.id"
            :label="v.versionNo"
            :value="v.versionNo"
          />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('dataLabelTask.submitDialog.pipelineId')" prop="pipelineId">
        <el-select
          v-model="submitForm.pipelineId"
          :placeholder="t('dataLabelTask.submitDialog.selectPipeline')"
          filterable
          style="width: 100%"
        >
          <el-option
            v-for="p in pipelineList"
            :key="String(p.id)"
            :label="p.name"
            :value="String(p.id)"
          />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('dataLabelTask.submitDialog.frameSampleEvery')" prop="frameSampleEvery">
        <el-input-number
          v-model="submitForm.frameSampleEvery"
          :min="1"
          :placeholder="t('dataLabelTask.submitDialog.frameSampleEveryPlaceholder')"
          style="width: 100%"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <div style="display: flex; justify-content: flex-end; gap: var(--app-space-8)">
        <el-button :disabled="(submitTaskLoading)" @click="submitDialogVisible = false">
          {{ t('dataLabelTask.dialog.btnCancel') }}
        </el-button>
        <el-button :disabled="(submitTaskLoading)" type="primary" :loading="submitTaskLoading" @click="handleTaskSubmit">
          {{ t('dataLabelTask.submitDialog.btnSubmit') }}
        </el-button>
      </div>
    </template>
  </AppDialog>

  <!-- 追加数据弹窗 -->
  <AppDialog
    v-model="appendDialogVisible"
    :title="t('dataLabelTask.appendDialog.title')"
    width="600px"
    destroy-on-close
    :loading="(appendTaskLoading)">
    <el-form ref="appendFormRef" :model="appendForm" :rules="appendFormRules" label-width="120px">
      <el-form-item :label="t('dataLabelTask.appendDialog.supplierId')" prop="providerCode">
        <el-select
          v-model="appendForm.providerCode"
          :placeholder="t('dataLabelTask.appendDialog.selectSupplier')"
          clearable
          filterable
          style="width: 100%"
        >
          <el-option v-for="p in providerList" :key="p.code" :label="p.name" :value="p.code" />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('dataLabelTask.appendDialog.datasetNo')" prop="datasetNo">
        <el-select
          v-model="appendForm.datasetNo"
          :placeholder="t('dataLabelTask.appendDialog.datasetNo')"
          filterable
          :loading="datasetLoading"
          :popper-class="datasetPopperClass"
          style="width: 100%"
          @change="handleAppendDatasetChange"
          @visible-change="handleDatasetVisible"
        >
          <el-option
            v-for="d in datasetList"
            :key="d.id"
            :label="datasetOptionLabel(d)"
            :value="d.datasetNo"
          />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('dataLabelTask.appendDialog.datasetVersion')" prop="datasetVersion">
        <el-select
          v-model="appendForm.datasetVersion"
          :placeholder="t('dataLabelTask.appendDialog.datasetVersion')"
          :loading="datasetVersionLoading"
          filterable
          style="width: 100%"
        >
          <el-option
            v-for="v in datasetVersionList"
            :key="v.id"
            :label="v.versionNo"
            :value="v.versionNo"
          />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('dataLabelTask.appendDialog.pipelineId')" prop="pipelineId">
        <el-select
          v-model="appendForm.pipelineId"
          :placeholder="t('dataLabelTask.appendDialog.selectPipeline')"
          filterable
          style="width: 100%"
        >
          <el-option
            v-for="p in pipelineList"
            :key="String(p.id)"
            :label="p.name"
            :value="String(p.id)"
          />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('dataLabelTask.appendDialog.frameSampleEvery')" prop="frameSampleEvery">
        <el-input-number
          v-model="appendForm.frameSampleEvery"
          :min="1"
          :placeholder="t('dataLabelTask.appendDialog.frameSampleEveryPlaceholder')"
          style="width: 100%"
        />
      </el-form-item>
      <el-form-item :label="t('dataLabelTask.appendDialog.clipNos')" prop="clipNos">
        <el-input
          v-model="appendForm.clipNosText"
          type="textarea"
          :rows="6"
          :placeholder="t('dataLabelTask.appendDialog.clipNosPlaceholder')"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <div style="display: flex; justify-content: flex-end; gap: var(--app-space-8)">
        <el-button :disabled="(appendTaskLoading)" @click="appendDialogVisible = false">
          {{ t('dataLabelTask.dialog.btnCancel') }}
        </el-button>
        <el-button :disabled="(appendTaskLoading)" type="primary" :loading="appendTaskLoading" @click="handleTaskAppend">
          {{ t('dataLabelTask.appendDialog.btnSubmit') }}
        </el-button>
      </div>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import DataTablePage from '@/components/DataTablePage/index.vue'
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
import { reactive, ref, onMounted, onActivated, computed } from 'vue'
import { useRouter } from 'vue-router'
import type { FormInstance, FormRules } from 'element-plus'
import * as TaskApi from '@/api/data-label/task'
import type { TaskRespVO } from '@/api/data-label/task'
import * as RequirementApi from '@/api/data-label/requirement'
import type { RequirementRespVO } from '@/api/data-label/requirement'
import * as ProjectApi from '@/api/data-label/project'
import type { ProjectRespVO } from '@/api/data-label/project'
import * as ProviderApi from '@/api/data-label/provider'
import type { ProviderRespVO } from '@/api/data-label/provider'
import { getPipelines } from '@/api/label/pipeline'
import type { PipelineItem } from '@/api/label/pipeline'
import { getDatasetPage, getDatasetVersions } from '@/api/data/dataset'
import type { DatasetRespVO, DatasetVersionRespVO } from '@/api/data/dataset'
import CreateTaskDialog from './CreateTaskDialog.vue'
import { formatDate } from '@/utils/formatTime'
import { useUserNickname } from '@/hooks/web/useUserNickname'

defineOptions({ name: 'DataLabelTaskList' })

const { t } = useI18n()
const message = useMessage()
const { getUserNickname, loadUserNicknameMap } = useUserNickname()
const router = useRouter()

const loading = ref(true)
const total = ref(0)
const list = ref<TaskRespVO[]>([])
const queryParams = reactive<TaskApi.TaskPageReqVO>({
  pageNo: 1,
  pageSize: 10,
  name: '',
  status: '',
  requirementId: undefined,
  projectCode: undefined
})
const queryFormRef = ref<FormInstance>()

/** 需求列表（下拉用，仅已发布） */
const requirementList = ref<RequirementRespVO[]>([])
/** 项目列表（下拉用） */
const projectList = ref<ProjectRespVO[]>([])
/** 供应商列表（提交用） */
const providerList = ref<ProviderRespVO[]>([])

/** 处理流水线列表（提交任务/追加数据时手动选择，直连流水线平台） */
const pipelineList = ref<PipelineItem[]>([])

/** 加载流水线列表 */
const loadPipelineList = async () => {
  if (pipelineList.value.length > 0) return
  try {
    pipelineList.value = await getPipelines()
  } catch { /* ignore */ }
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
    const res = await ProjectApi.getProjectPage({ pageNo: 1, pageSize: 100, status: '' })
    projectList.value = res.data?.list || []
  } catch {
    /* ignore */
  }
}

/** 加载供应商列表 */
const loadProviderList = async () => {
  try {
    const res = await ProviderApi.getProviderPage({ pageNo: 1, pageSize: 100, status: 'ENABLED' })
    providerList.value = res.data?.list || []
  } catch {
    /* ignore */
  }
}

/** 状态 → Tag 类型 */
const statusTagType = (status: string): 'success' | 'warning' | 'info' | 'danger' | 'primary' => {
  const map: Record<string, 'success' | 'warning' | 'info' | 'danger' | 'primary'> = {
    DRAFT: 'info',
    RUNNING: 'primary',
    COMPLETED: 'success'
  }
  return map[status] || 'info'
}

/** 状态 → 显示文本 */
const statusLabel = (status: string): string => {
  const map: Record<string, string> = {
    DRAFT: t('dataLabelTask.statusDraft'),
    RUNNING: t('dataLabelTask.statusRunning'),
    COMPLETED: t('dataLabelTask.statusCompleted')
  }
  return map[status] || status
}

/** 标注类型 → Tag 类型（自动标注-自动流水线蓝，人工标注-橙色） */
const labelTypeTagType = (labelType: string): 'success' | 'warning' | 'info' | 'danger' | 'primary' => {
  return labelType === 'MANUAL_LABEL' ? 'warning' : 'primary'
}

/** 标注类型 → 显示文本 */
const labelTypeLabel = (labelType: string): string => {
  const map: Record<string, string> = {
    AUTO_LABEL: t('dataLabelTask.labelTypeAuto'),
    MANUAL_LABEL: t('dataLabelTask.labelTypeManual')
  }
  return map[labelType] || labelType || t('dataLabelTask.labelTypeAuto')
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
    const res = await TaskApi.getTaskPage(queryParams)
    list.value = res.data?.list || []
    total.value = res.data?.total || 0
  } finally {
    loading.value = false
  }
}

const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}

const resetQuery = () => {
  queryFormRef.value?.resetFields()
  resetTableState()
  handleQuery()
}

/** 完结任务 */
const handleComplete = async (row: TaskRespVO) => {
  await TaskApi.completeTask({ taskId: row.id })
  message.success(t('dataLabelTask.completeSuccess'))
  getList()
}

/** 删除任务 */
const handleDelete = async (row: TaskRespVO) => {
  try {
    await message.delConfirm(t('dataLabelTask.deleteConfirm'))
  } catch {
    return
  }
  await TaskApi.deleteTask({ taskId: row.id })
  message.success(t('dataLabelTask.deleteSuccess'))
  getList()
}

/** 跳转批次列表 */
const goToBatchList = (row: TaskRespVO) => {
  router.push({ path: '/data-labeling/taskManage/batch', query: { taskId: String(row.id) } })
}

/** 创建/编辑任务弹窗（公共组件 CreateTaskDialog，数据集列表/版本入口也复用） */
const taskDialogRef = ref<InstanceType<typeof CreateTaskDialog>>()

/**
 * 数据集下拉列表（送标用途 + active 状态，按时间倒序，默认 100 条，支持滚动加载更多）
 * 弹窗打开时首次加载；el-select 滚动到底部触发加载下一页。
 */
const datasetList = ref<DatasetRespVO[]>([])
const datasetTotal = ref(0)
const datasetLoading = ref(false)
const datasetPageNo = ref(1)
const datasetPageSize = ref(100)
/** 共享 popper class：用于定位 el-select 弹层并绑定滚动事件（多个 el-select 复用同一 datasetList） */
const datasetPopperClass = 'dataset-popper-shared'

/** 加载数据集列表（追加分页；page=1 时重置列表） */
const loadDatasetList = async (append = false) => {
  if (datasetLoading.value) return
  datasetLoading.value = true
  try {
    const res = await getDatasetPage({
      pageNo: datasetPageNo.value,
      pageSize: datasetPageSize.value,
      usageType: 'ANNOTATION',
      status: 'ACTIVE'
    })
    const records = (res as any)?.records || (res as any)?.list || []
    datasetList.value = append ? [...datasetList.value, ...records] : records
    datasetTotal.value = (res as any)?.total ?? datasetList.value.length
  } finally {
    datasetLoading.value = false
  }
}

/** el-select 滚动到底部回调：加载下一页 */
const handleDatasetScroll = () => {
  if (datasetLoading.value) return
  if (datasetList.value.length >= datasetTotal.value) return
  datasetPageNo.value += 1
  loadDatasetList(true)
}

/** el-select 弹层显示时绑定滚动事件（popper 渲染到 body，等待 mount 后再绑定） */
const handleDatasetVisible = (visible: boolean) => {
  if (!visible) return
  if (datasetList.value.length === 0) {
    datasetPageNo.value = 1
    loadDatasetList(false)
  }
  setTimeout(() => {
    const popper = document.querySelector(`.${datasetPopperClass} .el-select-dropdown__wrap`)
    if (!popper) return
    popper.removeEventListener('scroll', onDatasetPopperScroll)
    popper.addEventListener('scroll', onDatasetPopperScroll)
  }, 50)
}
const onDatasetPopperScroll = (e: Event) => {
  const el = e.target as HTMLElement
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 10) {
    handleDatasetScroll()
  }
}

/** 送标 dataset 列表项展示文案 */
const datasetOptionLabel = (d: DatasetRespVO) =>
  d.datasetNo && d.name ? `${d.name} (${d.datasetNo})` : d.name || d.datasetNo || ''

/** 数据集版本选项（提交任务 / 追加数据弹窗共用；随数据集切换重新加载，同一数据集下可改选版本） */
const datasetVersionList = ref<DatasetVersionRespVO[]>([])
const datasetVersionLoading = ref(false)

/** 按数据集编号加载版本列表：优先取已加载的 datasetList，未命中时按 datasetNo 精确查一次 */
const loadVersionOptions = async (datasetNo: string) => {
  datasetVersionList.value = []
  if (!datasetNo) return
  let found = datasetList.value.find((d) => d.datasetNo === datasetNo)
  if (!found?.id) {
    try {
      const res: any = await getDatasetPage({
        pageNo: 1,
        pageSize: 10,
        datasetNo,
        usageType: 'ANNOTATION',
        status: 'ACTIVE'
      })
      const records = res?.records || res?.list || []
      found = records.find((d: DatasetRespVO) => d.datasetNo === datasetNo)
    } catch {
      // 查不到数据集时保持空选项，提交前版本必填校验会拦
    }
  }
  if (!found?.id) return
  datasetVersionLoading.value = true
  try {
    datasetVersionList.value = await getDatasetVersions(found.id)
  } finally {
    datasetVersionLoading.value = false
  }
}

/** 切换数据集时重置版本（提交任务弹窗）：默认取最新版本，可在版本下拉中改选 */
const handleSubmitDatasetChange = async () => {
  const found = datasetList.value.find((d) => d.datasetNo === submitForm.datasetNo)
  submitForm.datasetVersion = found?.latestVersionNo || ''
  await loadVersionOptions(submitForm.datasetNo)
}

/** 切换数据集时重置版本（追加数据弹窗）：默认取最新版本，可在版本下拉中改选 */
const handleAppendDatasetChange = async () => {
  const found = datasetList.value.find((d) => d.datasetNo === appendForm.datasetNo)
  appendForm.datasetVersion = found?.latestVersionNo || ''
  await loadVersionOptions(appendForm.datasetNo)
}

/** 提交任务弹窗 */
const submitDialogVisible = ref(false)
const submitTaskLoading = ref(false)
const submitTaskId = ref<number | null>(null)
const submitFormRef = ref<FormInstance>()

const submitForm = reactive({
  providerCode: undefined as string | undefined,
  datasetNo: '',
  datasetVersion: '',
  pipelineId: undefined as string | undefined,
  /** 抽帧帧数（可选；透传流水线 frame_sample_every） */
  frameSampleEvery: undefined as number | undefined
})

const submitFormRules = computed<FormRules>(() => ({
  providerCode: [
    { required: true, message: t('dataLabelTask.submitDialog.selectSupplier'), trigger: 'change' }
  ],
  datasetNo: [
    {
      required: true,
      message: t('dataLabelTask.submitDialog.datasetNoRequired'),
      trigger: 'change'
    }
  ],
  datasetVersion: [
    {
      required: true,
      message: t('dataLabelTask.submitDialog.datasetVersionRequired'),
      trigger: 'change'
    }
  ],
  pipelineId: [
    { required: true, message: t('dataLabelTask.submitDialog.selectPipeline'), trigger: 'change' }
  ]
}))

const openSubmitDialog = (row: TaskRespVO) => {
  submitTaskId.value = row.id
  submitForm.providerCode = undefined
  // 草稿批次已绑定的数据集/版本：直接回显，让用户看到
  submitForm.datasetNo = row.datasetNo || ''
  submitForm.datasetVersion = row.datasetVersion || ''
  submitForm.pipelineId = undefined
  submitForm.frameSampleEvery = undefined
  loadProviderList()
  loadPipelineList()
  // 回显数据集时同步加载版本选项：同一数据集下可改选版本重新提交
  loadVersionOptions(submitForm.datasetNo)
  submitDialogVisible.value = true
}

const handleTaskSubmit = async () => {
  if (!submitFormRef.value || submitTaskId.value === null) return
  try {
    await submitFormRef.value.validate()
  } catch {
    return
  }
  // 提交任务：对 task 下唯一草稿批次做状态与配置变更（DRAFT → PARSING + provider/dataset）
  submitTaskLoading.value = true
  try {
    await TaskApi.submitTask({
      taskId: submitTaskId.value,
      providerCode: submitForm.providerCode!,
      datasetNo: submitForm.datasetNo,
      datasetVersion: submitForm.datasetVersion,
      pipelineId: submitForm.pipelineId,
      frameSampleEvery: submitForm.frameSampleEvery
    })
    message.success(t('dataLabelTask.submitDialog.submitSuccess'))
    submitDialogVisible.value = false
    getList()
  } finally {
    submitTaskLoading.value = false
  }
}

/** 追加数据弹窗（向已 RUNNING 任务追加一个新批次） */
const appendDialogVisible = ref(false)
const appendTaskLoading = ref(false)
const appendTaskId = ref<number | null>(null)
const appendFormRef = ref<FormInstance>()

const appendForm = reactive({
  providerCode: undefined as string | undefined,
  datasetNo: '',
  datasetVersion: '',
  clipNosText: '',
  pipelineId: undefined as string | undefined,
  /** 抽帧帧数（可选；透传流水线 frame_sample_every） */
  frameSampleEvery: undefined as number | undefined
})

const appendFormRules = computed<FormRules>(() => ({
  providerCode: [
    { required: true, message: t('dataLabelTask.appendDialog.selectSupplier'), trigger: 'change' }
  ],
  datasetNo: [
    {
      required: true,
      message: t('dataLabelTask.appendDialog.datasetNoRequired'),
      trigger: 'change'
    }
  ],
  datasetVersion: [
    {
      required: true,
      message: t('dataLabelTask.appendDialog.datasetVersionRequired'),
      trigger: 'change'
    }
  ],
  pipelineId: [
    { required: true, message: t('dataLabelTask.appendDialog.selectPipeline'), trigger: 'change' }
  ]
}))

const openAppendDialog = (row: TaskRespVO) => {
  appendTaskId.value = row.id
  appendForm.providerCode = undefined
  // 追加数据：数据集 / 数据集版本 / Clip 强制让用户重新选择（不回显旧值）
  appendForm.datasetNo = ''
  appendForm.datasetVersion = ''
  appendForm.clipNosText = ''
  appendForm.pipelineId = undefined
  appendForm.frameSampleEvery = undefined
  loadProviderList()
  loadPipelineList()
  appendDialogVisible.value = true
}

const handleTaskAppend = async () => {
  if (!appendFormRef.value || appendTaskId.value === null) return
  try {
    await appendFormRef.value.validate()
  } catch {
    return
  }
  // Clip 编号可选：空文本 → undefined
  const clipNos = appendForm.clipNosText
    .split('\n')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
  appendTaskLoading.value = true
  try {
    await TaskApi.appendTask({
      taskId: appendTaskId.value,
      providerCode: appendForm.providerCode!,
      datasetNo: appendForm.datasetNo,
      datasetVersion: appendForm.datasetVersion,
      clipNos: clipNos.length > 0 ? clipNos : undefined,
      pipelineId: appendForm.pipelineId,
      frameSampleEvery: appendForm.frameSampleEvery
    })
    message.success(t('dataLabelTask.appendDialog.appendSuccess'))
    appendDialogVisible.value = false
    getList()
  } finally {
    appendTaskLoading.value = false
  }
}

onMounted(() => {
  getList()
  loadUserNicknameMap()
  // 查询区需求/项目下拉数据（创建弹窗已抽公共组件，不再顺带加载）
  loadRequirementList()
  loadProjectList()
})

onActivated(() => {
  getList()
})
</script>
