import axios, { type AxiosInstance } from 'axios'
import { getAccessToken, getTenantId, getVisitTenantId } from '@/utils/auth'
import { joinUrl } from '@/utils/url'

export interface OfflineDatasetImportRow {
  clip_no: string
  ebag_bos_path: string
  ebag_path: string
  gt_bos_path: string | null
  gt_path: string | null
}

export interface OfflineDatasetImportRowResult {
  line: number
  input: OfflineDatasetImportRow
  status: 'REGISTERED' | 'FAILED' | string
  resourceId?: string | number | null
  message?: string | null
}

export interface OfflineDatasetImportResult {
  total: number
  succeeded: number
  failed: number
  rows: OfflineDatasetImportRowResult[]
  retryRows: OfflineDatasetImportRow[]
}

interface LogsimResponse<T> {
  success?: boolean
  code?: string | number
  message?: string
  data: T
}

const offlineDatasetClient: AxiosInstance = axios.create({
  baseURL: joinUrl(import.meta.env.VITE_BASE_URL, '/logsim'),
  timeout: 120_000
})

offlineDatasetClient.interceptors.request.use((config) => {
  const token = getAccessToken()
  if (token) config.headers.Authorization = `Bearer ${token}`
  const tenantId = getTenantId() || '1'
  config.headers['tenant-id'] = tenantId
  const visitTenantId = getVisitTenantId()
  if (visitTenantId != null && visitTenantId !== '') {
    config.headers['visit-tenant-id'] = visitTenantId
  }
  return config
})

export const importOfflineDatasetRows = async (
  rows: OfflineDatasetImportRow[]
): Promise<OfflineDatasetImportResult> => {
  const response = await offlineDatasetClient.post<LogsimResponse<OfflineDatasetImportResult>>(
    '/datasets/offline-import',
    rows
  )
  const body = response.data
  if (body?.success === false) throw new Error(body.message || '长兴数据登记失败')
  return body.data
}
