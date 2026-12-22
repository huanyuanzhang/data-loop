/**
 * 已发布标签树接口（admin-api · adc-data-mining）
 *
 * GET /admin-api/mining/tag-tree/published（@PermitAll + @TenantIgnore）
 * 供「已打标签」反馈下拉框获取各标签的 valueType 与可选值：
 *   - ENUM：valueConfig 为枚举名字符串数组 → 可改值为这些枚举；
 *   - BOOL：可选值固定 true / false；
 *   - NUMBER：无可枚举值 → 反馈仅支持删除。
 * 拉取失败时调用方降级为空 Map（反馈仅支持删除）。
 *
 * 网关白名单端点：网关层要求必传请求头 tenant-id（后端应用层忽略），由 main.tsx fetch 补丁统一注入当前租户。
 *
 * @module services/tagTreeApi
 */

const API_BASE = `${import.meta.env.VITE_API_BASE ?? ''}/admin-api`

/** 标签树叶子标签（快照定义） */
export interface TagTreeTag {
  tagCode: string
  tagName: string
  /** ENUM / NUMBER / BOOL */
  valueType?: string
  /** 结构化值配置：ENUM = 字符串数组；NUMBER = {min,max}；BOOL = 空 */
  valueConfig?: unknown
}

/** 标签树目录节点（children / tags 按业务规则互斥） */
export interface TagTreeNode {
  categoryCode?: string
  categoryName?: string
  children?: TagTreeNode[]
  tags?: TagTreeTag[]
}

/** 已发布标签树响应 payload */
export interface TagTreeResponse {
  versionCode?: string
  tree?: TagTreeNode[]
}

/** CommonResult 包装（与后端 CommonResult 同构） */
interface CommonResult<T> {
  code: number
  msg?: string
  data?: T
}

/** 拉取失败降级后的空映射（反馈仅支持删除） */
export const EMPTY_TAG_META: ReadonlyMap<string, TagMeta> = new Map()

/** 标签元信息：值类型 + 反馈下拉可选值 */
export interface TagMeta {
  valueType: string
  /** ENUM = 枚举名列表；BOOL = ['true','false']；NUMBER = 空（仅可删除） */
  values: string[]
}

/** 拉取全量已发布标签树 */
export async function fetchPublishedTagTree(signal?: AbortSignal): Promise<TagTreeResponse> {
  const url = `${API_BASE}/mining/tag-tree/published`
  const resp = await fetch(url, {
    method: 'GET',
    signal,
  })
  const body = (await resp.json().catch(() => ({}))) as CommonResult<TagTreeResponse>
  if (!resp.ok || body.code !== 0) {
    throw new Error(body.msg || `拉取标签树失败: ${resp.status}`)
  }
  return body.data ?? {}
}

/** 叶子标签 → 反馈可选值（ENUM 取 valueConfig 字符串数组；BOOL 固定两值；其余空） */
function valuesOf(tag: TagTreeTag): string[] {
  const vt = (tag.valueType ?? '').toUpperCase()
  if (vt === 'BOOL') return ['true', 'false']
  if (vt === 'ENUM' && Array.isArray(tag.valueConfig)) {
    return tag.valueConfig.filter((v): v is string => typeof v === 'string')
  }
  return []
}

/** 扁平化标签树为 tagCode → 元信息映射（递归遍历目录，收集各节点挂载的标签） */
export function flattenTagTree(tree?: TagTreeNode[]): Map<string, TagMeta> {
  const map = new Map<string, TagMeta>()
  const walk = (nodes?: TagTreeNode[]) => {
    if (!nodes) return
    for (const node of nodes) {
      for (const tag of node.tags ?? []) {
        if (!tag.tagCode) continue
        map.set(tag.tagCode, { valueType: tag.valueType ?? '', values: valuesOf(tag) })
      }
      walk(node.children)
    }
  }
  walk(tree)
  return map
}
