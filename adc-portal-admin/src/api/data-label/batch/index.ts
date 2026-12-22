import request from '../request'

// ====================== 类型定义 ======================

/** 批次状态 */
export type BatchStatus =
  | 'DRAFT'
  | 'PARSING'
  | 'PARSED'
  | 'PARSE_FAILED'
  | 'PARTIAL_SUCCESS'
  | 'SENT'
  | 'COMPLETED'

/** 批次分页查询参数 */
export interface BatchPageReqVO {
  pageNo: number
  pageSize: number
  batchNo?: string
  taskId?: number
  taskName?: string
  projectCode?: string
  requirementId?: number
  providerCode?: string
  providerName?: string
  status?: BatchStatus | ''
}

/** 批次信息 */
export interface BatchRespVO {
  id: number
  batchNo?: string
  taskId: number
  taskName?: string
  projectCode?: string
  projectName?: string
  requirementId?: number
  requirementName?: string
  providerCode?: string
  providerName?: string
  datasetNo: string
  datasetVersion: string
  status: BatchStatus
  clipCount: number
  /** 批次内解析成功 Clip 数量（口径：状态不在 PENDING/PARSING/PARSE_FAILED） */
  successClipCount?: number
  /** 批次内 Clip 帧数汇总（解析成功口径） */
  frameCount?: number
  /** 批次内 Clip 标注帧数汇总（解析成功口径） */
  labelFrameCount?: number
  /** 送标JSON文件HTTP链接（后端已转预签URL） */
  labelJsonUrl?: string
  createBy?: string
  createTime?: string
  updateBy?: string
  updateTime?: string
}

/** 分页结果 */
export interface PageResult<T> {
  total: number
  list: T[]
}

/** 统一响应 Result<T> */
export interface Result<T> {
  code: number
  msg: string
  data: T
}

/** 批量配置供应商请求 */
export interface BatchBatchDispatchProviderReqVO {
  batchIds: number[]
  providerCode: string
}

/** 单个配置供应商请求 */
export interface BatchDispatchSupplierReqVO {
  batchId: number
  providerCode: string
}

/** 流水线运行记录 */
export interface PipelineRunLogRespVO {
  id: number
  /** 业务编号（批次编号） */
  businessNo?: string
  /** 业务类型：BATCH_SEND-批次送标 / BATCH_DELIVERY-批次交付 */
  businessType?: string
  /** Pipeline ID */
  pipelineId?: string
  /** 流水线平台返回的实例编码 */
  instanceCode?: string
  /** 请求参数（JSON） */
  requestParam?: string
  /** 运行状态：PENDING / RUNNING / SUCCESS / FAILED */
  status: string
  /** 触发方式：AUTO / MANUAL */
  type: string
  /** 错误信息 */
  errorMessage?: string
  createTime?: string
  updateTime?: string
}

// ====================== 接口 ======================

/** 分页查询批次列表 */
export const getBatchPage = (data: BatchPageReqVO) => {
  return request.post<Result<PageResult<BatchRespVO>>>({
    url: '/data-label/batch/page',
    data
  })
}

/** 单个配置供应商 */
export const dispatchSupplier = (data: BatchDispatchSupplierReqVO) => {
  return request.post<Result<boolean>>({
    url: '/data-label/batch/dispatch-supplier',
    data
  })
}

/** 批量配置供应商 */
export const batchDispatchProvider = (data: BatchBatchDispatchProviderReqVO) => {
  return request.post<Result<boolean>>({
    url: '/data-label/batch/batch-dispatch-provider',
    data
  })
}

/** 查询批次的流水线运行记录列表（businessNo 即 batchNo，复用任务模块接口） */
export const getPipelineRunLogs = (batchNo: string) => {
  return request.post<Result<PipelineRunLogRespVO[]>>({
    url: '/data-label/task/pipeline-run-logs',
    data: { businessNo: batchNo }
  })
}

/** 批次重跑（仅解析失败/部分成功批次允许，只重跑解析失败的 Clip） */
export const rerunBatchFailed = (batchNo: string) => {
  return request.post<Result<number>>({
    url: '/data-label/batch/rerun-failed',
    data: { batchNo }
  })
}
