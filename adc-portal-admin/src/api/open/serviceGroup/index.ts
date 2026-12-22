import request from '@/config/axios'
import type { ApiRespVO } from '@/api/open/api'

export interface ServiceGroupRespVO {
  id?: number
  name: string
  description?: string
  enabledStatus?: number
  createTime?: string | number
}

export interface ServiceGroupSaveReqVO {
  id?: number
  name: string
  description?: string
}

export interface ServiceGroupPageReqVO extends PageParam {
  name?: string
}

export interface ServiceGroupStatusReqVO {
  id: number
  enabledStatus: number
}

export const createServiceGroup = (data: ServiceGroupSaveReqVO) =>
  request.post<number>({ url: '/open/service-group/create', data })

export const getServiceGroup = (id: number) =>
  request.get<ServiceGroupRespVO>({ url: '/open/service-group/get', params: { id } })

export const getServiceGroupPage = (params: ServiceGroupPageReqVO) =>
  request.post<PageResult<ServiceGroupRespVO[]>>({
    url: '/open/service-group/page',
    data: params
  })

export const updateServiceGroup = (data: ServiceGroupSaveReqVO) =>
  request.put<boolean>({ url: '/open/service-group/update', data })

export const updateServiceGroupStatus = (data: ServiceGroupStatusReqVO) =>
  request.put<boolean>({ url: '/open/service-group/update-status', data })

export const listGroupApis = (groupId: number) =>
  request.get<ApiRespVO[]>({ url: '/open/service-group/api-list', params: { groupId } })

export const addApiToGroup = (groupId: number, apiId: number) =>
  request.post<boolean>({ url: '/open/service-group/add-api', data: { groupId, apiId } })

export const removeApiFromGroup = (groupId: number, apiId: number) =>
  request.delete<boolean>({ url: '/open/service-group/remove-api', params: { groupId, apiId } })
