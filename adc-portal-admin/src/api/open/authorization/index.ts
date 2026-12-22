import request from '@/config/axios'

export interface AppServiceGroupRespVO {
  groupId?: number
  groupName?: string
  expireAt?: string | number
  createTime?: string | number
}

export interface AppTenantRespVO {
  tenantId?: number
  expireAt?: string | number
  createTime?: string | number
}

export interface GrantServiceGroupReqVO {
  appId: number
  groupId: number
  expireAt?: string
}

export interface GrantTenantReqVO {
  appId: number
  tenantId: number
  expireAt?: string
}

export const grantServiceGroup = (data: GrantServiceGroupReqVO) =>
  request.post<boolean>({ url: '/open/authorization/app-service-group/grant', data })

export const listServiceGroups = (appId: number) =>
  request.get<AppServiceGroupRespVO[]>({
    url: '/open/authorization/app-service-group/list',
    params: { appId }
  })

export const revokeServiceGroup = (appId: number, groupId: number) =>
  request.delete<boolean>({
    url: '/open/authorization/app-service-group/revoke',
    params: { appId, groupId }
  })

export const grantTenant = (data: GrantTenantReqVO) =>
  request.post<boolean>({ url: '/open/authorization/app-tenant/grant', data })

export const listTenants = (appId: number) =>
  request.get<AppTenantRespVO[]>({
    url: '/open/authorization/app-tenant/list',
    params: { appId }
  })

export const revokeTenant = (appId: number, tenantId: number) =>
  request.delete<boolean>({
    url: '/open/authorization/app-tenant/revoke',
    params: { appId, tenantId }
  })
