// @ts-ignore
/* eslint-disable */
import { request } from "@umijs/max";

/** 创建 API 初始为草稿状态 POST /admin-api/open/api/create */
export async function createApi(
  body: API.ApiSaveReqVO,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultLong>("/admin-api/open/api/create", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    data: body,
    ...(options || {}),
  });
}

/** API 详情 GET /admin-api/open/api/get */
export async function getApi(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.getApiParams,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultApiRespVO>("/admin-api/open/api/get", {
    method: "GET",
    params: {
      ...params,
    },
    ...(options || {}),
  });
}

/** API 分页 POST /admin-api/open/api/page */
export async function pageApis(
  body: API.ApiPageReqVO,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultPageResultApiRespVO>(
    "/admin-api/open/api/page",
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

/** 发布 API 发布前校验转发目标完整性 PUT /admin-api/open/api/publish */
export async function publishApi(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.publishApiParams,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultBoolean>("/admin-api/open/api/publish", {
    method: "PUT",
    params: {
      ...params,
    },
    ...(options || {}),
  });
}

/** 下架 API 下架后可重新发布 PUT /admin-api/open/api/unpublish */
export async function unpublishApi(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.unpublishApiParams,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultBoolean>("/admin-api/open/api/unpublish", {
    method: "PUT",
    params: {
      ...params,
    },
    ...(options || {}),
  });
}

/** 修改 API 业务标识不可变更 PUT /admin-api/open/api/update */
export async function updateApi(
  body: API.ApiSaveReqVO,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultBoolean>("/admin-api/open/api/update", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    data: body,
    ...(options || {}),
  });
}
