import request from '../request'

// ====================== 类型定义 ======================

/** Clip 状态 */
export type ClipStatus =
  | 'PARSING'
  | 'PARSED'
  | 'PARSE_FAILED'
  | 'LABELING'
  | 'LABELED'
  | 'CHECKING'
  | 'CHECKED'
  | 'REFLOWED'
  | 'DELIVERING'
  | 'DELIVERED'
  | 'DELIVERY_FAILED'
  | 'QCING'
  | 'QCED'
  | 'PASSED'
  | 'REJECTED'

/** Clip 分页查询参数（所有筛选条件均可空） */
export interface ClipPageReqVO {
  pageNo: number
  pageSize: number
  /** Clip 主键列表（可选导出：非空则仅导出这些行，其余筛选条件不传） */
  ids?: number[]
  /** 任务ID（精确，可空） */
  taskId?: number
  /** 需求ID（精确，可空；通过 task.requirement_id 关联筛选） */
  requirementId?: number
  /** 需求名称（模糊，可空） */
  requirementName?: string
  /** 任务名称（模糊，可空） */
  taskName?: string
  /** 项目编码（精确，可空） */
  projectCode?: string
  /** 项目名称（模糊，可空） */
  projectName?: string
  /** 批次编号（精确，可空；从批次页面跳转时会预填） */
  batchNo?: string
  /** Clip 编号列表（批量筛选，每个做模糊匹配，可空） */
  clipNos?: string[]
  /** PingCode 编号列表（批量筛选，每个做模糊匹配，可空） */
  pingCodeNos?: string[]
  /** 标注状态列表（多选批量筛选，可空） */
  statuses?: ClipStatus[]
  /** 送标时间范围-开始（含，可空） */
  sendTimeStart?: string
  /** 送标时间范围-结束（含，可空） */
  sendTimeEnd?: string
  /** 回流时间范围-开始（含，可空） */
  reflowTimeStart?: string
  /** 回流时间范围-结束（含，可空） */
  reflowTimeEnd?: string
  /** 交付日期范围-开始（含，可空） */
  deliveryDateStart?: string
  /** 交付日期范围-结束（含，可空） */
  deliveryDateEnd?: string
}

/** Clip 信息（包含联表查询填充的任务/项目信息） */
export interface ClipRespVO {
  id: number
  batchNo: string
  taskId?: number
  taskName?: string
  projectCode?: string
  projectName?: string
  /** 供应商名称（联表填充） */
  providerName?: string
  clipNo: string
  status: ClipStatus
  /** 最近一次解析失败原因（PARSE_FAILED 状态时有值，取 batch_clip.error_msg） */
  parseErrorMessage?: string
  gtVersion?: string
  gtPath?: string
  /** 送标时间（异步送流水线解析的时间） */
  sendTime?: string
  /** 回流时间（GT 回流的时间） */
  reflowTime?: string
  /** 交付日期（交付到 GT 数据集的日期，yyyy-MM-dd） */
  deliveryDate?: string
  /** Clip 原始数据地址（Pipeline 解析完成后回填） */
  clipRawData?: string
  /** 标注原始数据地址（Pipeline 解析完成后回填） */
  labelRawData?: string
  /** Clip 帧数（Pipeline 解析完成后回填） */
  frameCount?: number
  /** 标注帧数（Pipeline 解析完成后回填） */
  labelFrameCount?: number
  /** PingCode 编号（关联项目管理工具，存量由 dm_clip 刷入，后续交付时回写） */
  pingCodeNo?: string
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

/** 变更 Clip 状态请求 */
export interface ClipUpdateStatusReqVO {
  batchNo: string
  clipNo: string
  toStatus: ClipStatus
  remark?: string
}

/** Clip GT 历史记录 */
export interface ClipGtRespVO {
  gtVersion: string
  gtPath: string
  batchNo?: string
  providerCode?: string
  createTime?: string
  createBy?: string
}

/** 交付请求（按项目编码分组处理） */
export interface ClipAcceptExportReqVO {
  /** Clip ID 列表 */
  ids: number[]
  /** 交付日期（yyyy-MM-dd，可空；空视为未输入：未交付过默认当天，已交付过沿用上次） */
  deliveryDate?: string
  /** 交付用途：SIMULATION-仿真交付，PERCEPTION-感知交付（必选） */
  deliveryPurpose: 'SIMULATION' | 'PERCEPTION'
  /** 交付流水线ID（可空：空则不触发交付流水线，仅推送 GT 数据集） */
  pipelineId?: string
  /** 标签 CSV 文件内容（可空；列：clip_no, tag，一个 clip 可多行；后端按 clip_no 匹配存入明细 tags） */
  tagCsv?: string
}

/** 交付分组结果（单组失败不影响其他组） */
export interface ClipAcceptExportRespVO {
  /** 项目编码（taskType） */
  projectCode: string
  /** GT 数据集编号 */
  datasetNo?: string
  /** 本组导出的 Clip 数量 */
  clipCount: number
  /** 是否成功 */
  success: boolean
  /** 失败原因（成功时为空） */
  errorMsg?: string
}

/** Clip 交付记录（一次交付一条，按交付时间倒序） */
export interface ClipDeliveryRecordRespVO {
  /** 交付记录主表 ID */
  deliveryId: number
  /** Clip 编号（交付明细列表场景透出） */
  clipNo?: string
  /** 项目编码（交付明细列表场景透出） */
  projectCode?: string
  /** 交付用途：SIMULATION-仿真交付，PERCEPTION-感知交付（来自主表） */
  deliveryPurpose?: string
  /** 本次交付该 Clip 实际生效的交付日期（yyyy-MM-dd） */
  deliveryDate: string
  /** 交付状态：SUCCESS-交付成功，FAILED-交付失败，DELIVERING-交付中 */
  deliveryStatus?: string
  /** 交付失败原因（仅 FAILED 时返回） */
  errorMsg?: string
  /** 交付过程中的标签信息 */
  tags?: string[]
  /** Clip 推送路径（本次交付推送到 GT 数据集的路径） */
  pushAddr?: string
  /** 交付产物 zip 地址（流水线回调回填，未选流水线/回调未到时为空） */
  zipAddr?: string
  /** 实际处理数量（流水线回调回填，回调未携带时为空） */
  actualCount?: number
  /** 批次编号（冗余） */
  batchNo?: string
  /** 交付操作时间 */
  createTime?: string
  /** 操作人 */
  createBy?: string
}

/** Clip 交付记录主表（操作级，一次交付操作一条） */
export interface ClipDeliveryRecordMasterRespVO {
  /** 交付主表 ID（交付明细列表查询入参） */
  id: number
  /** 本次交付选中的 Clip 总数 */
  clipCount: number
  /** 交付用途：SIMULATION-仿真交付，PERCEPTION-感知交付 */
  deliveryPurpose?: string
  /** 交付记录涉及的项目编码（交付明细按项目去重，多个逗号分隔） */
  projectCodes?: string
  /** 交付成功 Clip 数 */
  successCount?: number
  /** 交付失败 Clip 数 */
  failedCount?: number
  /** 交付成功帧数（SUCCESS 明细 actual_count 求和，回调未携带帧数的 Clip 不计） */
  frameCount?: number
  /** 交付流水线实例编码（多实例逗号分隔，与实例状态同序；未触发流水线时为空） */
  instanceCodes?: string
  /** 交付流水线实例状态（多实例逗号分隔，与实例编码同序） */
  instanceStatuses?: string
  /** 操作人 */
  createBy?: string
  /** 操作时间 */
  createTime?: string
}

// ====================== 接口 ======================

/** 分页查询 Clip 列表（联表筛选：任务/项目/批次/Clip 编号/状态） */
export const getClipPage = (data: ClipPageReqVO) => {
  return request.post<Result<PageResult<ClipRespVO>>>({
    url: '/data-label/batch-clip/page',
    data
  })
}

/**
 * 导出 Clip 列表 CSV：ids 非空导出选中行（可选导出），否则按筛选条件全量导出（默认全量）
 * 响应为文件流（blob），拦截器直接返回 Blob
 */
export const exportClipCsv = (data: ClipPageReqVO) => {
  return request.post<Blob>({
    url: '/data-label/batch-clip/export-csv',
    data,
    responseType: 'blob'
  })
}

/**
 * 导出 odd 项目 Clip 数据 CSV（选中 ids 必传，多选跨页加入）
 * 响应为文件流（blob），拦截器直接返回 Blob
 */
export const exportOddClipCsv = (data: { ids: number[] }) => {
  return request.post<Blob>({
    url: '/data-label/batch-clip/export-odd-csv',
    data,
    responseType: 'blob'
  })
}

/** 变更 Clip 标注状态 */
export const updateClipStatus = (data: ClipUpdateStatusReqVO) => {
  return request.post<Result<boolean>>({
    url: '/data-label/batch-clip/update-status',
    data
  })
}

/** 标记无效：选中 Clip 批量置为无效（仅解析完成可置；无效 Clip 不参与交付与回流） */
export const invalidBatchClips = (data: { ids: number[] }) => {
  return request.post<Result<boolean>>({
    url: '/data-label/batch-clip/invalid',
    data
  })
}

/** 恢复无效：无效 Clip 批量恢复为解析完成 */
export const recoverBatchClips = (data: { ids: number[] }) => {
  return request.post<Result<boolean>>({
    url: '/data-label/batch-clip/invalid-recover',
    data
  })
}

/** 查询 Clip GT 历史记录 */
export const getClipGtHistory = (projectCode: string, clipNo: string) => {
  return request.post<Result<ClipGtRespVO[]>>({
    url: '/data-label/batch-clip/gt-history',
    params: { projectCode, clipNo }
  })
}

/** 交付：将选中 Clip 的真值数据交付到对应项目的 GT 数据集（按项目编码分组处理） */
export const acceptExportClips = (data: ClipAcceptExportReqVO) => {
  return request.post<Result<ClipAcceptExportRespVO[]>>({
    url: '/data-label/batch-clip/accept-export',
    data
  })
}

/** 查询 Clip 交付记录（按交付时间倒序） */
export const getClipDeliveryRecords = (projectCode: string, clipNo: string) => {
  return request.post<Result<ClipDeliveryRecordRespVO[]>>({
    url: '/data-label/batch-clip/delivery-records',
    params: { projectCode, clipNo }
  })
}

/** 分页查询交付记录主表（操作级，一次交付操作一条，按操作时间倒序；projectCode 按交付明细项目筛选） */
export const getDeliveryRecordPage = (pageNo: number, pageSize: number, projectCode?: string) => {
  return request.post<Result<{ list: ClipDeliveryRecordMasterRespVO[]; total: number }>>({
    url: '/data-label/batch-clip/delivery-record-page',
    params: { pageNo, pageSize, projectCode }
  })
}

/** 查询某次交付的交付明细列表（按 Clip 编号升序） */
export const getDeliveryRecordDetails = (deliveryId: number) => {
  return request.post<Result<ClipDeliveryRecordRespVO[]>>({
    url: '/data-label/batch-clip/delivery-record-details',
    params: { deliveryId }
  })
}

/** GT 回流记录主表 RespVO（操作级，一次回流接口调用一条） */
export interface ReflowRecordRespVO {
  id: number
  providerCode: string
  /** 回流项目编码（多项目逗号分隔） */
  projectCodes?: string
  groupCount?: number
  clipCount?: number
  /** 回流接口原始请求参数（JSON 字符串，不含供应商密钥，便于回溯） */
  requestParams?: string
  createTime?: string
  createBy?: string
}

/** 分页查询 GT 回流记录主表（操作级，按 id 倒序） */
export const getReflowRecordPage = (pageNo: number, pageSize: number, providerCode?: string) => {
  return request.post<Result<{ list: ReflowRecordRespVO[]; total: number }>>({
    url: '/data-label/batch-clip/reflow-record-page',
    params: { pageNo, pageSize, providerCode }
  })
}

/** GT 回流记录明细 RespVO（一次回流写入的 data_label_clip_gt 记录，reflow_record_id 关联） */
export interface ReflowRecordDetailRespVO {
  clipNo: string
  batchNo?: string
  projectCode?: string
  taskId?: number
  /** GT 文件地址（供应商回流传入的 gtPath） */
  gtPath?: string
  gtVersion?: string
  createTime?: string
}

/** 分页查询某次回流的明细（按 Clip 编号升序） */
export const getReflowRecordDetails = (reflowRecordId: number, pageNo: number, pageSize: number) => {
  return request.post<Result<{ list: ReflowRecordDetailRespVO[]; total: number }>>({
    url: '/data-label/batch-clip/reflow-record-details',
    params: { reflowRecordId, pageNo, pageSize }
  })
}
