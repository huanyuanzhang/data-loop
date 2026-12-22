import request from '@/config/axios'

// 上传文件响应 VO(对齐后端契约)
export interface UploadFileRespVO {
  id: number
  taskId: string
  eventId: string
  filePath: string
  fileName: string
  fileSize: number
  fileType: string
  /** 数据类型；log 类型支持通过 downloadUrl 下载 */
  dataType?: string
  /** 文件下载地址 */
  downloadUrl?: string
  sensorModulesJson: Record<string, string>[]
  checksum: string
  ossBucket: string
  ossKey: string
  uploadStatus: string
  etag: string
  errorMessage: string
  completedTime: string
}

// 上传文件分页查询参数(对齐后端契约)
export interface UploadFilePageParam extends PageParam {
  /** 事件 ID */
  eventId?: string
  /** 文件名,模糊匹配 */
  fileName?: string
  /** 数据类型 */
  dataType?: string
  /** 任务 ID */
  taskId?: string
  /** 上传状态 */
  uploadStatus?: string[]
}

// 分页查询上传文件列表
export const getUploadFilePage = (params: UploadFilePageParam) => {
  return request.get<PageResult<UploadFileRespVO[]>>({
    url: '/collection/trigger/files',
    params
  })
}
