<template>
  <DataTablePage>
    <template #filter>
      <el-form :model="currentQueryParams" ref="queryFormRef" :inline="true" label-width="100px">
        <el-form-item label="查询维度" style="margin-bottom: 0">
          <el-radio-group v-model="viewMode" @change="onViewModeChange">
            <el-radio-button value="task">任务维度</el-radio-button>
            <el-radio-button value="clip">Clip维度</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <!-- 任务维度筛选条件 -->
        <template v-if="viewMode === 'task'">
          <el-form-item label="任务名称" style="margin-bottom: 0">
            <el-input v-model="queryParams.taskName" placeholder="请输入任务名称" clearable class="!w-200px" />
          </el-form-item>
          <el-form-item label="项目" style="margin-bottom: 0">
            <el-select v-model="queryParams.projectIds" placeholder="全部" multiple clearable class="!w-240px">
              <el-option v-for="p in projectList" :key="p.id" :label="p.projectName" :value="p.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="供应商" style="margin-bottom: 0">
            <el-select v-model="queryParams.providerIds" placeholder="全部" multiple clearable class="!w-240px">
              <el-option v-for="p in providerList" :key="p.id" :label="p.providerName" :value="p.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="状态" style="margin-bottom: 0">
            <el-select v-model="queryParams.statuses" placeholder="全部" multiple clearable class="!w-240px">
              <el-option label="待解析" value="PENDING" />
              <el-option label="解析中" value="PARSING" />
              <el-option label="解析完成" value="READY" />
              <el-option label="解析失败" value="FAILED" />
            </el-select>
          </el-form-item>
          <el-form-item label="Clip名称" style="margin-bottom: 0">
            <el-input v-model="queryParams.clipName" placeholder="请输入Clip名称" clearable class="!w-200px" />
          </el-form-item>
          <el-form-item label="数据编号" style="margin-bottom: 0">
            <el-input v-model="queryParams.dataNosStr" placeholder="多个用逗号分隔" clearable class="!w-200px" />
          </el-form-item>
        </template>
        <!-- Clip维度筛选条件 -->
        <template v-if="viewMode === 'clip'">
          <el-form-item label="任务名称" style="margin-bottom: 0">
            <el-input v-model="clipQueryParams.taskName" placeholder="请输入任务名称" clearable class="!w-200px" />
          </el-form-item>
          <el-form-item label="项目" style="margin-bottom: 0">
            <el-select v-model="clipQueryParams.projectIds" placeholder="全部" multiple clearable class="!w-240px">
              <el-option v-for="p in projectList" :key="p.id" :label="p.projectName" :value="p.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="供应商" style="margin-bottom: 0">
            <el-select v-model="clipQueryParams.providerIds" placeholder="全部" multiple clearable class="!w-240px">
              <el-option v-for="p in providerList" :key="p.id" :label="p.providerName" :value="p.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="状态" style="margin-bottom: 0">
            <el-select v-model="clipQueryParams.statuses" placeholder="全部" multiple clearable class="!w-240px">
              <el-option label="待解析" value="PENDING" />
              <el-option label="解析中" value="PARSING" />
              <el-option label="解析完成" value="READY" />
              <el-option label="解析失败" value="FAILED" />
            </el-select>
          </el-form-item>
          <el-form-item label="Clip名称" style="margin-bottom: 0">
            <el-input v-model="clipQueryParams.clipName" placeholder="请输入Clip名称" clearable class="!w-200px" />
          </el-form-item>
          <el-form-item label="数据编号" style="margin-bottom: 0">
            <el-input v-model="clipQueryParams.dataNosStr" placeholder="多个用逗号分隔" clearable class="!w-200px" />
          </el-form-item>
        </template>
        <el-form-item class="portal-filter-actions">
          <el-button @click="resetQuery"><Icon icon="ep:refresh" class="mr-5px" /> 重置</el-button>
          <el-button type="primary" @click="handleQuery"><Icon icon="ep:search" class="mr-5px" /> 搜索</el-button>
        </el-form-item>
      </el-form>
    </template>
    <template v-if="viewMode === 'task'" #toolbar>
      <div class="table-actions">
        <el-button type="primary" plain @click="openCreateDialog">
          <Icon icon="ep:plus" class="mr-5px" /> 新建送标任务
        </el-button>
      </div>
    </template>
    <template #default="{ tableHeight }">
      <el-table v-if="viewMode === 'task'" :height="tableHeight" v-loading="loading" :data="list" stripe border>
        <el-table-column label="任务ID" align="center" prop="id" width="80" />
        <el-table-column label="任务名称" align="center" prop="taskName" min-width="160" />
        <el-table-column label="项目" align="center" prop="projectName" width="140" />
        <el-table-column label="供应商" align="center" prop="providerName" width="120" />
        <el-table-column label="数据集" align="center" prop="datasetName" min-width="140">
          <template #default="{ row }">
            {{ row.datasetName || '采集送标' }}
          </template>
        </el-table-column>
        <el-table-column label="Pipeline" align="center" prop="pipelineId" width="160" show-overflow-tooltip />
        <el-table-column label="Pipeline名称" align="center" prop="pipelineName" width="160" show-overflow-tooltip />
        <el-table-column label="参数" align="center" prop="params" min-width="220" show-overflow-tooltip />
        <el-table-column label="送标json地址" align="center" prop="sendLabelJson" min-width="200" show-overflow-tooltip />
        <el-table-column label="预期Clip数" align="center" prop="totalClipCount" width="100" />
        <el-table-column label="已解析Clip数" align="center" prop="parsedClipCount" width="110" />
        <el-table-column label="状态" align="center" prop="status" width="100">
          <template #default="{ row }">
            <el-tag class="portal-status-chip" :type="statusTagType(row.status)">{{ statusLabel(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="创建人" align="center" prop="creator" width="90" />
        <el-table-column label="创建时间" align="center" prop="createTime" width="170" :formatter="dateFormatter" />
        <el-table-column label="操作" align="center" width="300" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetailDialog(row)">详情</el-button>
            <el-button link type="info" @click="switchToClipView(row)">Clip信息</el-button>
            <el-button link type="success" @click="openRunsDialog(row)">运行记录</el-button>
            <el-button link type="warning" v-if="row.status === 'FAILED'" @click="handleRerun(row.id)">重跑</el-button>
            <el-button link type="danger" :disabled="!canDelete(row.status)" @click="handleDelete(row.id)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-table v-else :height="tableHeight" v-loading="clipLoading" :data="clipList" stripe border>
        <el-table-column label="任务名称" align="center" prop="taskName" min-width="160" show-overflow-tooltip />
        <el-table-column label="Clip 名称" align="center" prop="clipName" min-width="160" />
        <el-table-column label="数据编号" align="center" prop="dataNo" min-width="140" show-overflow-tooltip />
        <el-table-column label="开始时间" align="center" prop="startTime" width="170" />
        <el-table-column label="结束时间" align="center" prop="endTime" width="170" />
        <el-table-column label="帧数" align="center" prop="frameCount" width="80" />
        <el-table-column label="Clip地址" align="center" prop="clipAddr" min-width="200" show-overflow-tooltip />
        <el-table-column label="DB3地址" align="center" prop="mapperDb3Addr" min-width="200" show-overflow-tooltip />
        <el-table-column label="原始数据地址" align="center" prop="rawDataAddr" min-width="200" show-overflow-tooltip />
        <el-table-column label="状态" align="center" prop="status" width="100">
          <template #default="{ row }">
            <el-tag class="portal-status-chip" :type="clipStatusTagType(row.status)">{{ clipStatusLabel(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="备注" align="center" prop="remark" min-width="180" show-overflow-tooltip />
        <el-table-column label="帧信息" align="center" prop="frameInfoJson" min-width="260" show-overflow-tooltip />
      </el-table>
    </template>
    <template #pagination>
      <Pagination
        v-if="viewMode === 'task'"
        :total="total"
        v-model:page="queryParams.pageNo"
        v-model:limit="queryParams.pageSize"
        @pagination="getList"
      />
      <Pagination
        v-else
        :total="clipTotal"
        v-model:page="clipQueryParams.pageNo"
        v-model:limit="clipQueryParams.pageSize"
        @pagination="fetchClips"
      />
    </template>
  </DataTablePage>

  <!-- 运行记录弹窗 -->
  <AppDialog v-model="runsDialogVisible" :title="`运行记录 - ${runsTaskName}`" width="900px" destroy-on-close>
    <el-table :data="pipelineRuns" stripe border v-loading="runsLoading">
      <el-table-column label="#" align="center" prop="id" width="70" />
      <el-table-column label="Pipeline" align="center" prop="pipelineId" min-width="140" show-overflow-tooltip />
      <el-table-column label="实例编码" align="center" prop="instanceCode" min-width="160" show-overflow-tooltip />
      <el-table-column label="触发方式" align="center" prop="triggerType" width="90">
        <template #default="{ row }">
          <el-tag class="portal-status-chip" :type="row.triggerType === 'MANUAL' ? 'warning' : 'info'" size="small">
            {{ row.triggerType === 'MANUAL' ? '手动' : '自动' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="状态" align="center" prop="status" width="100">
        <template #default="{ row }">
          <el-tag class="portal-status-chip" :type="runStatusTagType(row.status)">{{ runStatusLabel(row.status) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="错误信息" align="center" prop="errorMessage" min-width="180" show-overflow-tooltip>
        <template #default="{ row }">{{ row.errorMessage || '-' }}</template>
      </el-table-column>
      <el-table-column label="触发人" align="center" prop="creator" width="90" />
      <el-table-column label="创建时间" align="center" prop="createTime" width="170" />
      <el-table-column label="更新时间" align="center" prop="updateTime" width="170" />
    </el-table>
    <template #footer>
      <el-button @click="runsDialogVisible = false">关闭</el-button>
    </template>
  </AppDialog>

  <!-- 新建弹窗 -->
  <AppDialog v-model="dialogVisible" title="新建送标任务" width="540px" destroy-on-close :loading="(submitLoading)">
    <el-form ref="formRef" :model="formData" :rules="formRules" label-width="100px">
      <el-form-item label="任务名称" prop="taskName">
        <el-input v-model="formData.taskName" placeholder="请输入任务名称" />
      </el-form-item>
      <el-form-item label="项目" prop="projectId">
        <el-select v-model="formData.projectId" placeholder="请选择项目" style="width: 100%">
          <el-option v-for="p in projectList" :key="p.id" :label="p.projectName" :value="p.id" />
        </el-select>
      </el-form-item>
      <el-form-item label="供应商" prop="providerId">
        <el-select v-model="formData.providerId" placeholder="请选择供应商" style="width: 100%">
          <el-option v-for="p in providerList" :key="p.id" :label="p.providerName" :value="p.id" />
        </el-select>
      </el-form-item>
      <!-- 送标模式选择 -->
      <el-form-item label="送标模式" prop="mode">
        <el-select v-model="formData.mode" style="width: 100%">
          <el-option label="采集送标" value="collect" />
          <el-option label="PingCode送标" value="pingcode" />
        </el-select>
      </el-form-item>
      <!-- 数据集选择（仅 pingcode 模式） -->
      <el-form-item v-if="formData.mode === 'pingcode'" label="数据集" prop="datasetId">
        <el-select
          ref="datasetSelectRef"
          v-model="formData.datasetId"
          placeholder="请选择数据集"
          filterable
          clearable
          style="width: 100%"
          @visible-change="onDatasetDropdownChange"
        >
          <el-option v-for="d in datasetList" :key="d.id" :label="d.datasetName" :value="d.id" />
        </el-select>
      </el-form-item>
      <el-form-item label="送标Pipeline" prop="pipelineId">
        <el-select v-model="formData.pipelineId" placeholder="请选择Pipeline" style="width: 100%" @change="onPipelineChange">
          <el-option v-for="item in pipelineList" :key="item.id" :label="item.name" :value="item.id" />
        </el-select>
      </el-form-item>
      <el-form-item label="压缩包地址">
        <el-input v-model="formData.zipUploadBase" placeholder="可选，压缩包上传路径" />
      </el-form-item>
      <!-- 采集送标：标签CSV上传 -->
      <el-form-item v-if="formData.mode === 'collect'" label="标签CSV" prop="tagCsvFile">
        <el-upload
          ref="csvUploadRef"
          :auto-upload="false"
          :limit="1"
          accept=".csv"
          :on-change="handleCsvChange"
          :on-remove="handleCsvRemove"
        >
          <el-button type="primary" plain>选择CSV文件</el-button>
          <template #tip>
            <div style="color: var(--app-color-text-tertiary); font-size: var(--app-font-size-sm);">请上传标签CSV文件</div>
          </template>
        </el-upload>
      </el-form-item>
      <!-- 采集送标：BOS基础地址 -->
      <el-form-item v-if="formData.mode === 'collect'" label="BOS基础地址" prop="bosBaseUrl">
        <el-input v-model="formData.bosBaseUrl" placeholder="请输入BOS基础地址" />
      </el-form-item>
      <!-- PingCode送标：case信息CSV上传（可选，按pingcode匹配补充锚点时间与描述信息） -->
      <el-form-item v-if="formData.mode === 'pingcode'" label="Case CSV">
        <el-upload
          :auto-upload="false"
          :limit="1"
          accept=".csv"
          :on-change="handleCaseCsvChange"
          :on-remove="handleCaseCsvRemove"
        >
          <el-button type="primary" plain>选择Case CSV文件</el-button>
          <template #tip>
            <div style="color: var(--app-color-text-tertiary); font-size: var(--app-font-size-sm);">可选；按 pingcode 匹配，补充锚点时间与描述信息</div>
          </template>
        </el-upload>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="(submitLoading)" @click="dialogVisible = false">取消</el-button>
      <el-button :disabled="(submitLoading)" type="primary" :loading="submitLoading" @click="handleSubmit">确定</el-button>
    </template>
  </AppDialog>

  <!-- 任务详情弹窗 -->
  <AppDialog v-model="detailDialogVisible" title="任务详情" width="720px" destroy-on-close>
    <el-descriptions :column="2" border v-loading="detailLoading">
      <el-descriptions-item label="任务 ID">{{ detailTask.id }}</el-descriptions-item>
      <el-descriptions-item label="任务名称">{{ detailTask.taskName }}</el-descriptions-item>
      <el-descriptions-item label="状态">
        <el-tag class="portal-status-chip" :type="statusTagType(detailTask.status)">{{ statusLabel(detailTask.status) }}</el-tag>
      </el-descriptions-item>
      <el-descriptions-item label="项目名称">{{ detailTask.projectName || '-' }}</el-descriptions-item>
      <el-descriptions-item label="供应商">{{ detailTask.providerName || '-' }}</el-descriptions-item>
      <el-descriptions-item label="数据集">{{ detailTask.datasetName || '-' }}</el-descriptions-item>
      <el-descriptions-item label="送标Pipeline">{{ detailTask.pipelineId || '-' }}</el-descriptions-item>
      <el-descriptions-item label="Pipeline名称">{{ detailTask.pipelineName || '-' }}</el-descriptions-item>
      <el-descriptions-item label="送标json地址" :span="2">
        <span v-if="detailTask.sendLabelJson" style="word-break: break-all;">{{ detailTask.sendLabelJson }}</span>
        <span v-else>-</span>
      </el-descriptions-item>
      <el-descriptions-item label="预期 Clip 数">{{ detailTask.totalClipCount }}</el-descriptions-item>
      <el-descriptions-item label="已解析 Clip 数">{{ detailTask.parsedClipCount }}</el-descriptions-item>
      <el-descriptions-item label="创建人">{{ detailTask.creator || '-' }}</el-descriptions-item>
      <el-descriptions-item label="创建时间">{{ detailTask.createTime || '-' }}</el-descriptions-item>
      <el-descriptions-item label="更新时间" :span="2">{{ detailTask.updateTime || '-' }}</el-descriptions-item>
    </el-descriptions>
    <template #footer>
      <el-button @click="detailDialogVisible = false">关闭</el-button>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import { useUrlTableState } from '@/hooks/web/useUrlTableState'

import DataTablePage from '@/components/DataTablePage/index.vue'
import AppDialog from '@/components/AppDialog/index.vue'
import type { FormInstance, FormRules } from 'element-plus'
import * as TaskApi from '@/api/label/task'
import * as ProjectApi from '@/api/label/project'
import * as ProviderApi from '@/api/label/provider'
import * as DatasetApi from '@/api/label/dataset'
import { getPipelines, type PipelineItem } from '@/api/label/pipeline'
import { dateFormatter } from '@/utils/formatTime'

defineOptions({ name: 'LabelTaskList' })

const message = useMessage()

// ============ 查询维度 ============
const viewMode = ref<'task' | 'clip'>('task')

const loading = ref(true)
const total = ref(0)
const list = ref([])
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  taskName: '',
  projectIds: [] as number[],
  providerIds: [] as number[],
  statuses: [] as string[],
  clipName: '',
  dataNosStr: ''
})
const queryFormRef = ref()

// 选项数据
const projectList = ref<any[]>([])
const providerList = ref<any[]>([])
const datasetList = ref<any[]>([])
const datasetPage = ref(1)
const datasetTotal = ref(0)
const datasetLoading = ref(false)
const datasetPageSize = 20
const datasetSelectRef = ref()
const defaultProviderId = ref<number | undefined>()

const pipelineList = ref<PipelineItem[]>([])

// ============ Clip 维度 ============
type TagType = 'primary' | 'success' | 'warning' | 'info' | 'danger'
const clipLoading = ref(false)
const clipList = ref<any[]>([])
const clipTotal = ref(0)
const clipQueryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  taskId: undefined as number | undefined,
  taskName: '',
  projectIds: [] as number[],
  providerIds: [] as number[],
  statuses: [] as string[],
  clipName: '',
  dataNosStr: ''
})

// 当前查询参数（根据维度切换）
const currentQueryParams = computed(() => {
  return viewMode.value === 'task' ? queryParams : clipQueryParams
})

const clipStatusLabel = (status: string): string => {
  const map: Record<string, string> = { PARSING: '解析中', READY: '解析完成', FAILED: '解析失败' }
  return map[status] || status || '-'
}
const clipStatusTagType = (status: string): TagType => {
  const map: Record<string, TagType> = { PARSING: 'warning', READY: 'success', FAILED: 'danger' }
  return map[status] || 'info'
}

/** 解析数据编号字符串为数组 */
const parseDataNos = (str: string): string[] | undefined => {
  if (!str || !str.trim()) return undefined
  return str.split(',').map(s => s.trim()).filter(s => s)
}

const fetchClips = async () => {
  clipLoading.value = true
  try {
    const data = {
      pageNo: clipQueryParams.pageNo,
      pageSize: clipQueryParams.pageSize,
      taskId: clipQueryParams.taskId,
      taskName: clipQueryParams.taskName || undefined,
      projectIds: clipQueryParams.projectIds.length > 0 ? clipQueryParams.projectIds : undefined,
      providerIds: clipQueryParams.providerIds.length > 0 ? clipQueryParams.providerIds : undefined,
      statuses: clipQueryParams.statuses.length > 0 ? clipQueryParams.statuses : undefined,
      clipName: clipQueryParams.clipName || undefined,
      dataNos: parseDataNos(clipQueryParams.dataNosStr)
    }
    const res: any = await TaskApi.getClipPage(data)
    clipList.value = res?.records || []
    clipTotal.value = res?.total || 0
  } finally {
    clipLoading.value = false
  }
}

/** 切换到 Clip 维度并筛选指定任务 */
const switchToClipView = (row: any) => {
  viewMode.value = 'clip'
  // 重置 clip 查询参数，设置任务ID
  clipQueryParams.taskId = row.id
  clipQueryParams.taskName = ''
  clipQueryParams.pageNo = 1
  fetchClips()
}

/** 维度切换 */
const onViewModeChange = () => {
  if (viewMode.value === 'task') {
    getList()
  } else {
    clipQueryParams.pageNo = 1
    fetchClips()
  }
}

// 状态映射
const statusLabel = (status: string): string => {
  const map: Record<string, string> = { PENDING: '待解析', PARSING: '解析中', READY: '解析完成', FAILED: '解析失败' }
  return map[status] || status || '-'
}
const statusTagType = (status: string): TagType => {
  const map: Record<string, TagType> = { PENDING: 'info', PARSING: 'warning', READY: 'success', FAILED: 'danger' }
  return map[status] || 'info'
}
const canDelete = (status: string): boolean => status === 'PENDING' || status === 'FAILED'

/** 从 params JSON 解析 mode 字段 */
const parseMode = (params: string): string => {
  if (!params) return 'collect'
  try {
    const obj = JSON.parse(params)
    return obj.mode || 'collect'
  } catch {
    return 'collect'
  }
}

// 运行记录弹窗
const runsDialogVisible = ref(false)
const runsLoading = ref(false)
const runsTaskName = ref('')
const pipelineRuns = ref<any[]>([])

const runStatusLabel = (status: string): string => {
  const map: Record<string, string> = { PENDING: '待触发', RUNNING: '运行中', SUCCESS: '成功', FAILED: '失败' }
  return map[status] || status || '-'
}
const runStatusTagType = (status: string): TagType => {
  const map: Record<string, TagType> = { PENDING: 'info', RUNNING: 'warning', SUCCESS: 'success', FAILED: 'danger' }
  return map[status] || 'info'
}

const openRunsDialog = async (row: any) => {
  runsTaskName.value = row.taskName || `任务#${row.id}`
  runsDialogVisible.value = true
  runsLoading.value = true
  try {
    const res: any = await TaskApi.getPipelineRuns(row.id)
    pipelineRuns.value = res || []
  } finally {
    runsLoading.value = false
  }
}

/** 查询列表 */
const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, { onRestore: () => { void getList() } })

const getList = async () => {
  syncTableToUrl()
  loading.value = true
  try {
    const data = {
      pageNo: queryParams.pageNo,
      pageSize: queryParams.pageSize,
      taskName: queryParams.taskName || undefined,
      projectIds: queryParams.projectIds.length > 0 ? queryParams.projectIds : undefined,
      providerIds: queryParams.providerIds.length > 0 ? queryParams.providerIds : undefined,
      statuses: queryParams.statuses.length > 0 ? queryParams.statuses : undefined,
      clipName: queryParams.clipName || undefined,
      dataNos: parseDataNos(queryParams.dataNosStr)
    }
    const res = await TaskApi.getTaskPage(data)
    list.value = res.records || []
    total.value = res.total || 0
  } finally {
    loading.value = false
  }
}

const handleQuery = () => {
  if (viewMode.value === 'task') {
    queryParams.pageNo = 1
    getList()
  } else {
    clipQueryParams.pageNo = 1
    fetchClips()
  }
}

const resetQuery = () => {
  queryFormRef.value?.resetFields()
  resetTableState()
  // 重置数组字段
  if (viewMode.value === 'task') {
    queryParams.projectIds = []
    queryParams.providerIds = []
    queryParams.statuses = []
    queryParams.dataNosStr = ''
    queryParams.pageNo = 1
    getList()
  } else {
    clipQueryParams.projectIds = []
    clipQueryParams.providerIds = []
    clipQueryParams.statuses = []
    clipQueryParams.dataNosStr = ''
    clipQueryParams.pageNo = 1
    fetchClips()
  }
}

/** 加载选项（项目 + 供应商） */
const loadOptions = async () => {
  try {
    const [pRes, vRes]: any = await Promise.all([
      ProjectApi.getEnabledProjects(),
      ProviderApi.getEnabledProviders()
    ])
    projectList.value = pRes || []
    providerList.value = vRes || []
    const internal = providerList.value.find((p: any) => p.providerCode === 'internal_team')
    if (internal) defaultProviderId.value = internal.id
  } catch { /* ignore */ }
}

/** 加载数据集（分页） */
const loadDatasetPage = async (page: number) => {
  datasetLoading.value = true
  try {
    const res: any = await DatasetApi.getDatasetPage({ pageNo: page, pageSize: datasetPageSize })
    const records = res?.records || []
    if (page === 1) {
      datasetList.value = records
    } else {
      datasetList.value = [...datasetList.value, ...records]
    }
    datasetTotal.value = res?.total || 0
    datasetPage.value = page
  } catch { /* ignore */ }
  finally {
    datasetLoading.value = false
  }
}

/** 滚动加载更多 */
const loadMoreDataset = () => {
  if (datasetLoading.value) return
  if (datasetList.value.length >= datasetTotal.value) return
  loadDatasetPage(datasetPage.value + 1)
}

/** 下拉框展开时绑定滚动监听 */
const onDatasetDropdownChange = (visible: boolean) => {
  if (!visible) return
  nextTick(() => {
    // el-select 的下拉框 teleport 到 body
    const popper = datasetSelectRef.value?.popperRef?.$el
      || document.querySelector('.el-select__popper')
    const wrap = popper?.querySelector('.el-select-dropdown__wrap') as HTMLElement
    if (wrap && !(wrap as any).__loadmoreBound) {
      ;(wrap as any).__loadmoreBound = true
      wrap.addEventListener('scroll', function (this: HTMLElement) {
        if (this.scrollHeight - this.scrollTop <= this.clientHeight + 1) {
          loadMoreDataset()
        }
      })
    }
  })
}

/** 新建弹窗 */
const dialogVisible = ref(false)
const submitLoading = ref(false)
const formRef = ref<FormInstance>()
const csvUploadRef = ref()
const formData = reactive({
  taskName: '',
  projectId: undefined as number | undefined,
  providerId: undefined as number | undefined,
  mode: 'collect',
  datasetId: undefined as number | undefined,
  pipelineId: '',
  pipelineName: '',
  zipUploadBase: '',
  bosBaseUrl: '',
  tagCsvFile: undefined as File | undefined,
  caseCsvFile: undefined as File | undefined
})
const formRules: FormRules = {
  taskName: [{ required: true, message: '请输入任务名称', trigger: 'blur' }],
  projectId: [{ required: true, message: '请选择项目', trigger: 'change' }],
  providerId: [{ required: true, message: '请选择供应商', trigger: 'change' }],
  pipelineId: [{ required: true, message: '请选择送标Pipeline', trigger: 'change' }]
}

const openCreateDialog = () => {
  formRef.value?.resetFields()
  formData.mode = 'collect'
  formData.bosBaseUrl = ''
  formData.tagCsvFile = undefined
  formData.caseCsvFile = undefined
  formData.zipUploadBase = ''
  formData.datasetId = undefined
  formData.providerId = defaultProviderId.value
  dialogVisible.value = true
  // 弹窗打开时才加载数据集
  loadDatasetPage(1)
}

/** CSV文件选择回调 */
const handleCsvChange = (file: any) => {
  formData.tagCsvFile = file.raw
}

/** CSV文件移除回调 */
const handleCsvRemove = () => {
  formData.tagCsvFile = undefined
}

/** Case CSV文件选择回调（PingCode送标可选） */
const handleCaseCsvChange = (file: any) => {
  formData.caseCsvFile = file.raw
}

/** Case CSV文件移除回调 */
const handleCaseCsvRemove = () => {
  formData.caseCsvFile = undefined
}

const onPipelineChange = (val: string) => {
  const selected = pipelineList.value.find((p) => p.id === val)
  formData.pipelineName = selected?.name || ''
}

const handleSubmit = async () => {
  const isCollect = formData.mode === 'collect'

  // 手动校验
  if (!formData.taskName) { message.warning('请输入任务名称'); return }
  if (!formData.projectId) { message.warning('请选择项目'); return }
  if (!formData.providerId) { message.warning('请选择供应商'); return }
  if (!formData.pipelineId) { message.warning('请选择送标Pipeline'); return }
  if (isCollect) {
    if (!formData.tagCsvFile) { message.warning('请上传标签CSV文件'); return }
    if (!formData.bosBaseUrl) { message.warning('请输入BOS基础地址'); return }
  } else {
    if (!formData.datasetId) { message.warning('请选择数据集'); return }
  }

  submitLoading.value = true
  try {
    const fd = new FormData()
    fd.append('taskName', formData.taskName)
    fd.append('projectId', String(formData.projectId!))
    fd.append('providerId', String(formData.providerId!))
    fd.append('mode', formData.mode)
    fd.append('pipelineId', formData.pipelineId)
    if (formData.pipelineName) fd.append('pipelineName', formData.pipelineName)
    if (formData.zipUploadBase) fd.append('zipUploadBase', formData.zipUploadBase)

    if (isCollect) {
      fd.append('bosBaseUrl', formData.bosBaseUrl)
      fd.append('tagCsv', formData.tagCsvFile!)
    } else {
      fd.append('datasetId', String(formData.datasetId!))
      // case CSV 可选：上传则由后端按 pingcode 匹配补充锚点时间与描述信息
      if (formData.caseCsvFile) fd.append('caseCsv', formData.caseCsvFile)
    }

    await TaskApi.createTask(fd)
    message.success('创建成功')
    dialogVisible.value = false
    formRef.value?.resetFields()
    getList()
  } finally {
    submitLoading.value = false
  }
}

/** 详情弹窗 */
const detailDialogVisible = ref(false)
const detailLoading = ref(false)
const detailTask = ref<any>({})

const openDetailDialog = async (row: any) => {
  detailDialogVisible.value = true
  detailLoading.value = true
  try {
    detailTask.value = (await TaskApi.getTask(row.id)) || {}
  } finally {
    detailLoading.value = false
  }
}

/** 重跑 */
const handleRerun = async (id: number) => {
  try {
    await message.confirm('确认要重跑该失败任务吗？重跑后将重新触发流水线运行。')
    await TaskApi.rerunPipeline(id)
    message.success('重跑请求已提交')
    getList()
  } catch {}
}

/** 删除 */
const handleDelete = async (id: number) => {
  try {
    await message.delConfirm()
    await TaskApi.deleteTask(id)
    message.success('删除成功')
    getList()
  } catch {}
}

onMounted(async () => {
  loadOptions()
  getList()
  try {
    pipelineList.value = await getPipelines()
  } catch { /* ignore */ }
})

// 从其他页面切换回来时重新加载数据
onActivated(() => {
  loadOptions()
  getList()
})
</script>
