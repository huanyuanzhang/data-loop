/**
 * 打标计划接口（admin-api）
 *
 * 两级查询：
 *   接口一：GET /admin-api/collection/tagging/plan/page
 *     —— 进行中的打标计划分页列表（固定 planStatus=2、pageSize=20）
 *   接口二：GET /admin-api/collection/tagging/plan/detail/{id}
 *     —— 计划详情，items[] 即该计划圈选的全部标签（一条 = 一个面板按钮）
 *
 * items[] 按 (categoryCode, tagCode) 映射为折叠卡片：
 * 卡片头 = categoryPath 拼接 + tagName（高亮），卡片体 = tagValue chips。
 *
 * @module services/tagPanelApi
 */

const API_BASE = `${import.meta.env.VITE_API_BASE ?? ''}/admin-api`

/** 计划列表分页大小（固定） */
export const PLAN_PAGE_SIZE = 20

/** 计划状态：2=进行中 5=已关闭 */
export type PlanStatus = 2 | 5

/** CommonResult 包装（与后端 CommonResult 同构） */
interface CommonResult<T> {
  code: number
  msg?: string
  data?: T
}

// ===== 接口一：计划分页 =====

/** 计划行（分页列表元素） */
export interface TaggingPlanRow {
  /** 计划ID（详情接口入参） */
  id: number
  planNo: string
  planName: string
  tagTreeVersion: string
  vehicleScope: string[]
  dateFrom: string
  dateTo: string
  planStatus: PlanStatus
  expireTime?: string | null
  itemCount: number
  remark?: string | null
  createTime: string
}

/** 计划分页结果 */
export interface TaggingPlanPage {
  total: number
  list: TaggingPlanRow[]
}

/**
 * 查询进行中的打标计划（分页）
 *
 * @param pageNo 页码，从 1 开始
 * @param signal AbortSignal：翻页/卸载中断旧请求，防竞态
 */
export async function fetchTaggingPlans(
  pageNo: number,
  signal?: AbortSignal,
): Promise<TaggingPlanPage> {
  const qs = new URLSearchParams({
    planStatus: '2',
    pageNo: String(pageNo),
    pageSize: String(PLAN_PAGE_SIZE),
  })
  const resp = await fetch(`${API_BASE}/collection/tagging/plan/page?${qs.toString()}`, { signal })
  const body = (await resp.json().catch(() => ({}))) as CommonResult<TaggingPlanPage>
  if (!resp.ok || body.code !== 0) {
    throw new Error(body.msg || `查询打标计划失败: ${resp.status}`)
  }
  return body.data ?? { total: 0, list: [] }
}

// ===== 接口二：计划详情（含勾选标签） =====

/** categoryPath 节点 */
interface CategoryNode {
  categoryCode: string
  categoryName: string
}

/** 标签明细（一个 chip 的完整信息） */
export interface TagPanelButton {
  /** 明细ID（等同打标面板按钮ID） */
  planItemId: number
  tagCode: string
  tagName: string
  categoryCode: string
  categoryPath: CategoryNode[]
  /** 值类型：ENUM / BOOL（仅数据判断，UI 不展示） */
  valueType: string
  tagValue: string
  sortOrder: number
}

/** 计划详情（主表字段同计划行，另加 items） */
interface TaggingPlanDetail extends TaggingPlanRow {
  items: TagPanelButton[]
}

// ===== 卡片视图模型 =====

/**
 * 打标面板折叠卡片：分组粒度为 (categoryCode, tagCode)。
 * 同一 categoryCode 下不同 tagCode 各拆一张卡片。
 */
export interface TagPanelCard {
  /** 卡片唯一键：`${categoryCode}::${tagCode}`（tagName 与 tagCode 一一对应） */
  cardKey: string
  /** 目录路径拼接，如「基础道路网 / 道路基础属性」 */
  dir: string
  /** 标签名称（卡片头高亮展示） */
  tagName: string
  /** chips（按 sortOrder 升序） */
  buttons: TagPanelButton[]
}

/** 计划详情视图模型：计划主表 + 卡片列表 */
export interface TaggingPlanDetailModel {
  plan: TaggingPlanRow
  cards: TagPanelCard[]
}

/** 将 items 映射为卡片列表（按 (categoryCode, tagCode) 拆卡） */
function toCards(items: TagPanelButton[]): TagPanelCard[] {
  const cards: TagPanelCard[] = []
  const index = new Map<string, TagPanelCard>()
  for (const item of items) {
    const cardKey = `${item.categoryCode}::${item.tagCode}`
    let card = index.get(cardKey)
    if (!card) {
      const dir = item.categoryPath.map((n) => n.categoryName).join(' / ')
      card = { cardKey, dir, tagName: item.tagName, buttons: [] }
      index.set(cardKey, card)
      cards.push(card)
    }
    card.buttons.push(item)
  }
  for (const card of cards) {
    card.buttons.sort((a, b) => a.sortOrder - b.sortOrder)
  }
  return cards
}

/**
 * 查询计划详情（含勾选标签）并映射为卡片
 *
 * @param planId 计划ID（计划分页行的 id）
 * @param signal AbortSignal：返回/切换计划时中断旧请求，防竞态
 */
export async function fetchTaggingPlanDetail(
  planId: number,
  signal?: AbortSignal,
): Promise<TaggingPlanDetailModel> {
  const resp = await fetch(`${API_BASE}/collection/tagging/plan/detail/${planId}`, { signal })
  const body = (await resp.json().catch(() => ({}))) as CommonResult<TaggingPlanDetail>
  if (!resp.ok || body.code !== 0) {
    throw new Error(body.msg || `查询计划详情失败: ${resp.status}`)
  }
  const data = body.data
  if (!data) throw new Error('计划详情为空')
  return {
    plan: {
      id: data.id,
      planNo: data.planNo,
      planName: data.planName,
      tagTreeVersion: data.tagTreeVersion,
      vehicleScope: data.vehicleScope,
      dateFrom: data.dateFrom,
      dateTo: data.dateTo,
      planStatus: data.planStatus,
      expireTime: data.expireTime,
      itemCount: data.itemCount,
      remark: data.remark,
      createTime: data.createTime,
    },
    cards: toCards(data.items ?? []),
  }
}
