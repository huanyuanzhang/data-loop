import request from '@/config/axios'

export interface AppRespVO {
  id?: number
  appCode: string
  appName: string
  appKey?: string
  appSecret?: string
  enabledStatus?: number
  description?: string
  creator?: string
  createTime?: string | number
  updater?: string
  updateTime?: string | number
}

export interface AppSecretRespVO {
  appId?: number
  appCode?: string
  appKey: string
  appSecret: string
}

export interface AppSaveReqVO {
  id?: number
  appCode: string
  appName: string
  description?: string
}

export type AppCreateReqVO = Omit<AppSaveReqVO, 'id' | 'appCode'>

export interface AppPageReqVO extends PageParam {
  appName?: string
  appCode?: string
  enabledStatus?: number
}

export interface AppStatusReqVO {
  id: number
  enabledStatus: number
}

export const createApp = (data: AppCreateReqVO) =>
  request.post<AppSecretRespVO>({ url: '/open/app/create', data })

export const getApp = (id: number) =>
  request.get<AppRespVO>({ url: '/open/app/get', params: { id } })

export const getAppPage = (params: AppPageReqVO) =>
  request.post<PageResult<AppRespVO[]>>({ url: '/open/app/page', data: params })

export const resetAppSecret = (id: number) =>
  request.put<AppSecretRespVO>({ url: '/open/app/reset-secret', params: { id } })

export const updateApp = (data: AppSaveReqVO) =>
  request.put<boolean>({ url: '/open/app/update', data })

export const updateAppStatus = (data: AppStatusReqVO) =>
  request.put<boolean>({ url: '/open/app/update-status', data })
