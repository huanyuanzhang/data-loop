/**
 * Clip 标签摘要接口（admin-api，与 versions 等接口同一链路）
 *
 * GET /admin-api/mining/clips/tagSummary/byFullGroupKey?clipNo={clipNo}
 * 按 clip 编号查询标签摘要：各标签的打标级别、值与连续帧区间。
 *
 * 响应为 CommonResult 包装（code/msg/data），data 结构见
 * ClipTagSummaryResponse；本模块负责请求 + 解包，调用方只消费 data。
 * 环境域名由构建时 VITE_API_BASE 决定（测试/生产网关），本地开发经
 * vite proxy 转发；wujie 嵌入态下 Authorization 由 main.tsx 拦截器注入。
 *
 * @module services/clipTagSummaryApi
 */

const API_BASE = `${import.meta.env.VITE_API_BASE ?? ''}/admin-api`

/** 连续打标区间（帧号 + 纳秒时间戳） */
export interface ClipTagSummarySegment {
  /** 区间覆盖的级别（旧数据兼容用；UI 不再以此判定打标级别） */
  levels?: string[]
  /** 起始帧号 */
  firstFrameNo: number
  /** 结束帧号 */
  lastFrameNo: number
  /** 起始纳秒时间戳 */
  firstFrameTs: string
  /** 结束纳秒时间戳 */
  lastFrameTs: string
}

/** 单个标签的摘要（值 + 打标级别 + 连续区间） */
export interface ClipTagSummaryGroup {
  /** 标签编码（详细帧接口必传） */
  tagCode: string
  /** 标签名称 */
  tagName: string
  /** 标签值，可能为空（如 NUMBER 类型标签） */
  tagValue?: string
  /** 标签完整路径 */
  tagPath: string
  /** 目录路径，如 基础道路网.道路基础属性 */
  categoryNamePath: string
  /** 值类型（仅用于数据判断，UI 不展示） */
  valueType: string
  /** 打标来源枚举 */
  resultSource: string
  /** 打标级别；UI 以此字段为准 */
  level: 'CLIP' | 'FRAME'
  /** 目标物 id（帧级目标维度标签区分不同目标，如 1785475915299840000_0；CLIP 级无此字段） */
  targetId?: string
  /** 连续打标区间，可能多条 */
  segments: ClipTagSummarySegment[]
}

/** 标签摘要响应 payload */
export interface ClipTagSummaryResponse {
  clipNo?: string
  frameCount?: number
  /** 标签过多时后端截断，当前结果不是全量 */
  truncated?: boolean
  groups?: ClipTagSummaryGroup[]
}

/** CommonResult 包装（与后端 CommonResult 同构） */
interface CommonResult<T> {
  code: number
  msg?: string
  data?: T
}

/**
 * 摘要行的反馈组键：tagCode + 级别 + targetId + 值 + 来源。
 *
 * 与后端摘要 GroupKey(tagCode, tagValue, resultSource) 对齐：多选 ENUM
 * 每个值独立成组，反馈草稿按组键 + 区间精确覆盖 / 删除，同键不同值互不干扰。
 * 组键由行内容派生（跨刷新稳定），不依赖行序号（接口无唯一 id，
 * 行序可能随刷新变化）。
 */
export function summaryGroupKey(group: ClipTagSummaryGroup): string {
  return `${group.tagCode}|${group.level}|${group.targetId ?? ''}|${group.tagValue ?? ''}|${group.resultSource}`
}

/**
 * 按 clip 编号查询标签摘要
 *
 * @param clipNo clip 编号
 * @param signal AbortSignal：切换 clip 时中断旧请求，防竞态
 */
export async function fetchClipTagSummary(
  clipNo: string,
  signal?: AbortSignal,
): Promise<ClipTagSummaryResponse> {
  const url = `${API_BASE}/mining/clips/tagSummary/byFullGroupKey?clipNo=${encodeURIComponent(clipNo)}`
  const resp = await fetch(url, { method: 'GET', signal })
  const body = (await resp.json().catch(() => ({}))) as CommonResult<ClipTagSummaryResponse>
  if (!resp.ok || body.code !== 0) {
    throw new Error(body.msg || `查询标签摘要失败: ${resp.status}`)
  }
  return body.data ?? {}
}
