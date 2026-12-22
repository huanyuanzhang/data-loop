import request from '@/config/axios'
import type { UploadTaskRespVO } from '@/api/trigger/uploadTask'

// 事件中心文件项(列表 fileListJson 元素结构为 Record<string, string>,此处仅声明常用字段)
export interface EventFileItem {
  fileName?: string
  fileSize?: string
  fileType?: string
  ossKey?: string
  status?: string
  etag?: string
  [property: string]: any
}

export interface DriverAudioRecordVO {
  vin?: string
  startTime?: string
  endTime?: string
  triggerType?: number
  platoonState?: number
  vehicleRole?: number
  durationDisplay?: string
  fileSizeDisplay?: string
  fileName?: string
  destObjectKey?: string
  downloadUrl?: string
  /** 裸 PCM 原始参数；当前 CDCU 录音统一按 8kHz、16-bit、单声道封装 WAV */
  sampleRate?: number
  bitDepth?: number
  channels?: number
  littleEndian?: boolean
}

// 事件中心列表响应 VO(对齐列表接口契约)
export interface TriggerEventRespVO {
  id: number
  eventId: string
  vehicleId: string
  vehicleType?: string
  softwareVersion?: Record<string, string>
  triggerId: string
  triggerName: string
  configId: string
  configVersion: number
  triggerTime: string
  priority: string
  sceneDesc: string
  vehicleStateJson: Record<string, string>
  fileListJson: EventFileItem[]
  audioRecordsJson?: DriverAudioRecordVO[]
  eventStatus: string
  pingcodeId: string
  pingcodeNo: string
  pingcodeUrl: string
  pingcodeCreateReason: string
  uploadTaskCreated: boolean
  createTime: string
  updateTime: string
  deleted: boolean
}

// 事件详情 - 文件类型统计
export interface EventDetailFileType {
  fileType: string
  count: number
  totalSize: number
  totalSizeText: string
}

// 事件详情 - 历史记录项
export interface EventDetailHistory {
  message: string
  occurredAt: number
  /** 日志级别；历史数据可能不存在，前端默认按 info 展示 */
  level?: 'info' | 'success' | 'warning' | 'error'
}

// 事件详情响应 VO(对齐详情接口契约,字段更丰富)
export interface TriggerEventDetailRespVO {
  eventId: string
  vehicleId: string
  triggerId: string
  triggerName: string
  configId: string
  configVersion: number
  configSummary: string
  triggerTime: number
  priority: string
  sceneDesc: string
  eventStatus: string
  vehicleState: Record<string, string>
  /** 事件触发时的车端软件版本，键由后端动态返回 */
  softwareVersion?: Record<string, string>
  pingcodeId: string
  pingcodeNo: string
  pingcodeUrl: string
  pingcodeCreateReason: string
  fileCount: number
  fileSummary: string
  fileTypes: EventDetailFileType[]
  /** 事件关联的 CDCU 语音记录；兼容列表/新版详情字段名 */
  audioRecordsJson?: DriverAudioRecordVO[]
  /** 兼容接口文档中的详情字段名 */
  audioRecords?: DriverAudioRecordVO[]
  histories: EventDetailHistory[]
}

// 事件中心分页查询参数(对齐后端契约)
export interface EventPageParam extends PageParam {
  /** 事件 ID */
  eventId?: string
  /** 创建时间起始 */
  createTimeStart?: string
  /** 创建时间结束 */
  createTimeEnd?: string
  /** 事件状态 */
  eventStatus?: string[]
  /** Trigger ID 列表 */
  triggerIds?: string[]
  /** 车辆 ID，多个值以英文逗号分隔 */
  vehicleIds?: string
  /** 事件触发时对应车型 */
  vehicleType?: string
  /** 事件触发时对应软件版本 */
  softwareVersion?: string
}

// 分页查询 Trigger 事件列表
export const getEventPage = (params: EventPageParam) => {
  return request.get({ url: '/collection/trigger/events', params })
}

// 查询 Trigger 事件详情
export const getEventDetail = (eventId: string) => {
  return request.get<TriggerEventDetailRespVO>({
    url: '/collection/trigger/events/' + eventId + '/detail'
  })
}

// 根据事件重新创建上传任务
export const retryEventUploadTask = (eventId: string) => {
  return request.post<UploadTaskRespVO>({
    url: `/collection/trigger/trigger-events/${encodeURIComponent(eventId)}/upload-task`
  })
}

/** 按指定文件路径重新下发待上传文件列表 */
export const resendEventFiles = (eventId: string, filePaths: string[]) => {
  return request.post<UploadTaskRespVO>({
    url: `/collection/trigger/trigger-events/${encodeURIComponent(eventId)}/resend-files`,
    data: { filePaths }
  })
}

/** 不等待全部文件上传完成，将当前已完成文件立即合并入湖 */
export const manualSendDataLake = (eventId: string) => {
  return request.post<number>({
    url: `/collection/trigger/trigger-events/${encodeURIComponent(eventId)}/send-data-lake`
  })
}

/** 按事件维度批量重发 STS Token(eventIds 为逗号分隔字符串) */
export const refreshTokenByEvents = (eventIds: string) => {
  return request.post<UploadTaskRespVO[]>({
    url: '/collection/trigger/tasks/refresh-token-by-events',
    data: { eventIds }
  })
}
