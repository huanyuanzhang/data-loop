import axios from 'axios'
import request from '@/config/axios'
import { config as axiosConfig } from '@/config/axios/config'
import { getAccessToken, getTenantId, getVisitTenantId } from '@/utils/auth'
import { joinUrl } from '@/utils/url'
import type {
  CatalogCategory,
  CatalogTag,
  CategorySaveReq,
  TagSaveReq,
  TagPageParams,
  TagPageResult,
  TagTreeScope,
  TagTreeResponse,
  PublishedTagTreeResponse
} from '@/types/label/catalog'

// ── 目录树接口（真实接口） ──

/**
 * 拉取目录树子节点（懒加载）
 * @param parentCategoryCode 父目录编码，'' = 根
 * @param scope 查询作用域枚举：CURRENT_CHANGE / ACTIVE / VERSION，默认 ACTIVE
 * @param versionCode 指定版本编码（scope=VERSION 时使用）
 * @param pageNo 页码，默认 1；目录管理页用它循环翻页直到 total 取完
 * @param pageSize 每页条数，接口允许的最大值为 200
 */
export async function getCategoryChildren(
  parentCategoryCode: string,
  scope: TagTreeScope = 'ACTIVE',
  versionCode?: string,
  pageNo = 1,
  pageSize = 200
): Promise<CatalogCategory[]> {
  const res = await request.post<TagTreeResponse>({
    url: '/mining/tag-tree/nodes',
    data: {
      pageNo,
      pageSize,
      scope,
      parentCategoryCode,
      keyword: '',
      tagTreeVersionCode: versionCode ?? ''
    }
  })
  return res?.categories ?? []
}

/**
 * 获取当前上线可用的完整标签树。
 * @param silent 失败时不弹全局错误提示；目录管理页的回退路径使用。
 */
export async function getPublishedTagTree(silent = false): Promise<PublishedTagTreeResponse> {
  const res = await request.get<PublishedTagTreeResponse>({
    url: '/mining/tag-tree/published',
    silent
  })
  return res ?? { versionCode: '', totalCategories: 0, totalTags: 0, tree: [] }
}

/**
 * 获取当前上线可用的完整标签树，并带上每个标签值的打标进度。
 * 该接口可回退到旧 published，失败时静默交由调用方回退，不弹错误提示。
 */
export async function getPublishedTagTreeProgress(): Promise<PublishedTagTreeResponse> {
  const res = await request.get<PublishedTagTreeResponse>({
    url: '/mining/tag-tree/published/progress',
    silent: true
  })
  return res ?? { versionCode: '', totalCategories: 0, totalTags: 0, tree: [] }
}

/**
 * 获取草稿态（CURRENT_CHANGE）的完整标签树。
 * 草稿不会出现在 published 树里，这里一次 GET 取回整棵树，响应形状与 published 对齐。
 * 该接口未登录返回 401；统一响应拦截器会把 401 当作登录过期并触发刷新 / 重新登录确认，
 * 与“失败只回退 /nodes、不打断页面”的目标冲突，因此这里用独立 axios 请求，
 * 401 / HTTP 失败只向调用方抛错，由目录管理页 console.warn 后回退；空响应兜底为空树。
 * 注意：草稿树不带打标进度（valueProgress）。
 */
export async function getCurrentChangeTagTree(): Promise<PublishedTagTreeResponse> {
  const headers: Record<string, string> = {
    'Cache-Control': 'no-cache',
    Pragma: 'no-cache'
  }
  const token = getAccessToken()
  if (token) headers.Authorization = `Bearer ${token}`
  const tenantId = getTenantId()
  if (tenantId !== null && tenantId !== undefined && tenantId !== '') {
    headers['tenant-id'] = String(tenantId)
  }
  const visitTenantId = getVisitTenantId()
  if (token && visitTenantId !== null && visitTenantId !== undefined && visitTenantId !== '') {
    headers['visit-tenant-id'] = String(visitTenantId)
  }

  const response = await axios.get<{
    code?: number | string
    msg?: string
    data?: PublishedTagTreeResponse
  }>(joinUrl(axiosConfig.base_url, '/mining/tag-tree/current-change'), {
    headers,
    timeout: axiosConfig.request_timeout
  })

  const body = response.data
  if (body && body.code !== undefined && body.code !== 0 && body.code !== 200) {
    throw new Error(body.msg || 'GET /mining/tag-tree/current-change 请求失败')
  }
  const payload = body?.data ?? (body as unknown as PublishedTagTreeResponse | undefined)
  return {
    versionCode: payload?.versionCode ?? '',
    versionStatus: payload?.versionStatus,
    editable: payload?.editable,
    totalCategories: payload?.totalCategories ?? 0,
    totalTags: payload?.totalTags ?? 0,
    tree: Array.isArray(payload?.tree) ? payload.tree : []
  }
}

/**
 * 拉取目录树子节点（懒加载），同时返回完整响应（含版本号等元信息）
 * @param parentCategoryCode 父目录编码，'' = 根
 * @param scope 查询作用域枚举
 * @param versionCode 指定版本编码（scope=VERSION 时使用）
 * @param pageNo 页码，默认 1；目录管理页用它循环翻页直到 total 取完
 * @param pageSize 每页条数，接口允许的最大值为 200
 */
export async function getCategoryTreeWithVersion(
  parentCategoryCode: string,
  scope: TagTreeScope = 'ACTIVE',
  versionCode?: string,
  pageNo = 1,
  pageSize = 200
): Promise<TagTreeResponse> {
  const res = await request.post<TagTreeResponse>({
    url: '/mining/tag-tree/nodes',
    data: {
      pageNo,
      pageSize,
      scope,
      parentCategoryCode,
      keyword: '',
      tagTreeVersionCode: versionCode ?? ''
    }
  })
  return (
    res ?? {
      tagTreeVersionCode: '',
      tagTreeVersionStatus: 0,
      editable: false,
      total: 0,
      categories: []
    }
  )
}

/**
 * 目录新增/编辑（同一接口，通过 saveMode 区分）
 * POST /mining/tag-category/save
 * 入参：{ parentCategoryCode, categoryCode, categoryName, sortOrder?, description?, saveMode }
 * 返回：目录的 categoryCode
 */
export async function saveCategory(data: CategorySaveReq): Promise<string> {
  const res = await request.post<string>({
    url: '/mining/tag-category/save',
    data
  })
  return res ?? ''
}

// 删除目录（query 参数 categoryCode）
export async function deleteCategory(categoryCode: string): Promise<boolean> {
  const res = await request.post<boolean>({
    url: '/mining/tag-category/delete',
    params: { categoryCode }
  })
  return res ?? false
}

// 目录启用/下线（同一接口，通过 status 区分：1=启用，2=下线）
export async function updateCategoryStatus(categoryCode: string, status: number): Promise<boolean> {
  const res = await request.post<boolean>({
    url: '/mining/tag-category/change-status',
    data: { categoryCode, status }
  })
  return res ?? false
}

/**
 * 标签分页查询（真实接口）
 * POST /mining/tag-tree/tags/page
 */
export async function getTagPage(params: TagPageParams): Promise<TagPageResult> {
  const data: Record<string, any> = {
    pageNo: params.pageNo,
    pageSize: params.pageSize,
    scope: params.scope ?? 'ACTIVE',
    categoryCode: params.categoryCode ?? '',
    keyword: params.keyword ?? '',
    valueType: params.valueType ?? '',
    status: params.status ?? 0,
    tagTreeVersionCode: params.tagTreeVersionCode ?? ''
  }
  const res = await request.post<{ total: number; list: CatalogTag[] }>({
    url: '/mining/tag-tree/tags/page',
    data
  })
  return { total: res?.total ?? 0, list: res?.list ?? [] }
}

// 标签新增/编辑（同一接口，通过 saveMode 区分）
export async function saveTag(data: TagSaveReq): Promise<string> {
  const res = await request.post<string>({
    url: '/mining/tag-definition/save',
    data: {
      ...data,
      valueConfig: data.valueConfig ? JSON.stringify(data.valueConfig) : undefined
    }
  })
  return res ?? ''
}

export async function deleteTag(tagCode: string): Promise<boolean> {
  const res = await request.post<boolean>({
    url: '/mining/tag-definition/delete',
    params: { tagCode }
  })
  return res ?? false
}
