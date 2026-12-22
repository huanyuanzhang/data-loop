<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElMessageBox, type FormInstance, type FormRules } from 'element-plus'
import AppDialog from '@/components/AppDialog/index.vue'
import SimulationEvalItemSelector from './SimulationEvalItemSelector.vue'
import { getSceneEvalCatalog, type SceneEvalCatalogItem } from '@/api/logsim/scenario'
import { useMessage } from '@/hooks/web/useMessage'
import { useUserStore } from '@/store/modules/user'
import {
  createDatasetReplayTask,
  createDatasetSimulationTask,
  createReplayEvaluationTask,
  getReplayModels,
  getSimulationAlgoVersions,
  getSimulationBoards,
  getSimulationEvaluations,
  getSimulationProjects,
  getSimulationRecordTypes,
  type LogsimAlgoVersion,
  type LogsimBoard,
  type LogsimEvaluationConfig,
  type LogsimRequestUser,
  type LogsimProject,
  type LogsimRecordType,
  type ReplayArtifact,
  type ReplayModel,
  type ReplayRunMode,
  type SimulationTaskType,
  type TaskCreateType
} from '@/api/logsim/task'

defineOptions({ name: 'SimulationTaskCreateDialog' })

interface PresetDatasetVersion {
  datasetName?: string
  datasetNo: string
  versionId: number
  versionNo: string
  clips: PresetClip[]
}

interface PresetClip {
  clipId?: string | number
  clipNo?: string
  vehicleId?: string
}

interface ReplayLaneForm {
  mode: ReplayRunMode
  modelVersionId: string
  configPath: string
  artifactId: string
}

interface TaskForm {
  taskType: TaskCreateType | ''
  name: string
  projectKey: string
  recordType: string
  algoVersionId?: number
  evalItems: SelectedEvaluationItem[]
  msgType: 'install' | 'interface'
  msgPath: string
  pinnedBoardIds: string[]
  runMode: ReplayRunMode
  evaluationType: 'ONNX_BC' | 'ONNX_HBM'
  serialExecution: boolean
  single: ReplayLaneForm
  onnx: ReplayLaneForm
  target: ReplayLaneForm
}

interface SelectedEvaluationItem {
  key: string
  evalName: string
  evalCmd: string
  evalDesc: string
  imageUrl: string
  dockerRunTemplate?: string
}

const emit = defineEmits<{ success: [] }>()
const router = useRouter()
const userStore = useUserStore()
const visible = ref(false)
const submitting = ref(false)
const loadingOptions = ref(false)
const preset = ref<PresetDatasetVersion>()
const formRef = ref<FormInstance>()
const message = useMessage()

const projects = ref<LogsimProject[]>([])
const algoVersions = ref<LogsimAlgoVersion[]>([])
const recordTypes = ref<LogsimRecordType[]>([])
const evaluationConfigs = ref<LogsimEvaluationConfig[]>([])
const sceneEvalCatalog = ref<SceneEvalCatalogItem[]>([])
const replayModels = ref<ReplayModel[]>([])
const boards = ref<LogsimBoard[]>([])
const CONTAINER_DEFAULT_CONFIG = '__CONTAINER_DEFAULT__'
const BOARD_STATUS_LABEL: Record<string, string> = {
  IDLE: '空闲',
  BUSY: '忙碌',
  OFFLINE: '掉线',
  MAINTENANCE: '维护'
}

const emptyLane = (mode: ReplayRunMode): ReplayLaneForm => ({
  mode,
  modelVersionId: '',
  configPath: '',
  artifactId: ''
})

const form = reactive<TaskForm>({
  taskType: '',
  name: '',
  projectKey: '',
  recordType: '',
  algoVersionId: undefined,
  evalItems: [],
  msgType: 'install',
  msgPath: '',
  pinnedBoardIds: [],
  runMode: 'ONNX',
  evaluationType: 'ONNX_BC',
  serialExecution: true,
  single: emptyLane('ONNX'),
  onnx: emptyLane('ONNX'),
  target: emptyLane('BC')
})

const typeOptions: Array<{ value: TaskCreateType; label: string; group: string }> = [
  { value: 'perception', label: '感知仿真', group: '仿真' },
  { value: 'control', label: '功能级仿真', group: '仿真' },
  { value: 'prediction', label: '预测仿真', group: '仿真' },
  { value: 'replay-single', label: '单回灌', group: '回灌' },
  { value: 'replay-evaluation', label: '评测回灌', group: '回灌' }
]

const isSimulation = computed(() =>
  ['perception', 'control', 'prediction'].includes(form.taskType)
)
const isSingleReplay = computed(() => form.taskType === 'replay-single')
const isEvaluationReplay = computed(() => form.taskType === 'replay-evaluation')
const selectedTypeLabel = computed(
  () => typeOptions.find((item) => item.value === form.taskType)?.label || ''
)
const selectedClipIds = computed(() =>
  (preset.value?.clips || [])
    .map((clip) => Number(clip.clipId))
    .filter((clipId) => Number.isSafeInteger(clipId) && clipId > 0)
)
const requestUser = computed<LogsimRequestUser>(() => {
  const user = userStore.getUser as typeof userStore.getUser & {
    username?: string
    email?: string
  }
  return {
    id: user.id,
    nickname: user.nickname || undefined,
    avatar: user.avatar || undefined,
    deptId: user.deptId || null,
    username: user.username || undefined,
    email: user.email || undefined
  }
})

const rules: FormRules<TaskForm> = {
  taskType: [{ required: true, message: '请选择任务类型', trigger: 'change' }],
  name: [{ required: true, whitespace: true, message: '请输入任务名称', trigger: 'blur' }],
  projectKey: [{ required: true, message: '请选择项目', trigger: 'change' }],
  recordType: [{ required: true, message: '请选择录制类型', trigger: 'change' }],
  evalItems: [
    {
      validator: (_rule, value: SelectedEvaluationItem[], callback) => {
        if (!isSimulation.value || value?.length) callback()
        else callback(new Error('请勾选评测项'))
      },
      trigger: 'change'
    }
  ]
}

const resetForm = () => {
  form.taskType = ''
  form.name = ''
  form.projectKey = ''
  form.recordType = ''
  form.algoVersionId = undefined
  form.evalItems = []
  form.msgType = 'install'
  form.msgPath = ''
  form.pinnedBoardIds = []
  form.runMode = 'ONNX'
  form.evaluationType = 'ONNX_BC'
  form.serialExecution = true
  form.single = emptyLane('ONNX')
  form.onnx = emptyLane('ONNX')
  form.target = emptyLane('BC')
  projects.value = []
  algoVersions.value = []
  recordTypes.value = []
  evaluationConfigs.value = []
  sceneEvalCatalog.value = []
  replayModels.value = []
  boards.value = []
  formRef.value?.clearValidate()
}

const open = (value: PresetDatasetVersion) => {
  resetForm()
  preset.value = value
  visible.value = true
}

defineExpose({ open })

const loadSimulationOptions = async (taskType: SimulationTaskType) => {
  loadingOptions.value = true
  try {
    const workspaceMap: Record<SimulationTaskType, string> = {
      perception: '感知任务',
      control: '规控任务',
      prediction: '预测任务'
    }
    const [projectList, algoList, recordList, evaluationList, boardList, catalogList] =
      await Promise.all([
        getSimulationProjects(taskType),
        getSimulationAlgoVersions(),
        getSimulationRecordTypes(),
        getSimulationEvaluations(workspaceMap[taskType]),
        getSimulationBoards().catch((): LogsimBoard[] => []),
        taskType === 'control'
          ? getSceneEvalCatalog().catch((): SceneEvalCatalogItem[] => [])
          : Promise.resolve([])
      ])
    projects.value = projectList || []
    algoVersions.value = (algoList || []).filter(
      (item) =>
        item.status !== 'DEPRECATED' &&
        !!item.packageBosUri &&
        (!item.algoType || item.algoType === taskType)
    )
    recordTypes.value = recordList || []
    evaluationConfigs.value = evaluationList || []
    sceneEvalCatalog.value = catalogList || []
    boards.value = (boardList || [])
      .filter((board) => (board.hostId || '').startsWith('10.76.101.'))
      .sort((left, right) => left.boardId.localeCompare(right.boardId))
    if (recordTypes.value.length) form.recordType = recordTypes.value[0].typeCode
  } catch (error) {
    message.error(error instanceof Error ? error.message : '仿真配置加载失败')
  } finally {
    loadingOptions.value = false
  }
}

const loadReplayOptions = async () => {
  loadingOptions.value = true
  try {
    replayModels.value = await getReplayModels()
  } catch (error) {
    message.error(error instanceof Error ? error.message : '回灌模型加载失败')
  } finally {
    loadingOptions.value = false
  }
}

watch(
  () => form.taskType,
  (taskType) => {
    form.projectKey = ''
    form.algoVersionId = undefined
    if (!taskType) return
    form.name = `${preset.value?.datasetName || preset.value?.datasetNo || ''} · ${
      typeOptions.find((item) => item.value === taskType)?.label || ''
    }`
    if (['perception', 'control', 'prediction'].includes(taskType)) {
      void loadSimulationOptions(taskType as SimulationTaskType)
    } else {
      void loadReplayOptions()
    }
  }
)

watch(
  () => form.runMode,
  (mode) => {
    form.single = emptyLane(mode)
  }
)

watch(
  () => form.evaluationType,
  (value) => {
    form.onnx = emptyLane('ONNX')
    form.target = emptyLane(value === 'ONNX_HBM' ? 'HBM' : 'BC')
  }
)

const getModel = (lane: ReplayLaneForm) =>
  replayModels.value.find((model) => model.id === lane.modelVersionId)

const configOptions = (lane: ReplayLaneForm) => {
  const model = getModel(lane)
  if (!model) return []
  const paths = new Set<string>(model.configPaths || [])
  return [...paths].map((path) => ({
    value: path,
    label: path === CONTAINER_DEFAULT_CONFIG ? '无 YAML 配置（使用镜像默认配置）' : path
  }))
}

const artifactOptions = (lane: ReplayLaneForm): ReplayArtifact[] => {
  const model = getModel(lane)
  if (!model || !lane.configPath) return []
  return model.artifacts.filter((artifact) => {
    if (artifact.replayType !== lane.mode) return false
    if (lane.configPath === CONTAINER_DEFAULT_CONFIG) return !artifact.configPath
    return artifact.configPath === lane.configPath
  })
}

const resetLaneAfterModel = (lane: ReplayLaneForm) => {
  lane.configPath = ''
  lane.artifactId = ''
}

const resetLaneAfterConfig = (lane: ReplayLaneForm) => {
  lane.artifactId = ''
}

const validateReplayLane = (lane: ReplayLaneForm, title: string) => {
  if (!lane.modelVersionId) throw new Error(`请选择${title}模型版本`)
  if (!lane.configPath) throw new Error(`请选择${title}回灌配置`)
  if (!lane.artifactId) throw new Error(`请选择${title}模型产物`)
  const artifact = artifactOptions(lane).find((item) => item.id === lane.artifactId)
  if (!artifact) throw new Error(`${title}模型产物已失效，请重新选择`)
  return artifact
}

const submitSimulation = async (): Promise<string> => {
  const selectedProject = projects.value.find((item) => item.projectKey === form.projectKey)
  const task = await createDatasetSimulationTask({
    name: form.name.trim(),
    datasetNo: preset.value!.datasetNo,
    versionNo: preset.value!.versionNo,
    clipIdList: selectedClipIds.value.length ? selectedClipIds.value : undefined,
    taskType: form.taskType as SimulationTaskType,
    projectKey: form.projectKey,
    projectId: selectedProject?.id,
    recordType: form.recordType,
    algoVersionIds: form.algoVersionId ? [form.algoVersionId] : undefined,
    checkImageDict: buildCheckImageDict(form.evalItems),
    msgType: form.msgType,
    msgPath: form.msgPath.trim() || undefined,
    pinnedBoardId: form.pinnedBoardIds.length ? form.pinnedBoardIds.join(',') : undefined,
    user: requestUser.value
  })
  return task.id
}

const splitCheckerCommands = (command: string) => {
  const matches = [...command.trim().matchAll(/(?<!\S)(-[A-Za-z][\w-]*)/g)]
  return matches
    .map((match, index) =>
      command.slice(match.index, matches[index + 1]?.index ?? command.length).trim()
    )
    .filter(Boolean)
}

const evalCmdParameterScore = (command: string) => {
  const trimmed = command.trim()
  if (!trimmed) return 0
  return trimmed.includes(' ') ? trimmed.length + 2 : 1
}

const isYamlFileName = (token: string) =>
  /^[A-Za-z0-9][A-Za-z0-9._-]*\.yaml$/.test(token)

const mergeCheckerCommands = (left: string, right: string) => {
  const parts = `${left} ${right}`.trim().split(/\s+/).filter(Boolean)
  if (parts.length && parts.every(isYamlFileName)) {
    return [...new Set(parts)].join(' ')
  }

  const commands = new Map<string, string>()
  for (const command of splitCheckerCommands(`${left} ${right}`)) {
    const key = command.match(/^(-[A-Za-z][\w-]*)/)?.[1] || command
    const previous = commands.get(key)
    if (!previous || evalCmdParameterScore(command) > evalCmdParameterScore(previous)) {
      commands.set(key, command)
    }
  }
  return [...commands.values()].join(' ')
}

const buildCheckImageDict = (items: SelectedEvaluationItem[]) => {
  if (!items.length) return undefined
  const result: Record<string, { image: string; cmd: string; dockerRunTemplate?: string }> = {}
  for (const item of items) {
    const current = result[item.evalName]
    const template = item.dockerRunTemplate?.trim() || undefined
    if (current) {
      current.cmd = mergeCheckerCommands(current.cmd, item.evalCmd)
      if (!current.dockerRunTemplate && template) current.dockerRunTemplate = template
    } else {
      result[item.evalName] = {
        image: item.imageUrl.trim() || item.evalName,
        cmd: item.evalCmd.trim(),
        ...(template ? { dockerRunTemplate: template } : {})
      }
    }
  }
  return JSON.stringify(result)
}

const submitSingleReplay = async (): Promise<string> => {
  const artifact = validateReplayLane(form.single, '')
  return createDatasetReplayTask({
    name: form.name.trim(),
    datasetNo: preset.value!.datasetNo,
    versionNo: preset.value!.versionNo,
    clipIdList: selectedClipIds.value.length ? selectedClipIds.value : undefined,
    runMode: form.single.mode,
    modelVersionId: form.single.mode === 'HBM' ? undefined : form.single.modelVersionId,
    modelArtifactId: form.single.mode === 'HBM' ? undefined : form.single.artifactId,
    hbmModelId: form.single.mode === 'HBM' ? artifact.hbmModelId : undefined,
    configPath:
      form.single.configPath === CONTAINER_DEFAULT_CONFIG ? undefined : form.single.configPath,
    serialExecution: form.serialExecution,
    clearBoardUdfCache: form.single.mode === 'HBM' ? false : undefined,
    user: requestUser.value
  })
}

const submitEvaluationReplay = async (): Promise<string> => {
  validateReplayLane(form.onnx, 'ONNX ')
  validateReplayLane(form.target, `${form.target.mode} `)
  const task = await createReplayEvaluationTask({
    name: form.name.trim(),
    // 仿真平台现有评测回灌创建逻辑以来源版本 id 作为 sceneSetId 提交。
    sceneSetId: preset.value!.versionId,
    clipIdList: selectedClipIds.value.length ? selectedClipIds.value : undefined,
    serialExecution: form.serialExecution,
    evaluationType: form.evaluationType,
    onnx: {
      modelVersionId: form.onnx.modelVersionId,
      modelArtifactId: form.onnx.artifactId,
      configPath:
        form.onnx.configPath === CONTAINER_DEFAULT_CONFIG ? undefined : form.onnx.configPath
    },
    target: {
      modelVersionId: form.target.modelVersionId,
      modelArtifactId: form.target.artifactId,
      configPath:
        form.target.configPath === CONTAINER_DEFAULT_CONFIG ? undefined : form.target.configPath
    },
    user: requestUser.value
  })
  return task.id
}

const buildTaskDetailPath = (taskId: string) => {
  if (isSimulation.value) {
    return `/logsim/sim/${form.taskType}/projects/${encodeURIComponent(form.projectKey)}/jobs/${encodeURIComponent(taskId)}`
  }
  if (isEvaluationReplay.value) {
    return `/logsim/sim/onnx-replay/evaluation-tasks/${encodeURIComponent(taskId)}`
  }
  if (form.single.mode === 'HBM') {
    return `/logsim/sim/hbm-replay/tasks/${encodeURIComponent(taskId)}`
  }
  return `/logsim/sim/onnx-replay/tasks/${encodeURIComponent(taskId)}`
}

const showCreatedPrompt = async (taskId: string, taskTypeLabel: string) => {
  try {
    await ElMessageBox.confirm(
      `${taskTypeLabel}任务已创建成功，是否前往查看任务详情？`,
      '创建成功',
      {
        type: 'success',
        confirmButtonText: '查看详情',
        cancelButtonText: '关闭',
        showClose: false,
        closeOnClickModal: false,
        closeOnPressEscape: false
      }
    )
    await router.push(buildTaskDetailPath(taskId))
  } catch {
    // 用户选择关闭，仅关闭成功提示，不跳转。
  }
}

const submit = async () => {
  if (!preset.value) return
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  if (!Number.isSafeInteger(requestUser.value.id) || requestUser.value.id <= 0) {
    message.error('未获取到当前用户信息，请刷新页面或重新登录后再创建任务')
    return
  }
  submitting.value = true
  let taskId = ''
  const taskTypeLabel = selectedTypeLabel.value
  try {
    if (isSimulation.value) taskId = await submitSimulation()
    else if (isSingleReplay.value) taskId = await submitSingleReplay()
    else if (isEvaluationReplay.value) taskId = await submitEvaluationReplay()
    visible.value = false
    emit('success')
  } catch (error) {
    message.error(error instanceof Error ? error.message : '任务创建失败')
  } finally {
    submitting.value = false
  }
  if (taskId) await showCreatedPrompt(taskId, taskTypeLabel)
}
</script>

<template>
  <AppDialog
    v-model="visible"
    :loading="submitting"
    title="创建任务"
    :width="isEvaluationReplay ? 920 : 680"
    destroy-on-close
  >
    <el-form ref="formRef" :model="form" :rules="rules" label-position="top">
      <el-form-item label="任务类型" prop="taskType">
        <el-select v-model="form.taskType" placeholder="先选择仿真或回灌任务类型" filterable>
          <el-option-group label="仿真">
            <el-option
              v-for="item in typeOptions.filter((option) => option.group === '仿真')"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-option-group>
          <el-option-group label="回灌">
            <el-option
              v-for="item in typeOptions.filter((option) => option.group === '回灌')"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-option-group>
        </el-select>
      </el-form-item>

      <template v-if="form.taskType">
        <div class="task-source-card">
          <div><span>数据集</span><strong>{{ preset?.datasetName || preset?.datasetNo }}</strong></div>
          <div><span>数据集编号</span><strong>{{ preset?.datasetNo }}</strong></div>
          <div><span>版本</span><strong>{{ preset?.versionNo }}</strong></div>
        </div>

        <div v-if="preset?.clips.length" class="task-clip-scope">
          <div class="task-clip-scope__header">
            <strong>任务 Clip 范围</strong>
            <span>已选择 {{ preset.clips.length }} 个 Clip</span>
          </div>
          <div class="task-clip-list">
            <div v-for="clip in preset.clips" :key="clip.clipNo || clip.clipId" class="task-clip-item">
              <el-tooltip :content="clip.clipNo || String(clip.clipId || '-')" placement="top">
                <span class="task-clip-item__name">{{ clip.clipNo || `Clip ${clip.clipId || '-'}` }}</span>
              </el-tooltip>
              <span v-if="clip.vehicleId" class="task-clip-item__vehicle">{{ clip.vehicleId }}</span>
              <span class="task-clip-item__id">ID {{ clip.clipId || '-' }}</span>
            </div>
          </div>
        </div>

        <el-form-item label="任务名称" prop="name">
          <el-input v-model="form.name" placeholder="请输入任务名称" maxlength="100" show-word-limit />
        </el-form-item>

        <template v-if="isSimulation">
          <el-form-item label="项目" prop="projectKey">
            <el-select
              v-model="form.projectKey"
              :loading="loadingOptions"
              filterable
              placeholder="请选择对应的仿真项目"
            >
              <el-option
                v-for="project in projects"
                :key="project.projectKey"
                :label="project.name"
                :value="project.projectKey"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="算法包版本">
            <el-select
              v-model="form.algoVersionId"
              :loading="loadingOptions"
              clearable
              filterable
              placeholder="可选：选择算法包版本"
            >
              <el-option
                v-for="version in algoVersions"
                :key="version.id"
                :label="version.name"
                :value="version.id"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="录制类型" prop="recordType">
            <el-select v-model="form.recordType" :loading="loadingOptions" placeholder="请选择录制类型">
              <el-option
                v-for="record in recordTypes"
                :key="record.typeCode"
                :label="record.label"
                :value="record.typeCode"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="指定板卡">
            <el-select
              v-model="form.pinnedBoardIds"
              :loading="loadingOptions"
              multiple
              clearable
              filterable
              collapse-tags
              collapse-tags-tooltip
              placeholder="可选：指定长兴板卡，可多选"
            >
              <el-option
                v-for="board in boards"
                :key="board.boardId"
                :label="`${board.boardId} · ${board.masterIp} · ${BOARD_STATUS_LABEL[board.status] || board.status}`"
                :value="board.boardId"
              />
            </el-select>
            <div class="form-item-tip">留空则自动分配；指定后，任务只在选中的板卡中分配。</div>
          </el-form-item>
          <el-form-item label="评测项" prop="evalItems" required>
            <SimulationEvalItemSelector
              v-model="form.evalItems"
              :configs="evaluationConfigs"
              :special-eval-commands="sceneEvalCatalog.map((item) => item.evalCmd)"
              :loading="loadingOptions"
            />
          </el-form-item>
          <el-form-item label="消息类型">
            <el-select v-model="form.msgType" placeholder="请选择消息类型">
              <el-option label="install" value="install" />
              <el-option label="interface" value="interface" />
            </el-select>
          </el-form-item>
          <el-form-item label="消息路径">
            <el-input v-model="form.msgPath" placeholder="如 /opt/ros/install" />
          </el-form-item>
        </template>

        <template v-else-if="isSingleReplay">
          <el-form-item label="回灌类型" required>
            <el-select v-model="form.runMode">
              <el-option label="ONNX 回灌" value="ONNX" />
              <el-option label="BC 回灌" value="BC" />
              <el-option label="HBM 回灌" value="HBM" />
            </el-select>
          </el-form-item>
          <div class="replay-lane-card">
            <h4>{{ form.single.mode }} 回灌</h4>
            <el-form-item label="模型版本" required>
              <el-select
                v-model="form.single.modelVersionId"
                :loading="loadingOptions"
                filterable
                placeholder="请选择模型版本"
                @change="resetLaneAfterModel(form.single)"
              >
                <el-option
                  v-for="model in replayModels"
                  :key="model.id"
                  :label="`${model.modelType || model.name} / ${model.version}`"
                  :value="model.id"
                  :disabled="!model.artifacts.some((item) => item.replayType === form.single.mode)"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="回灌配置" required>
              <el-select
                v-model="form.single.configPath"
                filterable
                placeholder="请选择该版本的回灌配置"
                @change="resetLaneAfterConfig(form.single)"
              >
                <el-option v-for="option in configOptions(form.single)" :key="option.value" v-bind="option" />
              </el-select>
            </el-form-item>
            <el-form-item :label="`${form.single.mode} 模型产物`" required>
              <el-select v-model="form.single.artifactId" filterable placeholder="请选择模型产物">
                <el-option
                  v-for="artifact in artifactOptions(form.single)"
                  :key="artifact.id"
                  :label="artifact.uri"
                  :value="artifact.id"
                  :disabled="form.single.mode === 'HBM' && !artifact.hbmModelId"
                />
              </el-select>
            </el-form-item>
          </div>
          <el-form-item label="串行执行">
            <el-switch v-model="form.serialExecution" inline-prompt active-text="串行" inactive-text="并行" />
          </el-form-item>
        </template>

        <template v-else-if="isEvaluationReplay">
          <el-form-item label="评测回灌类型" required>
            <el-select v-model="form.evaluationType">
              <el-option label="ONNX + BC 评测回灌" value="ONNX_BC" />
              <el-option label="ONNX + HBM 评测回灌" value="ONNX_HBM" />
            </el-select>
          </el-form-item>
          <div class="replay-evaluation-grid">
            <div v-for="lane in [form.onnx, form.target]" :key="lane.mode" class="replay-lane-card">
              <h4>{{ lane.mode }} 回灌</h4>
              <el-form-item label="模型版本" required>
                <el-select
                  v-model="lane.modelVersionId"
                  :loading="loadingOptions"
                  filterable
                  placeholder="请选择模型版本"
                  @change="resetLaneAfterModel(lane)"
                >
                  <el-option
                    v-for="model in replayModels"
                    :key="model.id"
                    :label="`${model.modelType || model.name} / ${model.version}`"
                    :value="model.id"
                    :disabled="!model.artifacts.some((item) => item.replayType === lane.mode)"
                  />
                </el-select>
              </el-form-item>
              <el-form-item label="回灌配置" required>
                <el-select
                  v-model="lane.configPath"
                  filterable
                  placeholder="请选择回灌配置"
                  @change="resetLaneAfterConfig(lane)"
                >
                  <el-option v-for="option in configOptions(lane)" :key="option.value" v-bind="option" />
                </el-select>
              </el-form-item>
              <el-form-item :label="`${lane.mode} 模型产物`" required>
                <el-select v-model="lane.artifactId" filterable placeholder="请选择模型产物">
                  <el-option
                    v-for="artifact in artifactOptions(lane)"
                    :key="artifact.id"
                    :label="artifact.uri"
                    :value="artifact.id"
                    :disabled="lane.mode === 'HBM' && !artifact.hbmModelId"
                  />
                </el-select>
              </el-form-item>
            </div>
          </div>
          <el-form-item label="串行执行">
            <el-switch v-model="form.serialExecution" inline-prompt active-text="串行" inactive-text="并行" />
          </el-form-item>
        </template>
      </template>
    </el-form>

    <template #footer>
      <el-button :disabled="submitting" @click="visible = false">取消</el-button>
      <el-button
        type="primary"
        :loading="submitting"
        :disabled="!form.taskType || loadingOptions"
        @click="submit"
      >创建并执行</el-button>
    </template>
  </AppDialog>
</template>

<style scoped lang="scss">
.task-source-card {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--app-space-12);
  padding: var(--app-space-12);
  margin-bottom: var(--app-space-16);
  background: var(--app-color-bg-layout);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);

  div {
    min-width: 0;
  }

  span,
  strong {
    display: block;
  }

  span {
    margin-bottom: var(--app-space-4);
    color: var(--app-color-text-tertiary);
  }

  strong {
    overflow: hidden;
    color: var(--app-color-text);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.replay-lane-card {
  min-width: 0;
  padding: var(--app-space-16);
  margin-bottom: var(--app-space-16);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);

  h4 {
    margin: 0 0 var(--app-space-12);
    color: var(--app-color-text);
    font-weight: var(--app-font-weight-strong);
  }
}

.task-clip-scope {
  padding: var(--app-space-12);
  margin-bottom: var(--app-space-16);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
}

.task-clip-scope__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--app-space-8);

  span {
    color: var(--app-color-text-tertiary);
  }
}

.task-clip-list {
  max-height: 180px;
  overflow: auto;
  border-top: 1px solid var(--app-color-border-secondary);
}

.task-clip-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 140px 96px;
  gap: var(--app-space-8);
  align-items: center;
  padding: var(--app-space-8) 0;
  border-bottom: 1px solid var(--app-color-border-secondary);
}

.task-clip-item__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.task-clip-item__vehicle,
.task-clip-item__id,
.task-clip-scope__tip {
  color: var(--app-color-text-tertiary);
}

.form-item-tip {
  margin-top: var(--app-space-4);
  color: var(--app-color-text-tertiary);
  font-size: var(--app-font-size-description);
  line-height: 1.5;
}

.replay-evaluation-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--app-space-12);
}

:deep(.el-select) {
  width: 100%;
}

@media (max-width: 960px) {
  .task-source-card,
  .replay-evaluation-grid {
    grid-template-columns: 1fr;
  }
}
</style>
