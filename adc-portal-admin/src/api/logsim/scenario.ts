import axios, { type AxiosInstance } from 'axios'
import { getAccessToken, getTenantId, getVisitTenantId } from '@/utils/auth'
import { joinUrl } from '@/utils/url'
import { useUserStoreWithOut } from '@/store/modules/user'

export interface SceneEvalCatalogItem {
  id?: number
  evalCmd: string
  evalDesc: string
  sortOrder?: number
}

export interface SceneEvalRow {
  evalCmd?: string
  startTime?: string
  endTime?: string
  custom?: string
  lowerInfinite?: boolean
  lowerOp?: 'gt' | 'gte'
  lowerValue?: string
  upperInfinite?: boolean
  upperOp?: 'lt' | 'lte'
  upperValue?: string
  leak?: boolean
}

export interface ClipEvalConfig {
  bagId: number
  bagName?: string
  pingcodeNumber?: string
  rows: SceneEvalRow[]
  commands: Record<string, string[]>
  catalog: SceneEvalCatalogItem[]
}

export interface ClipEvalConfigImportCandidate {
  key: string
  pingcode?: string | null
  identifierName?: string | null
  bosUrl?: string | null
}

export interface ClipEvalConfigImportPreviewRow {
  row: number
  pingcode?: string | null
  identifier?: string | null
  config?: string
  candidates: ClipEvalConfigImportCandidate[]
  message?: string | null
}

export interface ClipEvalConfigImportResultRow {
  row: number
  pingcode?: string | null
  scene?: string | null
  status: 'UPDATED' | 'FAILED' | string
  message?: string | null
  bagNames?: string[]
}

export interface ClipEvalConfigImportResult {
  totalRows: number
  updatedBags: number
  failedRows: number
  rows: ClipEvalConfigImportResultRow[]
}

interface LogsimResponse<T> {
  success?: boolean
  message?: string
  data: T
}

const scenarioClient: AxiosInstance = axios.create({
  baseURL: joinUrl(import.meta.env.VITE_BASE_URL, '/logsim'),
  timeout: 120_000
})

scenarioClient.interceptors.request.use((config) => {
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

const unwrap = <T>(body: LogsimResponse<T>, fallback: string): T => {
  if (body?.success === false) throw new Error(body.message || fallback)
  return body.data
}

export const getSceneEvalCatalog = async (): Promise<SceneEvalCatalogItem[]> => {
  const response =
    await scenarioClient.get<LogsimResponse<SceneEvalCatalogItem[]>>('/scene-eval-catalog')
  return unwrap(response.data, '加载专用评价项失败')
}

export const getClipEvalConfig = async (clipId: string | number): Promise<ClipEvalConfig> => {
  const response = await scenarioClient.get<LogsimResponse<ClipEvalConfig>>(
    `/scenarios/${clipId}/eval-config`
  )
  return unwrap(response.data, '加载评价项配置失败')
}

export const saveClipEvalConfig = async (
  clipId: string | number,
  rows: SceneEvalRow[]
): Promise<ClipEvalConfig> => {
  const response = await scenarioClient.post<LogsimResponse<ClipEvalConfig>>(
    `/scenarios/${clipId}/eval-config`,
    { rows }
  )
  return unwrap(response.data, '保存评价项配置失败')
}

const getCurrentUser = () => {
  const user = useUserStoreWithOut().getUser
  return user?.id
    ? {
        id: user.id,
        nickname: user.nickname,
        avatar: user.avatar,
        deptId: user.deptId
      }
    : undefined
}

export const previewClipEvalConfigImport = async (
  file: File
): Promise<ClipEvalConfigImportPreviewRow[]> => {
  const body = new FormData()
  body.append('file', file)
  const response = await scenarioClient.post<LogsimResponse<ClipEvalConfigImportPreviewRow[]>>(
    '/data/logs/eval-config/import-preview',
    body,
    { params: { source: 'DATASET' } }
  )
  return unwrap(response.data, '预览评价配置匹配结果失败')
}

export const importClipEvalConfig = async (
  file: File,
  selections: { row: number; key: string }[]
): Promise<ClipEvalConfigImportResult> => {
  const body = new FormData()
  body.append('file', file)
  body.append('selections', JSON.stringify(selections))
  const user = getCurrentUser()
  if (user) body.append('user', JSON.stringify(user))
  const response = await scenarioClient.post<LogsimResponse<ClipEvalConfigImportResult>>(
    '/data/logs/eval-config/import',
    body,
    { params: { source: 'DATASET' } }
  )
  return unwrap(response.data, '导入评价配置失败')
}
