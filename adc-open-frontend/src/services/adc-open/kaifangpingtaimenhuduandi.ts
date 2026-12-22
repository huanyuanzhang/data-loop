// @ts-ignore
/* eslint-disable */
import { request } from "@umijs/max";

/** API 详情 公开接口，无需签名；按 apiCode 返回已发布 API 的详情，含入参与出参定义；apiCode 不存在或 API 未发布返回 1001008001 GET /web/api-detail */
export async function getPublishedApiDetail(
  // 叠加生成的Param类型 (非body参数swagger默认没有生成对象)
  params: API.getPublishedApiDetailParams,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultPublicApiDetailRespVO>("/web/api-detail", {
    method: "GET",
    params: {
      ...params,
    },
    ...(options || {}),
  });
}

/** 已发布 API 目录 公开接口，无需签名；分页与筛选条件通过 JSON 请求体传入；每项携带所属服务组；不返回服务地址等内部字段 POST /web/apis */
export async function pagePublishedApis(
  body: API.PublicApiPageReqVO,
  options?: { [key: string]: any }
) {
  return request<API.CommonResultPageResultPublicApiRespVO>("/web/apis", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    data: body,
    ...(options || {}),
  });
}

/** 服务组列表 公开接口，无需签名；仅返回含已发布 API 的服务组，供门户分组导航 GET /web/groups */
export async function listPublishedGroups(options?: { [key: string]: any }) {
  return request<API.CommonResultListPublicGroupRespVO>("/web/groups", {
    method: "GET",
    ...(options || {}),
  });
}
