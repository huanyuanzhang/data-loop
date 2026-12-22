// @ts-ignore
/* eslint-disable */
import { request } from "@umijs/max";

/** 向服务组添加 API POST /admin-api/open/service-group/add-api */
export async function addApiToGroup(
  body: API.ServiceGroupApiReqVO,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultBoolean>(
    "/admin-api/open/service-group/add-api",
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

/** 服务组下的 API 列表 GET /admin-api/open/service-group/api-list */
export async function listApisByGroup(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.listApisByGroupParams,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultListApiRespVO>(
    "/admin-api/open/service-group/api-list",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 创建服务组 POST /admin-api/open/service-group/create */
export async function createGroup(
  body: API.ServiceGroupSaveReqVO,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultLong>("/admin-api/open/service-group/create", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    data: body,
    ...(options || {}),
  });
}

/** 服务组详情 GET /admin-api/open/service-group/get */
export async function getGroup(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.getGroupParams,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultServiceGroupRespVO>(
    "/admin-api/open/service-group/get",
    {
      method: "GET",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 服务组分页 POST /admin-api/open/service-group/page */
export async function pageGroups(
  body: API.ServiceGroupPageReqVO,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultPageResultServiceGroupRespVO>(
    "/admin-api/open/service-group/page",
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

/** 从服务组移除 API DELETE /admin-api/open/service-group/remove-api */
export async function removeApiFromGroup(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.removeApiFromGroupParams,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultBoolean>(
    "/admin-api/open/service-group/remove-api",
    {
      method: "DELETE",
      params: {
        ...params,
      },
      ...(options || {}),
    }
  );
}

/** 修改服务组 PUT /admin-api/open/service-group/update */
export async function updateGroup(
  body: API.ServiceGroupSaveReqVO,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultBoolean>(
    "/admin-api/open/service-group/update",
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      data: body,
      ...(options || {}),
    }
  );
}

/** 启用/禁用服务组 服务组不允许删除，下线即禁用；禁用后组内 API 对所有应用立即不可调用 PUT /admin-api/open/service-group/update-status */
export async function updateStatus(
  body: API.ServiceGroupStatusReqVO,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultBoolean>(
    "/admin-api/open/service-group/update-status",
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      data: body,
      ...(options || {}),
    }
  );
}
