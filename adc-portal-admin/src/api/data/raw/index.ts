import request from '@/config/axios'

export interface RawDataRespVO {
  id: number | undefined
  rawDataNo: string
  recordingName: string
  device: string
  dataType: string
  vehicleId: string
  collectRecordId: number | undefined
  collectDate: string
  startTime: string
  endTime: string
  durationSec: number | undefined
  fileCount: number | undefined
  totalSize: number | undefined
  storagePath: string
  metadataPath: string
  uploadStatus: string
  uploadStartTime: string
  uploadEndTime: string
  metadataJson: string
  startTimestampNs: number | undefined
  endTimestampNs: number | undefined
  status: string
  tenantId: number | undefined
  createTime: string
  updateTime: string
  downloadUrlList?: string[]
  errorMessage?: string
}

export interface RawPageParam extends PageParam {
  rawDataNo?: string
  recordingName?: string
  device?: string
  dataType?: string
  vehicleId?: string
  collectRecordId?: number
  collectDateStart?: string
  collectDateEnd?: string
  startTime?: string
  endTime?: string
  status?: string
  uploadStatus?: string
  sortField?: string
  sortOrder?: 'asc' | 'desc' | ''
}

// 分页查询原始数据
export const getRawPage = (params: RawPageParam) => {
  return request.get({ url: '/data/raw/page', params })
}

// 重试切clip结果明细
export interface RawClipRetryItem {
  sourceNo: string
  success: boolean
  message: string
}

export interface RawClipRetryResult {
  total: number
  successCount: number
  items: RawClipRetryItem[]
}

// 人工重试切clip（仅clip_failed状态的master允许，单次最多100条）
export const retryRawClip = (data: { rawDataNos: string[] }) => {
  return request.post<RawClipRetryResult>({ url: '/data/raw/retry-clip', data })
}
