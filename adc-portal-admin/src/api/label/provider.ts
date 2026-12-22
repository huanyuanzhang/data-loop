import request from './request'

/** 供应商分页查询 */
export const getProviderPage = (data: any) => {
  return request.post({ url: '/dl/provider/page', data })
}

/** 获取供应商详情 */
export const getProvider = (id: number) => {
  return request.get({ url: '/dl/provider/get', params: { id } })
}

/** 创建供应商 */
export const createProvider = (data: any) => {
  return request.post({ url: '/dl/provider/create', data })
}

/** 更新供应商 */
export const updateProvider = (id: number, data: any) => {
  return request.put({ url: '/dl/provider/update', data, params: { id } })
}

/** 删除供应商 */
export const deleteProvider = (id: number) => {
  return request.delete({ url: '/dl/provider/delete', params: { id } })
}

/** 启用/禁用供应商 */
export const updateProviderStatus = (id: number, status: string) => {
  return request.put({ url: '/dl/provider/update-status', params: { id, status } })
}

/** 获取所有启用的供应商 */
export const getEnabledProviders = () => {
  return request.get({ url: '/dl/provider/enabled-list' })
}
