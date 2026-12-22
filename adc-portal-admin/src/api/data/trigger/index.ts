import request from '@/config/axios'

export interface VizDataItem {
  id: number
  vizNo: string
  type: string
  sourceType: string
  sourceId: string
  vizFormat: string
  vizDataPath: string
  vizDataVersion: string
  fileSize: number
  convertTool: string
  convertConfig: string
  convertStatus: string
  convertStartTime: number | string
  convertEndTime: number | string
  pipelineInstanceId: number
  pipelineInstanceCode: string
  pipelineTaskId: number
  createTime: number | string
  foxgloveUrl: string
}

export interface TriggerDataRespVO {
  id: number | undefined
  triggerDataNo: string
  triggerId: string
  triggerName: string
  eventId: string
  taskId: string
  vehicleId: string
  vin: string
  fileName: string
  fileType: string
  dataType: string
  filePath: string
  ossPath: string
  fileSize: number | undefined
  triggerTime: number | string | undefined
  pingCodeId: string
  pingCodeNo: string
  pingCodeUrl?: string
  createTime: string | number | undefined
  downloadUrl?: string | string[]
  downloadUrlList?: string | string[]
  vizDataList?: VizDataItem[]
}

export interface TriggerPageParam extends PageParam {
  triggerDataNo?: string
  triggerId?: string
  triggerName?: string
  eventId?: string
  taskId?: string
  vehicleId?: string
  vin?: string
  fileName?: string
  fileType?: string
  dataType?: string
  pingCodeId?: string
  pingCodeNo?: string
  triggerTimeStart?: string
  triggerTimeEnd?: string
  sortField?: string
  sortOrder?: 'asc' | 'desc' | ''
}

// 分页查询Trigger数据
export const getTriggerPage = (params: TriggerPageParam) => {
  return request.get({ url: '/data/trigger/page', params })
}