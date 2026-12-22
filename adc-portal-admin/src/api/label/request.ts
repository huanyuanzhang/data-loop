/**
 * 数据标注模块专用请求实例
 * adc-label 后端直接返回原始对象（无 CommonResult 包装），
 * 需跳过默认 axios 的二次 .data 解包，直接使用 service 实例
 */
import { service } from '@/config/axios/service'
import { config } from '@/config/axios/config'

const { default_headers } = config

const rawRequest = (option: any) => {
  const { headersType, headers, data, ...otherOption } = option
  // FormData 时不设置 Content-Type，让 axios 自动设置（含 boundary）
  const contentType = headersType || (data instanceof FormData ? undefined : default_headers)
  return service({
    ...otherOption,
    data,
    headers: {
      ...(contentType ? { 'Content-Type': contentType } : {}),
      ...headers
    }
  })
}

const labelRequest = {
  get: <T = any>(option: any) => {
    return rawRequest({ method: 'GET', ...option }) as Promise<T>
  },
  post: <T = any>(option: any) => {
    return rawRequest({ method: 'POST', ...option }) as Promise<T>
  },
  put: <T = any>(option: any) => {
    return rawRequest({ method: 'PUT', ...option }) as Promise<T>
  },
  delete: <T = any>(option: any) => {
    return rawRequest({ method: 'DELETE', ...option }) as Promise<T>
  }
}

export default labelRequest
