import request from '../request'

// ====================== 类型定义 ======================

/** 任务分页查询参数 */
export interface TaskPageReqVO {
  pageNo: number
  pageSize: number
  name?: string
  status?: TaskStatus | ''
  requirementId?: number
  projectCode?: string
}

/** 任务状态 */
export type TaskStatus = 'DRAFT' | 'RUNNING' | 'COMPLETED'

/** 任务信息 */
export interface TaskRespVO {
  id: number
  requirementId?: number
  requirementName?: string
  name: string
  projectCode: string
  projectName?: string
  specId: number
  datasetNo?: string
  datasetVersion?: string
  status: TaskStatus
  /** 标注类型：AUTO_LABEL-自动标注 MANUAL_LABEL-人工标注 */
  labelType?: string
  startTime?: string
  endTime?: string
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

/** 创建任务 */
export interface TaskCreateReqVO {
  requirementId?: number
  name: string
  projectCode: string
  specId: number
  /** 标注类型：AUTO_LABEL-自动标注 MANUAL_LABEL-人工标注（默认 MANUAL_LABEL） */
  labelType?: string
  datasetNo?: string
  datasetVersion?: string
  startTime?: string
  endTime?: string
}

/** 编辑任务 */
export interface TaskUpdateReqVO {
  taskId: number
  name: string
  startTime?: string
  endTime?: string
  datasetNo?: string
  datasetVersion?: string
}

/** 提交任务（对任务下唯一草稿批次做状态与配置变更，不创建新批次） */
export interface TaskSubmitReqVO {
  taskId: number
  providerCode: string
  datasetNo: string
  datasetVersion: string
  /** 处理流水线ID（手动选择；空则后端回落配置默认值） */
  pipelineId?: string
  /** 抽帧帧数（透传给流水线 key=frame_sample_every；空则不传） */
  frameSampleEvery?: number
}

/** 完结任务 */
export interface TaskCompleteReqVO {
  taskId: number
}

/** 追加数据（向已 RUNNING 任务追加新批次） */
export interface TaskAppendReqVO {
  taskId: number
  providerCode: string
  datasetNo: string
  datasetVersion: string
  clipNos?: string[]
  /** 处理流水线ID（手动选择；空则后端回落配置默认值） */
  pipelineId?: string
  /** 抽帧帧数（透传给流水线 key=frame_sample_every；空则不传） */
  frameSampleEvery?: number
}

/** 删除任务 */
export interface TaskDeleteReqVO {
  taskId: number
}

// ====================== 接口 ======================

/** 分页查询任务列表 */
export const getTaskPage = (data: TaskPageReqVO) => {
  return request.post<Result<PageResult<TaskRespVO>>>({
    url: '/data-label/task/page',
    data
  })
}

/** 创建任务 */
export const createTask = (data: TaskCreateReqVO) => {
  return request.post<Result<number>>({
    url: '/data-label/task/create',
    data
  })
}

/** 编辑任务 */
export const updateTask = (data: TaskUpdateReqVO) => {
  return request.post<Result<boolean>>({
    url: '/data-label/task/update',
    data
  })
}

/** 提交任务 */
export const submitTask = (data: TaskSubmitReqVO) => {
  return request.post<Result<boolean>>({
    url: '/data-label/task/submit',
    data
  })
}

/** 完结任务 */
export const completeTask = (data: TaskCompleteReqVO) => {
  return request.post<Result<boolean>>({
    url: '/data-label/task/complete',
    data
  })
}

/** 追加数据（向已 RUNNING 任务追加新批次） */
export const appendTask = (data: TaskAppendReqVO) => {
  return request.post<Result<number>>({
    url: '/data-label/task/append',
    data
  })
}

/** 删除任务 */
export const deleteTask = (data: TaskDeleteReqVO) => {
  return request.post<Result<boolean>>({
    url: '/data-label/task/delete',
    data
  })
}
