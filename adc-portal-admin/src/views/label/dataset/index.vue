<template>
  <!-- 搜索工作栏 -->
  <DataTablePage>
    <template #filter>
      <el-form
        :model="queryParams"
        ref="queryFormRef"
        :inline="true"
        label-width="120px"
      >
        <el-form-item label="数据集名称" prop="datasetName">
          <el-input
            v-model="queryParams.datasetName"
            placeholder="请输入"
            clearable
            class="!w-240px"
            @keyup.enter="handleQuery"
          />
        </el-form-item>
        <el-form-item label="数据类型" prop="sourceType">
          <el-select
            v-model="queryParams.sourceType"
            placeholder="全部"
            clearable
            class="!w-240px"
          >
            <el-option label="切片数据(CLIP)" value="CLIP" />
            <el-option label="数采数据(BAG)" value="BAG" />
          </el-select>
        </el-form-item>
        <el-form-item class="portal-filter-actions">
          <el-button type="primary" @click="handleQuery"><Icon icon="ep:search" class="mr-5px" /> 搜索</el-button>
          <el-button @click="resetQuery"><Icon icon="ep:refresh" class="mr-5px" /> 重置</el-button>
        </el-form-item>
      </el-form>
    </template>
    <template #toolbar>
      <div class="table-actions">
        <el-button type="primary" plain @click="openCreateDialog">
          <Icon icon="ep:plus" class="mr-5px" /> 新建数据集
        </el-button>
      </div>
    </template>
    <template #default="{ tableHeight }">
      <el-table :height="tableHeight" v-loading="loading" :data="list" stripe border>
        <el-table-column label="ID" align="center" prop="id" width="80" />
        <el-table-column label="数据集名称" align="center" prop="datasetName" min-width="180" />
        <el-table-column label="数据类型" align="center" prop="sourceType" width="120">
          <template #default="{ row }">
            <el-tag class="portal-status-chip" :type="row.sourceType === 'CLIP' ? 'primary' : 'success'">
              {{ row.sourceType === 'CLIP' ? '切片数据' : '数采数据' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="数据量" align="center" prop="dataCount" width="100" />
        <el-table-column label="创建人" align="center" prop="creator" width="100" />
        <el-table-column
          label="创建时间"
          align="center"
          prop="createTime"
          width="170"
          :formatter="dateFormatter"
        />
        <el-table-column label="操作" align="center" width="260" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="goDetail(row.id)">详情</el-button>
            <el-button link type="success" @click="openTaskDialog(row)">创建送标任务</el-button>
            <el-button link type="danger" @click="handleDelete(row.id)">删除</el-button>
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

  <!-- 新建数据集弹窗 -->
  <AppDialog v-model="createDialogVisible" title="新建送标数据集" width="600px" destroy-on-close :loading="(createLoading)">
    <el-form
      ref="createFormRef"
      :model="createForm"
      :rules="createRules"
      label-width="auto"
      style="white-space: nowrap"
    >
      <el-form-item label="数据集名称" prop="datasetName">
        <el-input
          v-model="createForm.datasetName"
          placeholder="请输入数据集名称"
          maxlength="64"
          show-word-limit
        />
      </el-form-item>
      <el-form-item label="数据类型" prop="sourceType">
        <el-select v-model="createForm.sourceType" placeholder="请选择" style="width: 100%">
          <el-option label="切片数据(CLIP)" value="CLIP" />
          <el-option label="数采数据(BAG)" value="BAG" />
        </el-select>
      </el-form-item>
      <el-form-item label="数据唯一标识" prop="dataNos">
        <el-select
          ref="sliceSelectRef"
          v-model="createForm.dataNos"
          multiple
          filterable
          remote
          reserve-keyword
          :remote-method="searchSlice"
          :loading="sliceLoading"
          placeholder="输入关键字搜索切片编号"
          style="width: 100%"
          @visible-change="onSliceDropdownChange"
        >
          <el-option
            v-for="item in sliceOptions"
            :key="item.sliceDataNo"
            :label="item.sliceDataNo"
            :value="item.sliceDataNo"
          >
            <div style="line-height: var(--app-line-height)">
              <div class="flex justify-between items-center">
                <span style="font-weight: 500">{{ item.sliceDataNo }}</span>
                <span style="color: var(--app-color-text-tertiary); font-size: var(--app-font-size-sm)">{{ item.vehicleId }}</span>
              </div>
              <div style="color: var(--app-color-text-secondary); font-size: var(--app-font-size-sm)">Bag: {{ item.fileName }}</div>
              <div class="flex justify-between" style="color: var(--app-color-text-tertiary); font-size: var(--app-font-size-sm)">
                <span>{{ item.collectDate }}</span>
                <span v-if="item.pingCodeNo">PingCode: {{ item.pingCodeNo }}</span>
              </div>
              <div
                v-if="item.filePath"
                style="
                  color: var(--app-color-text-tertiary);
                  font-size: var(--app-font-size-sm);
                  overflow: hidden;
                  text-overflow: ellipsis;
                  white-space: nowrap;
                "
                :title="item.filePath"
              >{{ item.filePath }}</div
              >
            </div>
          </el-option>
        </el-select>
        <div style="color: var(--app-color-text-tertiary); font-size: var(--app-font-size-sm); margin-top: var(--app-space-4)"
        >从切片数据平台搜索选择，支持按编号/文件名模糊搜索</div
        >
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="(createLoading)" @click="createDialogVisible = false">取消</el-button>
      <el-button :disabled="(createLoading)" type="primary" @click="handleCreate" :loading="createLoading">确认创建</el-button>
    </template>
  </AppDialog>

  <!-- 创建送标任务弹窗 -->
  <AppDialog v-model="taskDialogVisible" title="创建送标任务" width="520px" destroy-on-close :loading="(taskLoading)">
    <el-form :model="taskForm" label-width="120px">
      <el-form-item label="任务名称" required>
        <el-input v-model="taskForm.taskName" placeholder="请输入任务名称" />
      </el-form-item>
      <el-form-item label="项目" required>
        <el-select v-model="taskForm.projectId" placeholder="请选择项目" style="width: 100%">
          <el-option v-for="p in projectList" :key="p.id" :label="p.projectName" :value="p.id" />
        </el-select>
      </el-form-item>
      <el-form-item label="供应商" required>
        <el-select v-model="taskForm.providerId" placeholder="请选择供应商" style="width: 100%">
          <el-option v-for="p in providerList" :key="p.id" :label="p.providerName" :value="p.id" />
        </el-select>
      </el-form-item>
      <el-form-item label="送标Pipeline" required>
        <el-select
          v-model="taskForm.pipelineId"
          placeholder="请选择Pipeline"
          style="width: 100%"
          @change="onPipelineChange"
        >
          <el-option
            v-for="item in pipelineList"
            :key="item.id"
            :label="item.name"
            :value="String(item.id)"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="数据集">
        <el-input :model-value="taskForm.datasetName" disabled />
      </el-form-item>
      <el-form-item label="压缩包地址">
        <el-input v-model="taskForm.zipUploadBase" placeholder="可选，压缩包上传路径" />
      </el-form-item>
      <!-- Case信息CSV上传（可选，按pingcode匹配补充锚点时间与描述信息） -->
      <el-form-item label="Case CSV">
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
      <el-button :disabled="(taskLoading)" @click="taskDialogVisible = false">取消</el-button>
      <el-button :disabled="(taskLoading)" type="primary" @click="handleCreateTask" :loading="taskLoading"
      >确认创建</el-button
      >
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import AppDialog from '@/components/AppDialog/index.vue'
import DataTablePage from '@/components/DataTablePage/index.vue'
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
import { useRouter } from 'vue-router'
import * as DatasetApi from '@/api/label/dataset'
import * as TaskApi from '@/api/label/task'
import * as ProjectApi from '@/api/label/project'
import * as ProviderApi from '@/api/label/provider'
import { getPipelines } from '@/api/label/pipeline'
import { getSlicePage } from '@/api/data/slice'
import { dateFormatter } from '@/utils/formatTime'

defineOptions({ name: 'LabelDatasetList' })

const message = useMessage()
const router = useRouter()

const loading = ref(true)
const total = ref(0)
const list = ref([])
const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  datasetName: '',
  sourceType: ''
})
const queryFormRef = ref()

// 项目/供应商选项
const projectList = ref<any[]>([])
const providerList = ref<any[]>([])
const defaultProviderId = ref<number | undefined>()

// Pipeline 列表（从接口加载）
const pipelineList = ref<Array<{ id: string; name: string }>>([])

const loadPipelines = async () => {
  try {
    const res: any = await getPipelines()
    pipelineList.value = Array.isArray(res) ? res : res?.data || res?.list || []
  } catch {
    /* ignore */
  }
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
    const data = await DatasetApi.getDatasetPage(queryParams)
    list.value = data.records || []
    total.value = data.total || 0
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

/** 加载选项 */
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
  } catch {
    /* ignore */
  }
}

/** 详情 */
const goDetail = (id: number) => {
  router.push('/data-labeling/task/dataset/detail/' + id)
}

/** 删除 */
const handleDelete = async (id: number) => {
  try {
    await message.delConfirm()
    await DatasetApi.deleteDataset(id)
    message.success('删除成功')
    getList()
  } catch {}
}

/** 新建数据集 */
const createDialogVisible = ref(false)
const createLoading = ref(false)
const createFormRef = ref()
const createForm = reactive({
  datasetName: '',
  sourceType: '',
  dataNos: [] as string[]
})

const createRules = {
  datasetName: [{ required: true, message: '请输入数据集名称', trigger: 'blur' }],
  sourceType: [{ required: true, message: '请选择数据类型', trigger: 'change' }],
  dataNos: [
    { required: true, message: '请选择至少一个切片编号', trigger: 'change', type: 'array', min: 1 }
  ]
}

// 切片数据搜索
const sliceSelectRef = ref()
const sliceOptions = ref<any[]>([])
const slicePage = ref(1)
const sliceTotal = ref(0)
const sliceLoading = ref(false)
const sliceSearchKey = ref('')

const loadSlicePage = async (keyword = '', page = 1) => {
  sliceLoading.value = true
  try {
    const res: any = await getSlicePage({
      pageNo: page,
      pageSize: 20,
      sliceDataNo: keyword,
      fileName: keyword
    } as any)
    const records = res?.list || res?.records || []
    if (page === 1) {
      sliceOptions.value = records
    } else {
      // 去重追加
      const existNos = new Set(sliceOptions.value.map((o: any) => o.sliceDataNo))
      sliceOptions.value = [
        ...sliceOptions.value,
        ...records.filter((r: any) => !existNos.has(r.sliceDataNo))
      ]
    }
    sliceTotal.value = res?.total || 0
    slicePage.value = page
  } catch {
    /* ignore */
  } finally {
    sliceLoading.value = false
  }
}

const searchSlice = (query: string) => {
  sliceSearchKey.value = query
  loadSlicePage(query, 1)
}

const onSliceDropdownChange = (visible: boolean) => {
  if (!visible) return
  // 首次展开加载第一页
  if (sliceOptions.value.length === 0) {
    loadSlicePage('', 1)
  }
  nextTick(() => {
    const popper =
      sliceSelectRef.value?.popperRef?.$el || document.querySelector('.el-select__popper')
    const wrap = popper?.querySelector('.el-select-dropdown__wrap') as HTMLElement
    if (wrap && !(wrap as any).__sliceLoadBound) {
      ;(wrap as any).__sliceLoadBound = true
      wrap.addEventListener('scroll', function (this: HTMLElement) {
        if (this.scrollHeight - this.scrollTop <= this.clientHeight + 1) {
          if (!sliceLoading.value && sliceOptions.value.length < sliceTotal.value) {
            loadSlicePage(sliceSearchKey.value, slicePage.value + 1)
          }
        }
      })
    }
  })
}

const openCreateDialog = () => {
  createFormRef.value?.resetFields()
  sliceOptions.value = []
  sliceSearchKey.value = ''
  createDialogVisible.value = true
  // 弹窗打开时预加载第一页切片数据
  loadSlicePage('', 1)
}

const handleCreate = async () => {
  const valid = await createFormRef.value?.validate().catch(() => false)
  if (!valid) return

  // 根据选中的 sliceDataNo 查找完整切片信息，组装为 items 数组
  const items = createForm.dataNos.map((no: string) => {
    const slice = sliceOptions.value.find((s: any) => s.sliceDataNo === no) || ({} as any)
    return {
      dataNo: slice.sliceDataNo || no,
      vehicleId: slice.vehicleId || '',
      bagName: slice.fileName || '',
      bagAddress: slice.filePath || '',
      collectTime: slice.collectDate || '',
      pingCodeId: slice.pingCodeNo || ''
    }
  })

  createLoading.value = true
  try {
    await DatasetApi.createDataset({
      datasetName: createForm.datasetName,
      sourceType: createForm.sourceType,
      items
    })
    message.success('创建成功')
    createDialogVisible.value = false
    createFormRef.value?.resetFields()
    getList()
  } finally {
    createLoading.value = false
  }
}

/** 创建送标任务弹窗 */
const taskDialogVisible = ref(false)
const taskLoading = ref(false)
const taskForm = reactive({
  taskName: '',
  projectId: undefined as number | undefined,
  providerId: undefined as number | undefined,
  datasetId: 0,
  datasetName: '',
  pipelineId: '',
  pipelineName: '',
  zipUploadBase: '',
  caseCsvFile: undefined as File | undefined
})

const openTaskDialog = (row: any) => {
  taskForm.taskName = `送标任务-${row.datasetName}`
  taskForm.projectId = undefined
  taskForm.providerId = defaultProviderId.value
  taskForm.datasetId = row.id
  taskForm.datasetName = row.datasetName
  taskForm.pipelineId = ''
  taskForm.pipelineName = ''
  taskForm.zipUploadBase = ''
  taskForm.caseCsvFile = undefined
  taskDialogVisible.value = true
}

/** Case CSV文件选择回调（可选） */
const handleCaseCsvChange = (file: any) => {
  taskForm.caseCsvFile = file.raw
}

/** Case CSV文件移除回调 */
const handleCaseCsvRemove = () => {
  taskForm.caseCsvFile = undefined
}

const onPipelineChange = (val: string) => {
  const selected = pipelineList.value.find((p) => String(p.id) === val)
  taskForm.pipelineName = selected?.name || ''
}

const handleCreateTask = async () => {
  if (!taskForm.taskName) {
    message.warning('请输入任务名称')
    return
  }
  if (!taskForm.projectId) {
    message.warning('请选择项目')
    return
  }
  if (!taskForm.providerId) {
    message.warning('请选择供应商')
    return
  }
  if (!taskForm.pipelineId) {
    message.warning('请选择送标Pipeline')
    return
  }
  taskLoading.value = true
  try {
    // 后端只接受 multipart/form-data
    const fd = new FormData()
    fd.append('taskName', taskForm.taskName)
    fd.append('projectId', String(taskForm.projectId!))
    fd.append('providerId', String(taskForm.providerId!))
    fd.append('datasetId', String(taskForm.datasetId))
    fd.append('mode', 'pingcode')
    fd.append('pipelineId', taskForm.pipelineId)
    if (taskForm.pipelineName) fd.append('pipelineName', taskForm.pipelineName)
    if (taskForm.zipUploadBase) fd.append('zipUploadBase', taskForm.zipUploadBase)
    // case CSV 可选：上传则由后端按 pingcode 匹配补充锚点时间与描述信息
    if (taskForm.caseCsvFile) fd.append('caseCsv', taskForm.caseCsvFile)
    await TaskApi.createTask(fd)
    message.success('送标任务创建成功')
    taskDialogVisible.value = false
  } finally {
    taskLoading.value = false
  }
}

onMounted(() => {
  loadOptions()
  loadPipelines()
  getList()
})

// 从其他页面切换回来时重新加载数据
onActivated(() => {
  loadOptions()
  getList()
})
</script>
