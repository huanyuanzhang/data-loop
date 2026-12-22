<!--
  数据集详情 · 版本 tab 容器
  设计稿 dataset_v1.html 1289-1382 行的「版本 tab」全部内容
  拆为两个子组件：
    - DatasetVersionTable          版本列表（5 列）
    - DatasetVersionDetailPanel    版本数据详情（select + filter + 16 列 + 分页）

  额外：承载「变更版本状态」弹框。表格里 ✎ 按钮触发本容器打开弹框，确认后事件上抛。
-->
<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { DatasetVersionRespVO } from '@/api/data/dataset'
import DatasetVersionTable from './DatasetVersionTable.vue'
import DatasetVersionDetailPanel from './DatasetVersionDetailPanel.vue'
import DatasetVersionStatusModal from './DatasetVersionStatusModal.vue'
import DatasetVersionDescriptionModal from './DatasetVersionDescriptionModal.vue'
import SimulationTaskCreateDialog from './SimulationTaskCreateDialog.vue'
import CreateTaskDialog from '@/views/data-label/task/CreateTaskDialog.vue'
// 引入版本 tab 共享 design class（side-effect import，让 SCSS 注入到全局）
import './dataset-version.scss'

const props = defineProps<{
  versions: DatasetVersionRespVO[]
  loading?: boolean
  /** 是否处于版本 tab 激活态（控制 clip 列表何时拉取） */
  active?: boolean
  datasetName?: string
  /** 数据集编号（送标任务创建回填用） */
  datasetNo?: string
  /** 数据集用途；SIMULATION 时展示并提交版本使用类型 */
  datasetUsageType?: string
  /** 源数据集用途（用于「新建数据集」时继承并锁定用途） */
  /** 数据集用途：用于新建数据集时继承；SIMULATION 时展示版本使用类型 */
  usageType?: string
  latestVersionId?: number
  /** 变更版本状态（异步），成功后返回 true */
  onChangeStatus?: (versionId: number, nextStatus?: string, useType?: string) => Promise<boolean>
  /** 更新版本变更说明（异步），成功后返回 true */
  onUpdateDescription?: (versionId: number, description: string) => Promise<boolean>
}>()

const emit = defineEmits<{
  'select-version': [versionId: number]
  'clips-removed': []
}>()

const isSimulation = computed(
  () => (props.usageType || '').toUpperCase() === 'SIMULATION'
)

/** 送标用途才展示「新建送标任务」操作列 */
const isAnnotation = computed(
  () => (props.datasetUsageType || '').toUpperCase() === 'ANNOTATION'
)

/** 新建送标任务弹窗（公共组件，原地创建不跳转任务页） */
const createTaskDialogRef = ref<InstanceType<typeof CreateTaskDialog>>()
const simulationTaskDialogRef = ref<InstanceType<typeof SimulationTaskCreateDialog>>()
const router = useRouter()

/** 新建送标任务：原地打开创建弹窗（回填数据集+该版本号，数据集锁定只读） */
const createTaskForVersion = (version: DatasetVersionRespVO) => {
  if (!props.datasetNo) return
  createTaskDialogRef.value?.openCreate({
    datasetNo: props.datasetNo,
    datasetVersion: version.versionNo
  })
}

/** 创建仿真任务：按版本打开原有创建弹窗，默认运行该版本全部 Clip */
const createSimulationTaskForVersion = (version: DatasetVersionRespVO) => {
  if (!props.datasetNo || !version.id || !version.versionNo) return
  simulationTaskDialogRef.value?.open({
    datasetName: props.datasetName,
    datasetNo: props.datasetNo,
    versionId: version.id,
    versionNo: version.versionNo,
    clips: []
  })
}

/** 任务创建成功：跳转任务列表查看（列表页 onActivated/onMounted 会自动刷新） */
const goTaskList = () => router.push({ path: '/data-labeling/taskManage' })

/** 当前待变更状态的版本；非 null 时渲染弹框 */
const statusTarget = ref<DatasetVersionRespVO | null>(null)

/** 变更状态提交中（弹框确认按钮 loading） */
const submitting = ref(false)

const openStatusModal = (version: DatasetVersionRespVO) => {
  statusTarget.value = version
}

/** 当前待编辑变更说明的版本；非 null 时渲染弹框 */
const descriptionTarget = ref<DatasetVersionRespVO | null>(null)
const descriptionSubmitting = ref(false)

const openDescriptionModal = (version: DatasetVersionRespVO) => {
  descriptionTarget.value = version
}

const closeDescriptionModal = () => {
  descriptionTarget.value = null
  descriptionSubmitting.value = false
}

const onConfirmDescription = async (description: string) => {
  if (!descriptionTarget.value) return
  const versionId = descriptionTarget.value.id
  if (!props.onUpdateDescription) {
    closeDescriptionModal()
    return
  }
  descriptionSubmitting.value = true
  const ok = await props.onUpdateDescription(versionId, description)
  descriptionSubmitting.value = false
  if (ok) closeDescriptionModal()
}

const closeStatusModal = () => {
  statusTarget.value = null
  submitting.value = false
}

const onConfirmStatus = async (nextStatus?: string, useType?: string) => {
  if (!statusTarget.value) return
  const versionId = statusTarget.value.id
  if (!props.onChangeStatus) {
    closeStatusModal()
    return
  }
  submitting.value = true
  const ok = await props.onChangeStatus(versionId, nextStatus, useType)
  submitting.value = false
  if (ok) closeStatusModal()
}
</script>

<template>
  <div class="ds-version-container">
    <DatasetVersionTable
      :versions="versions"
      :loading="loading"
      :latest-version-id="latestVersionId"
      :show-use-type="isSimulation"
      :show-create-task="isAnnotation"
      :show-simulation-task="isSimulation"
      @select-version="(id) => $emit('select-version', id)"
      @change-status="openStatusModal"
      @edit-description="openDescriptionModal"
      @create-task="createTaskForVersion"
      @create-simulation-task="createSimulationTaskForVersion"
    />
    <DatasetVersionDetailPanel
      v-if="versions.length"
      :versions="versions"
      :active="active"
      :usage-type="usageType"
      :dataset-name="datasetName"
      :dataset-no="datasetNo"
      @select-version="(id) => $emit('select-version', id)"
      @clips-removed="$emit('clips-removed')"
    />

    <DatasetVersionDescriptionModal
      v-if="descriptionTarget"
      :dataset-name="datasetName"
      :version="descriptionTarget"
      :submitting="descriptionSubmitting"
      @close="closeDescriptionModal"
      @confirm="onConfirmDescription"
    />

    <DatasetVersionStatusModal
      v-if="statusTarget"
      :dataset-name="datasetName"
      :version="statusTarget"
      :simulation="isSimulation"
      :submitting="submitting"
      @close="closeStatusModal"
      @confirm="onConfirmStatus"
    />

    <!-- 新建送标任务弹窗（公共组件，原地创建成功后跳转任务列表） -->
    <CreateTaskDialog ref="createTaskDialogRef" @success="goTaskList" />
    <SimulationTaskCreateDialog ref="simulationTaskDialogRef" />
  </div>
</template>

<style scoped>
.ds-version-container {
  display: flex;
  flex-direction: column;
}
</style>
