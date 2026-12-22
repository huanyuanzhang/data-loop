// @ts-ignore
/* eslint-disable */
import { request } from "@umijs/max";

/** 授予应用服务组权限 POST /admin-api/open/authorization/app-service-group/grant */
export async function grantServiceGroup(
  body: API.AppServiceGroupGrantReqVO,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultBoolean>(
    "/admin-api/open/authorization/app-service-group/grant",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      data: body,
      ...(options || {}),
    }
  );
}

/** 应用已授权的服务组列表 GET /admin-api/open/authorization/app-service-group/list */
export async function listServiceGroups(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.listServiceGroupsParams,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultListAppServiceGroupRespVO>(
    "/admin-api/open/authorization/app-service-group/list",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 撤销应用服务组权限 DELETE /admin-api/open/authorization/app-service-group/revoke */
export async function revokeServiceGroup(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.revokeServiceGroupParams,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultBoolean>(
    "/admin-api/open/authorization/app-service-group/revoke",
    {
      method: "DELETE",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 授予应用租户权限 授权前校验租户合法性 POST /admin-api/open/authorization/app-tenant/grant */
export async function grantTenant(
  body: API.AppTenantGrantReqVO,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultBoolean>(
    "/admin-api/open/authorization/app-tenant/grant",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      data: body,
      ...(options || {}),
    }
  );
}

/** 应用已授权的租户列表 GET /admin-api/open/authorization/app-tenant/list */
export async function listTenants(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.listTenantsParams,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultListAppTenantRespVO>(
    "/admin-api/open/authorization/app-tenant/list",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 撤销应用租户权限 DELETE /admin-api/open/authorization/app-tenant/revoke */
export async function revokeTenant(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.revokeTenantParams,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultBoolean>(
    "/admin-api/open/authorization/app-tenant/revoke",
    {
      method: "DELETE",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}
