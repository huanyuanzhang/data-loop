import axios, { AxiosError, type AxiosRequestConfig, type AxiosResponse } from 'axios'
import { getWujieProps, isEmbedded, resolveApiBase } from '../runtime'
import type { ApiEnvelope } from '../types'

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly code = 'UNKNOWN_ERROR',
    public readonly requestId?: string,
    public readonly status?: number,
    public readonly data?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export const http = axios.create({
  baseURL: resolveApiBase(),
  timeout: 120_000,
  headers: { 'Content-Type': 'application/json' },
})

// 嵌入态注入门户门禁卡；独立调试台（无 $wujie）不带头，行为与改造前一致
http.interceptors.request.use((config) => {
  if (isEmbedded()) {
    const token = getWujieProps().getAccessToken?.()
    if (token) config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

// 401 单飞刷新：并发 401 共享同一次 refreshAccessToken，刷新后重试一次
let refreshInFlight: Promise<unknown> | null = null

export function refreshAccessTokenOnce(): Promise<unknown> {
  if (!refreshInFlight) {
    const refresher = getWujieProps().refreshAccessToken
    refreshInFlight = (refresher ? Promise.resolve().then(() => refresher()) : Promise.reject(new Error('宿主未提供 refreshAccessToken')))
      .finally(() => {
        refreshInFlight = null
      })
  }
  return refreshInFlight
}

export const __testResetRefreshInFlight = () => {
  refreshInFlight = null
}

http.interceptors.response.use(
  (response: AxiosResponse<ApiEnvelope<unknown>>) => {
    const envelope = response.data
    if (!envelope || typeof envelope !== 'object' || typeof envelope.success !== 'boolean') {
      throw new ApiError('服务返回了无法识别的数据格式', 'INVALID_RESPONSE', undefined, response.status)
    }
    if (!envelope.success) {
      throw new ApiError(
        envelope.message || '请求失败',
        envelope.code,
        envelope.requestId,
        response.status,
        envelope.data,
      )
    }
    response.data = envelope.data as never
    return response
  },
  async (error: AxiosError<ApiEnvelope<unknown>> | ApiError) => {
    if (error instanceof ApiError) {
      return Promise.reject(error)
    }
    const config = error.config as (AxiosRequestConfig & { _retriedAfterRefresh?: boolean }) | undefined
    if (error.response?.status === 401 && isEmbedded() && config && !config._retriedAfterRefresh) {
      config._retriedAfterRefresh = true
      try {
        await refreshAccessTokenOnce()
        return await http.request(config)
      } catch {
        // 刷新失败或重试仍未过门禁：按原始 401 统一包装抛出
      }
    }
    const status = error.response?.status
    const envelope = error.response?.data
    return Promise.reject(
      new ApiError(
        envelope?.message || (status ? `请求失败（HTTP ${status}）` : '网络连接失败，请稍后重试'),
        envelope?.code || error.code || 'NETWORK_ERROR',
        envelope?.requestId,
        status,
        envelope?.data,
      ),
    )
  },
)

export function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '发生未知错误'
}
