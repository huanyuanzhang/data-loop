<template>
  <AppDialog
    v-model="dialogVisible"
    :title="isEdit ? t('dataLabelTask.dialog.editTitle') : t('dataLabelTask.dialog.createTitle')"
    width="600px"
    destroy-on-close
    :loading="submitLoading"
  >
    <el-form ref="formRef" :model="form" :rules="formRules" label-width="110px">
      <el-form-item :label="t('dataLabelTask.dialog.requirementId')" prop="requirementId">
        <el-select
          v-model="form.requirementId"
          :placeholder="t('dataLabelTask.dialog.selectRequirement')"
          clearable
          filterable
          style="width: 100%"
          :disabled="isEdit"
          @change="handleRequirementChange"
        >
          <el-option
            v-for="r in requirementList"
            :key="r.id"
            :label="r.name"
            :value="r.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('dataLabelTask.dialog.name')" prop="name">
        <el-input
          v-model="form.name"
          :placeholder="t('dataLabelTask.dialog.name')"
          show-word-limit
          maxlength="128"
        />
      </el-form-item>
      <el-form-item :label="t('dataLabelTask.dialog.projectCode')" prop="projectCode">
        <el-select
          v-model="form.projectCode"
          :placeholder="t('dataLabelTask.dialog.selectProject')"
          filterable
          style="width: 100%"
          :disabled="isEdit"
          @change="handleProjectChange"
        >
          <el-option
            v-for="p in filteredProjects"
            :key="p.id"
            :label="p.name"
            :value="p.code"
          />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('dataLabelTask.dialog.specId')" prop="specId">
        <el-select
          v-model="form.specId"
          :placeholder="t('dataLabelTask.dialog.selectSpec')"
          clearable
          filterable
          style="width: 100%"
          :disabled="isEdit"
          :loading="specLoading"
        >
          <el-option
            v-for="s in specList"
            :key="s.id"
            :label="`${s.name} (${s.version})`"
            :value="s.id"
          />
        </el-select>
      </el-form-item>
      <!-- 数据集入口预填：数据集锁定只读（按指定数据集/版本创建任务） -->
      <el-form-item v-if="presetLocked" :label="t('dataLabelTask.dialog.datasetNo')" prop="datasetNo">
        <el-input v-model="form.datasetNo" readonly />
      </el-form-item>
      <!-- 手动创建/编辑：数据集下拉选择（滚动加载） -->
      <el-form-item v-else :label="t('dataLabelTask.dialog.datasetNo')" prop="datasetNo">
        <el-select
          v-model="form.datasetNo"
          :placeholder="t('dataLabelTask.dialog.selectDataset')"
          filterable
          :loading="datasetLoading"
          :popper-class="datasetPopperClass"
          style="width: 100%"
          @change="handleDatasetChange"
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
      <el-form-item :label="t('dataLabelTask.dialog.datasetVersion')" prop="datasetVersion">
        <el-input
          v-model="form.datasetVersion"
          :placeholder="t('dataLabelTask.dialog.selectDatasetVersion')"
          readonly
        />
      </el-form-item>
      <el-form-item :label="t('dataLabelTask.dialog.labelType')" prop="labelType">
        <el-select
          v-model="form.labelType"
          :placeholder="t('dataLabelTask.dialog.selectLabelType')"
          :disabled="isEdit"
          style="width: 100%"
        >
          <el-option :label="t('dataLabelTask.dialog.labelTypeAuto')" value="AUTO_LABEL" />
          <el-option :label="t('dataLabelTask.dialog.labelTypeManual')" value="MANUAL_LABEL" />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('dataLabelTask.dialog.startTime')" prop="startTime">
        <el-date-picker
          v-model="form.startTime"
          type="datetime"
          :placeholder="t('dataLabelTask.dialog.startTime')"
          value-format="YYYY-MM-DDTHH:mm:ss"
          style="width: 100%"
        />
      </el-form-item>
      <el-form-item :label="t('dataLabelTask.dialog.endTime')" prop="endTime">
        <el-date-picker
          v-model="form.endTime"
          type="datetime"
          :placeholder="t('dataLabelTask.dialog.endTime')"
          value-format="YYYY-MM-DDTHH:mm:ss"
          style="width: 100%"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <div style="display: flex; justify-content: flex-end; gap: 8px">
        <el-button :disabled="submitLoading" @click="dialogVisible = false">
          {{ t('dataLabelTask.dialog.btnCancel') }}
        </el-button>
        <el-button :disabled="submitLoading" type="primary" :loading="submitLoading" @click="handleSubmit">
          {{ isEdit ? t('dataLabelTask.dialog.btnSave') : t('dataLabelTask.dialog.btnSubmit') }}
        </el-button>
      </div>
    </template>
  </AppDialog>
</template>

<script lang="ts" setup>
import { computed, reactive, ref } from 'vue'
import type { FormInstance, FormRules } from 'element-plus'
import * as TaskApi from '@/api/data-label/task'
import type { TaskRespVO } from '@/api/data-label/task'
import * as RequirementApi from '@/api/data-label/requirement'
import type { RequirementRespVO } from '@/api/data-label/requirement'
import * as ProjectApi from '@/api/data-label/project'
import type { ProjectRespVO } from '@/api/data-label/project'
import { getDatasetPage } from '@/api/data/dataset'
import type { DatasetRespVO } from '@/api/data/dataset'

defineOptions({ name: 'CreateTaskDialog' })

const emit = defineEmits<{
  /** 创建/编辑成功（父级刷新列表） */
  success: []
}>()

const { t } = useI18n()
const message = useMessage()

/** 创建/编辑弹窗 */
const dialogVisible = ref(false)
const submitLoading = ref(false)
const isEdit = ref(false)
const editId = ref<number | null>(null)
const formRef = ref<FormInstance>()

const form = reactive({
  requirementId: undefined as number | undefined,
  name: '',
  projectCode: '',
  specId: undefined as number | undefined,
  /** 标注类型：默认人工标注 */
  labelType: 'MANUAL_LABEL',
  datasetNo: '',
  datasetVersion: '',
  startTime: '',
  endTime: ''
})

const formRules = computed<FormRules>(() => ({
  name: [
    { required: true, message: t('dataLabelTask.dialog.nameRequired'), trigger: 'blur' }
  ],
  projectCode: [
    { required: true, message: t('dataLabelTask.dialog.selectProject'), trigger: 'change' }
  ],
  specId: [
    { required: true, message: t('dataLabelTask.dialog.selectSpec'), trigger: 'change' }
  ]
}))

/** 需求列表（下拉用，仅已发布） */
const requirementList = ref<RequirementRespVO[]>([])
/** 项目列表（下拉用） */
const projectList = ref<ProjectRespVO[]>([])

/** 加载需求列表 */
const loadRequirementList = async () => {
  try {
    const res = await RequirementApi.getRequirementPage({ pageNo: 1, pageSize: 100, status: 'RUNNING' })
    requirementList.value = res.data?.list || []
  } catch { /* ignore */ }
}

/** 加载项目列表 */
const loadProjectList = async () => {
  try {
    const res = await ProjectApi.getProjectPage({ pageNo: 1, pageSize: 100, status: '' })
    projectList.value = res.data?.list || []
  } catch { /* ignore */ }
}

/** 项目下拉选项：选了需求时按需求关联项目过滤，未选需求时返回全量项目 */
const filteredProjects = computed(() => {
  if (!form.requirementId) return projectList.value
  const req = requirementList.value.find(r => r.id === form.requirementId)
  if (!req?.projects?.length) return []
  const projectCodes = new Set(req.projects.map(p => p.projectCode))
  return projectList.value.filter(p => projectCodes.has(p.code))
})

/** 规范列表（根据项目过滤） */
const specList = computed(() => {
  if (!form.projectCode) return []
  const project = projectList.value.find(p => p.code === form.projectCode)
  return project?.specs || []
})
const specLoading = ref(false)

const resetForm = () => {
  form.requirementId = undefined
  form.name = ''
  form.projectCode = ''
  form.specId = undefined
  form.labelType = 'MANUAL_LABEL'
  form.datasetNo = ''
  form.datasetVersion = ''
  form.startTime = ''
  form.endTime = ''
}

const handleRequirementChange = () => {
  form.projectCode = ''
  form.specId = undefined
}

const handleProjectChange = () => {
  form.specId = undefined
}

/**
 * 数据集下拉列表（送标用途 + active 状态，按时间倒序，默认 100 条，支持滚动加载更多）
 * 弹窗打开时首次加载；el-select 滚动到底部触发加载下一页。
 */
const datasetList = ref<DatasetRespVO[]>([])
const datasetTotal = ref(0)
const datasetLoading = ref(false)
const datasetPageNo = ref(1)
const datasetPageSize = ref(100)
/** 本组件独有 popper class：用于定位 el-select 弹层并绑定滚动事件 */
const datasetPopperClass = 'create-task-dataset-popper'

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

/** 切换数据集时回填版本（送标 dataset 取 latestVersionNo 作为版本号） */
const handleDatasetChange = () => {
  const found = datasetList.value.find(d => d.datasetNo === form.datasetNo)
  form.datasetVersion = found?.latestVersionNo || ''
}

/** 送标数据集预填入参：数据集列表/版本入口直接打开弹窗时回填数据集与版本 */
interface CreatePreset {
  datasetNo: string
  datasetVersion?: string
}

/** 预填锁定：从数据集入口进入时数据集只读，不允许改选 */
const presetLocked = ref(false)

/**
 * 打开创建弹窗
 * @param preset 数据集入口预填（数据集+版本锁定只读）；任务页手动创建时不传
 */
const openCreate = (preset?: CreatePreset) => {
  resetForm()
  isEdit.value = false
  editId.value = null
  presetLocked.value = !!preset?.datasetNo
  loadRequirementList()
  loadProjectList()
  if (preset?.datasetNo) {
    form.datasetNo = preset.datasetNo
    form.datasetVersion = preset.datasetVersion || ''
  }
  dialogVisible.value = true
}

/** 打开编辑弹窗 */
const openEdit = (row: TaskRespVO) => {
  form.requirementId = row.requirementId
  form.name = row.name
  form.projectCode = row.projectCode
  form.specId = row.specId
  form.labelType = row.labelType || 'AUTO_LABEL'
  form.datasetNo = row.datasetNo || ''
  form.datasetVersion = row.datasetVersion || ''
  form.startTime = row.startTime || ''
  form.endTime = row.endTime || ''
  isEdit.value = true
  editId.value = row.id
  presetLocked.value = false
  loadRequirementList()
  loadProjectList()
  dialogVisible.value = true
}

const handleSubmit = async () => {
  if (!formRef.value) return
  try {
    await formRef.value.validate()
  } catch {
    return
  }
  submitLoading.value = true
  try {
    if (isEdit.value && editId.value !== null) {
      await TaskApi.updateTask({
        taskId: editId.value,
        name: form.name,
        startTime: form.startTime || undefined,
        endTime: form.endTime || undefined,
        datasetNo: form.datasetNo || undefined,
        datasetVersion: form.datasetVersion || undefined
      })
      message.success(t('dataLabelTask.dialog.updateSuccess'))
    } else {
      await TaskApi.createTask({
        requirementId: form.requirementId || undefined,
        name: form.name,
        projectCode: form.projectCode,
        specId: form.specId!,
        labelType: form.labelType,
        datasetNo: form.datasetNo || undefined,
        datasetVersion: form.datasetVersion || undefined,
        startTime: form.startTime || undefined,
        endTime: form.endTime || undefined
      })
      message.success(t('dataLabelTask.dialog.createSuccess'))
    }
    dialogVisible.value = false
    emit('success')
  } finally {
    submitLoading.value = false
  }
}

defineExpose({ openCreate, openEdit })
</script>
