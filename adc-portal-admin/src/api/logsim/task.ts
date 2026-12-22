import axios, { type AxiosInstance } from 'axios'
import { getAccessToken, getTenantId, getVisitTenantId } from '@/utils/auth'
import { joinUrl } from '@/utils/url'

export type SimulationTaskType = 'perception' | 'control' | 'prediction'
export type ReplayRunMode = 'ONNX' | 'BC' | 'HBM'
export type TaskCreateType = SimulationTaskType | 'replay-single' | 'replay-evaluation'

export interface LogsimRequestUser {
  id: number
  nickname?: string
  avatar?: string
  deptId?: number | null
  username?: string
  email?: string
}

export interface LogsimProject {
  id: number
  projectKey: string
  taskType: SimulationTaskType
  name: string
}

export interface LogsimAlgoVersion {
  id: number
  name: string
  algoType?: string
  status?: string
  packageBosUri?: string
}

export interface LogsimRecordType {
  id: number
  typeCode: string
  label: string
}

export type LogsimBoardStatus = 'IDLE' | 'BUSY' | 'OFFLINE' | 'MAINTENANCE'

export interface LogsimBoard {
  boardId: string
  masterIp: string
  hostId?: string | null
  status: LogsimBoardStatus | string
}

export interface LogsimEvaluationItem {
  evalCmd: string
  evalDesc?: string
}

export interface LogsimEvaluationConfig {
  id: string
  name: string
  imageUrl: string
  dockerRunTemplate?: string
  items: LogsimEvaluationItem[]
}

export interface ReplayArtifact {
  id: string
  replayType: ReplayRunMode
  uri: string
  configPath?: string | null
  hbmModelId?: string
}

export interface ReplayModel {
  id: string
  name: string
  version: string
  modelType?: string
  configPaths: string[]
  artifacts: ReplayArtifact[]
}

interface LogsimResponse<T> {
  success?: boolean
  code?: string | number
  message?: string
  data: T
}

export interface CreatedSimulationTask {
  id: string
}

const resolveCreatedTaskId = (result: unknown): string => {
  if (typeof result === 'string' || typeof result === 'number') return String(result)
  if (typeof result !== 'object' || result === null) {
    throw new Error('任务已提交，但创建接口未返回任务 ID')
  }
  const value = result as {
    id?: string | number
    taskId?: string | number
    taskUuid?: string
    task?: { id?: string | number }
  }
  const id = value.id ?? value.taskId ?? value.taskUuid ?? value.task?.id
  if (id == null || String(id).trim() === '') {
    throw new Error('任务已提交，但创建接口未返回任务 ID')
  }
  return String(id)
}

const logsimBaseUrl = joinUrl(import.meta.env.VITE_BASE_URL, '/logsim')

const logsim: AxiosInstance = axios.create({
  baseURL: logsimBaseUrl,
  timeout: 120_000
})

logsim.interceptors.request.use((config) => {
  const token = getAccessToken()
  if (token) config.headers.Authorization = `Bearer ${token}`
  const tenantId = getTenantId()
  if (tenantId != null && tenantId !== '') config.headers['tenant-id'] = tenantId
  const visitTenantId = getVisitTenantId()
  if (visitTenantId != null && visitTenantId !== '') {
    config.headers['visit-tenant-id'] = visitTenantId
  }
  return config
})

logsim.interceptors.response.use((response) => {
  const body = response.data as LogsimResponse<unknown>
  if (body?.success === false) {
    return Promise.reject(new Error(body.message || '仿真平台请求失败'))
  }
  return response
})

const getData = async <T>(url: string, params?: Record<string, unknown>): Promise<T> => {
  const response = await logsim.get<LogsimResponse<T>>(url, { params })
  return response.data.data
}

const postData = async <T>(url: string, data: unknown): Promise<T> => {
  const response = await logsim.post<LogsimResponse<T>>(url, data)
  return response.data.data
}

export const getSimulationProjects = (taskType: SimulationTaskType) =>
  getData<LogsimProject[]>('/sim/projects', { taskType })

export const getSimulationAlgoVersions = () =>
  getData<LogsimAlgoVersion[]>('/algo/versions')

export const getSimulationRecordTypes = () =>
  getData<LogsimRecordType[]>('/record-types/enabled')

export const getSimulationBoards = () => getData<LogsimBoard[]>('/runtime/boards')

interface EvaluationPageResponse {
  records?: Array<{
    id: string | number
    name: string
    imageUrl?: string
    dockerRunTemplate?: string
    items?: LogsimEvaluationItem[]
  }>
}

export const getSimulationEvaluations = async (
  workspace: string
): Promise<LogsimEvaluationConfig[]> => {
  const page = await getData<EvaluationPageResponse>('/evaluations', {
    page: 1,
    pageSize: 100,
    workspace
  })
  return (page.records || []).map((item) => ({
    id: String(item.id),
    name: item.name,
    imageUrl: item.imageUrl || '',
    dockerRunTemplate: item.dockerRunTemplate,
    items: item.items || []
  }))
}

export const createDatasetSimulationTask = (data: {
  name: string
  datasetNo: string
  versionNo: string
  clipIdList?: number[]
  taskType: SimulationTaskType
  projectKey: string
  projectId?: number
  recordType: string
  algoVersionIds?: number[]
  checkImageDict?: string
  msgType?: 'install' | 'interface'
  msgPath?: string
  pinnedBoardId?: string
  user?: LogsimRequestUser
}) => postData<unknown>('/dataset-sim/jobs', data).then((result) => ({
  id: resolveCreatedTaskId(result)
}))

interface ReplayModelResponse {
  records?: Array<{
    id: string | number
    modelType?: string
    name?: string
    version?: string
    configPaths?: string[]
    artifacts?: Array<{
      id: string | number
      artifactType?: ReplayRunMode
      replayType?: ReplayRunMode
      bosUri?: string
      uri?: string
      configPath?: string | null
      hbmModelId?: string
    }>
  }>
}

export const getReplayModels = async (): Promise<ReplayModel[]> => {
  const page = await getData<ReplayModelResponse>('/onnx-replay/model-registry', {
    page: 1,
    pageSize: 100
  })
  return (page.records || []).map((model) => ({
    id: String(model.id),
    name: model.name || model.modelType || String(model.id),
    version: model.version || '-',
    modelType: model.modelType,
    configPaths: model.configPaths || [],
    artifacts: (model.artifacts || []).map((artifact) => ({
      id: String(artifact.id),
      replayType: (artifact.replayType || artifact.artifactType || 'ONNX') as ReplayRunMode,
      uri: artifact.uri || artifact.bosUri || String(artifact.id),
      configPath: artifact.configPath,
      hbmModelId: artifact.hbmModelId
    }))
  }))
}

export const createDatasetReplayTask = (data: {
  name: string
  datasetNo: string
  versionNo: string
  clipIdList?: number[]
  runMode: ReplayRunMode
  modelVersionId?: string
  modelArtifactId?: string
  configPath?: string
  hbmModelId?: string
  serialExecution?: boolean
  clearBoardUdfCache?: boolean
  user?: LogsimRequestUser
}) => postData<unknown>('/dataset-replay/tasks', data).then(resolveCreatedTaskId)

export const createReplayEvaluationTask = (data: {
  name: string
  sceneSetId: number
  clipIdList?: number[]
  serialExecution: boolean
  evaluationType: 'ONNX_BC' | 'ONNX_HBM'
  onnx: { modelVersionId: string; modelArtifactId: string; configPath?: string }
  target: { modelVersionId: string; modelArtifactId: string; configPath?: string }
  user?: LogsimRequestUser
}) => postData<unknown>('/onnx-replay/evaluation-tasks', data).then((result) => ({
  id: resolveCreatedTaskId(result)
}))
