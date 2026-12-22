import request from '../request'

// ====================== 类型定义 ======================

/** 需求分页查询参数 */
export interface RequirementPageReqVO {
  pageNo: number
  pageSize: number
  name?: string
  status?: RequirementStatus | ''
  requesterUserId?: string
}

/** 需求状态 */
export type RequirementStatus = 'CREATED' | 'RUNNING' | 'COMPLETED' | 'CLOSED'

/** 需求关联项目项 */
export interface RequirementProjectItem {
  projectCode: string
  specId: number
}

/** 需求关联项目响应 */
export interface RequirementProjectRespVO {
  id: number
  projectCode: string
  specId: number
}

/** 需求信息 */
export interface RequirementRespVO {
  id: number
  name: string
  requesterUserId: string
  description?: string
  /** 附件 BOS 地址（bos://bucket/key，需求相关文件） */
  attachmentUrl?: string
  status: RequirementStatus
  startTime?: string
  deliveryTime?: string
  createBy?: string
  createTime?: string
  updateBy?: string
  updateTime?: string
  projects: RequirementProjectRespVO[]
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

/** 新建需求 */
export interface RequirementCreateReqVO {
  name: string
  requesterUserId: string
  description?: string
  /** 附件 BOS 地址（bos://bucket/key，需求相关文件） */
  attachmentUrl?: string
  startTime?: string
  deliveryTime?: string
  projects: RequirementProjectItem[]
}

/** 编辑需求 */
export interface RequirementUpdateReqVO {
  requirementId: number
  name: string
  requesterUserId: string
  description?: string
  /** 附件 BOS 地址（bos://bucket/key，需求相关文件） */
  attachmentUrl?: string
  startTime?: string
  deliveryTime?: string
  projects: RequirementProjectItem[]
}

/** 发布需求 */
export interface RequirementPublishReqVO {
  requirementId: number
}

/** 完结需求 */
export interface RequirementCompleteReqVO {
  requirementId: number
}

/** 删除需求 */
export interface RequirementDeleteReqVO {
  requirementId: number
}

// ====================== 接口 ======================

/** 分页查询需求列表 */
export const getRequirementPage = (data: RequirementPageReqVO) => {
  return request.post<Result<PageResult<RequirementRespVO>>>({
    url: '/data-label/requirement/page',
    data
  })
}

/** 新建需求 */
export const createRequirement = (data: RequirementCreateReqVO) => {
  return request.post<Result<number>>({
    url: '/data-label/requirement/create',
    data
  })
}

/** 编辑需求 */
export const updateRequirement = (data: RequirementUpdateReqVO) => {
  return request.post<Result<boolean>>({
    url: '/data-label/requirement/update',
    data
  })
}

/** 发布需求 */
export const publishRequirement = (data: RequirementPublishReqVO) => {
  return request.post<Result<boolean>>({
    url: '/data-label/requirement/publish',
    data
  })
}

/** 完结需求 */
export const completeRequirement = (data: RequirementCompleteReqVO) => {
  return request.post<Result<boolean>>({
    url: '/data-label/requirement/complete',
    data
  })
}

/** 删除需求 */
export const deleteRequirement = (data: RequirementDeleteReqVO) => {
  return request.post<Result<boolean>>({
    url: '/data-label/requirement/delete',
    data
  })
}
