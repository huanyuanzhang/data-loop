import request from '../request'

// ====================== 类型定义 ======================

/** 项目管理分页查询参数 */
export interface ProjectPageReqVO {
  pageNo: number
  pageSize: number
  code?: string
  name?: string
  status?: 'ENABLED' | 'DISABLED' | ''
}

/** 项目规范 */
export interface SpecRespVO {
  id: number
  projectCode: string
  name: string
  version: string
  specUrl: string
  description?: string
  status: string
  createBy?: string
  createTime?: string
  updateTime?: string
}

/** 项目信息（含规范列表） */
export interface ProjectRespVO {
  id: number
  code: string
  name: string
  specVersion?: string
  description?: string
  status: 'ENABLED' | 'DISABLED'
  createBy?: string
  updateBy?: string
  createTime?: string
  updateTime?: string
  specs?: SpecRespVO[]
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

/** 新建项目（初始规范可选：未上传规范文件时 spec 字段均不传） */
export interface ProjectCreateReqVO {
  code: string
  name: string
  description?: string
  // 初始标注规范（可选）
  specName?: string
  specVersion?: string
  specUrl?: string
  specDescription?: string
}

/** 编辑项目 */
export interface ProjectUpdateReqVO {
  projectId: number
  name: string
  description?: string
}

/** 启停项目 */
export interface ProjectUpdateStatusReqVO {
  projectId: number
  status: 'ENABLED' | 'DISABLED'
}

/** 上传项目规范 */
export interface SpecUploadReqVO {
  projectCode: string
  name: string
  version: string
  specUrl: string
  description?: string
}

export interface SpecDeleteReqVO {
  projectCode: string
  specId: number
}

// ====================== 接口 ======================

/** 项目管理分页查询 */
export const getProjectPage = (data: ProjectPageReqVO) => {
  return request.post<Result<PageResult<ProjectRespVO>>>({
    url: '/data-label/project/page',
    data
  })
}

/** 创建项目 */
export const createProject = (data: ProjectCreateReqVO) => {
  return request.post<Result<number>>({
    url: '/data-label/project/create',
    data
  })
}

/** 编辑项目 */
export const updateProject = (data: ProjectUpdateReqVO) => {
  return request.post<Result<boolean>>({
    url: '/data-label/project/update',
    data
  })
}

/** 启停项目 */
export const updateProjectStatus = (data: ProjectUpdateStatusReqVO) => {
  return request.post<Result<boolean>>({
    url: '/data-label/project/update-status',
    data
  })
}

/** 上传项目规范 */
export const uploadProjectSpec = (data: SpecUploadReqVO) => {
  return request.post<Result<number>>({
    url: '/data-label/project/spec/upload',
    data
  })
}

/** 删除项目规范 */
export const deleteProjectSpec = (data: SpecDeleteReqVO) => {
  return request.post<Result<boolean>>({
    url: '/data-label/project/spec/delete',
    data
  })
}
