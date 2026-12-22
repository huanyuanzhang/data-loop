import request from '../request'

// ====================== 类型定义 ======================

/** 供应商分页查询参数 */
export interface ProviderPageReqVO {
  pageNo: number
  pageSize: number
  code?: string
  name?: string
  status?: 'ENABLED' | 'DISABLED' | ''
}

/** 供应商信息 */
export interface ProviderRespVO {
  id: number
  code: string
  name: string
  contactName?: string
  contactPhone?: string
  email?: string
  description?: string
  /** 供应商配置信息（JSON 格式，含钉钉通知配置 dingtalkWebhook / dingtalkSecret） */
  configInfo?: string
  /** 供应商密钥（服务端生成，Open API 调用时与 providerCode 配对校验） */
  providerSecret?: string
  status: 'ENABLED' | 'DISABLED'
  createBy?: string
  updateBy?: string
  createTime?: string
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

/** 创建供应商（密钥由前端生成传入） */
export interface ProviderCreateReqVO {
  code: string
  name: string
  contactName?: string
  contactPhone?: string
  email?: string
  description?: string
  /** 供应商配置信息（JSON 格式，钉钉通知配置以 dingtalkWebhook / dingtalkSecret 键合入） */
  configInfo?: string
  providerSecret: string
}

/** 编辑供应商（密钥不可编辑） */
export interface ProviderUpdateReqVO {
  providerId: number
  name: string
  contactName?: string
  contactPhone?: string
  email?: string
  description?: string
  /** 供应商配置信息（JSON 格式，钉钉通知配置以 dingtalkWebhook / dingtalkSecret 键合入） */
  configInfo?: string
}

/** 启停供应商 */
export interface ProviderUpdateStatusReqVO {
  providerId: number
  status: 'ENABLED' | 'DISABLED'
}

/** 删除供应商 */
export interface ProviderDeleteReqVO {
  providerId: number
}

/** 重置供应商密钥（新密钥由前端生成传入，旧密钥立即失效） */
export interface ProviderResetSecretReqVO {
  providerId: number
  providerSecret: string
}

// ====================== 接口 ======================

/** 分页查询供应商 */
export const getProviderPage = (data: ProviderPageReqVO) => {
  return request.post<Result<PageResult<ProviderRespVO>>>({
    url: '/data-label/provider/page',
    data
  })
}

/** 创建供应商 */
export const createProvider = (data: ProviderCreateReqVO) => {
  return request.post<Result<number>>({
    url: '/data-label/provider/create',
    data
  })
}

/** 编辑供应商 */
export const updateProvider = (data: ProviderUpdateReqVO) => {
  return request.post<Result<boolean>>({
    url: '/data-label/provider/update',
    data
  })
}

/** 启停供应商 */
export const updateProviderStatus = (data: ProviderUpdateStatusReqVO) => {
  return request.post<Result<boolean>>({
    url: '/data-label/provider/update-status',
    data
  })
}

/** 重置供应商密钥（新密钥由前端生成传入） */
export const resetProviderSecret = (data: ProviderResetSecretReqVO) => {
  return request.post<Result<boolean>>({
    url: '/data-label/provider/reset-secret',
    data
  })
}

/** 删除供应商（逻辑删除） */
export const deleteProvider = (data: ProviderDeleteReqVO) => {
  return request.post<Result<boolean>>({
    url: '/data-label/provider/delete',
    data
  })
}
