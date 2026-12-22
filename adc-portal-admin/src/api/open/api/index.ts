import request from '@/config/axios'

export interface ApiRespVO {
  id?: number
  apiCode: string
  name: string
  path: string
  method: string
  invokeType: 'HTTP' | 'FEIGN'
  serviceName?: string
  serviceUrl?: string
  timeoutMs?: number
  tenantCheck?: number
  publishedStatus?: number
  requestSchema?: string
  responseSchema?: string
  description?: string
  createTime?: string | number
}

export interface ApiSaveReqVO {
  id?: number
  apiCode: string
  name: string
  path: string
  method: string
  invokeType: 'HTTP' | 'FEIGN'
  serviceName?: string
  serviceUrl?: string
  timeoutMs?: number
  tenantCheck?: number
  requestSchema?: string
  responseSchema?: string
  description?: string
}

export type ApiCreateReqVO = Omit<ApiSaveReqVO, 'id' | 'apiCode'>

export interface ApiPageReqVO extends PageParam {
  name?: string
  path?: string
  method?: string
  invokeType?: string
  publishedStatus?: number
}

export const createApi = (data: ApiCreateReqVO) =>
  request.post<number>({ url: '/open/api/create', data })

export const getApi = (id: number) =>
  request.get<ApiRespVO>({ url: '/open/api/get', params: { id } })

export const getApiPage = (params: ApiPageReqVO) =>
  request.post<PageResult<ApiRespVO[]>>({ url: '/open/api/page', data: params })

export const publishApi = (id: number) =>
  request.put<boolean>({ url: '/open/api/publish', params: { id } })

export const unpublishApi = (id: number) =>
  request.put<boolean>({ url: '/open/api/unpublish', params: { id } })

export const updateApi = (data: ApiSaveReqVO) =>
  request.put<boolean>({ url: '/open/api/update', data })
