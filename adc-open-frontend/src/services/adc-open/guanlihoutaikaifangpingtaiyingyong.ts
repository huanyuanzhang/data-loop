// @ts-ignore
/* eslint-disable */
import { request } from "@umijs/max";

/** 创建应用 自动生成 appKey/appSecret，完整密钥仅此次返回 POST /admin-api/open/app/create */
export async function createApp(
  body: API.AppSaveReqVO,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultAppSecretRespVO>(
    "/admin-api/open/app/create",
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

/** 应用详情 密钥仅展示后 4 位 GET /admin-api/open/app/get */
export async function getApp(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.getAppParams,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultAppRespVO>("/admin-api/open/app/get", {
    method: "GET",
    params: {
      ...params,
    },
    ...(options || {}),
  });
}

/** 应用分页 密钥仅展示后 4 位 POST /admin-api/open/app/page */
export async function pageApps(
  body: API.AppPageReqVO,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultPageResultAppRespVO>(
    "/admin-api/open/app/page",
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

/** 重置密钥 完整新密钥仅此次返回 PUT /admin-api/open/app/reset-secret */
export async function resetSecret(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.resetSecretParams,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultAppSecretRespVO>(
    "/admin-api/open/app/reset-secret",
    {
      method: "PUT",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 修改应用 业务标识不可变更 PUT /admin-api/open/app/update */
export async function updateApp(
  body: API.AppSaveReqVO,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultBoolean>("/admin-api/open/app/update", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    data: body,
    ...(options || {}),
  });
}

/** 启用/禁用应用 应用不允许删除，下线即禁用 PUT /admin-api/open/app/update-status */
export async function updateStatus1(
  body: API.AppStatusReqVO,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultBoolean>("/admin-api/open/app/update-status", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    data: body,
    ...(options || {}),
  });
}
