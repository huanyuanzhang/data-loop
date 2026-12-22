import request from '@/config/axios'

// 上传任务响应 VO(对齐列表接口契约)
export interface UploadTaskRespVO {
  id: number
  taskId: string
  eventId: string
  vehicleId: string
  uploadPriority: string
  uploadStrategyJson: Record<string, string>
  stsMetaJson: Record<string, string>
  taskStatus: string
  totalFiles: number
  completedFiles: number
  failedFiles: number
  tenantId: number
  creator: string
  createTime: string
  updater: string
  updateTime: string
  deleted: boolean
  completedAt: string
}

// 上传任务分页查询参数(对齐后端契约)
export interface UploadTaskPageParam extends PageParam {
  /** 创建时间起始 */
  createTimeStart?: string
  /** 创建时间结束 */
  createTimeEnd?: string
  /** 事件 ID */
  eventId?: string
  /** 项目级别,例如 L4 */
  projectLevel?: string
  /** 任务 ID */
  taskId?: string
  /** 任务状态 */
  taskStatus?: string[]
  /** 车辆 ID */
  vehicleId?: string
}

// 分页查询上传任务列表
export const getUploadTaskPage = (params: UploadTaskPageParam) => {
  return request.get({ url: '/collection/trigger/tasks', params })
}

// 批量重发 STS Token(taskIds 为逗号分隔字符串)
export const refreshTaskToken = (taskIds: string) => {
  return request.post<UploadTaskRespVO[]>({
    url: '/collection/trigger/tasks/refresh-token',
    data: { taskIds }
  })
}
