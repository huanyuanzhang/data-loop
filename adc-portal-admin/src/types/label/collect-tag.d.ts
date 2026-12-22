/**
 * 采集车打标模块类型定义（对齐 collection 真实接口 OpenAPI）
 *
 * 状态枚举文案与颜色映射见 src/views/label/collect_tag/constants.ts
 */

// ── 通用分页 ────────────────────────────────────────────────
export interface CollectTagPageResult<T> {
  total: number
  list: T[]
}

// ── 标签目录链节点 ─────────────────────────────────────────
export interface CategoryNode {
  categoryCode: string
  categoryName: string
}

// ── 打标计划 ────────────────────────────────────────────────
/** 计划圈选的标签明细（请求与响应共用，id 仅响应侧存在） */
export interface PlanTagItem {
  id?: number
  tagCode: string
  tagName: string
  categoryCode: string
  /** 标签所属目录链快照，从根到叶子 */
  categoryPath: CategoryNode[]
  valueType: string
  tagValue: string
  sortOrder?: number
}

/** 打标计划列表行 */
export interface CollectPlan {
  id: number
  planNo: string
  planName: string
  tagTreeVersion: string
  vehicleScope: string[]
  dateFrom: string
  dateTo: string
  planStatus: number
  expireTime?: string
  itemCount: number
  remark?: string
  createTime?: string
}

/** 打标计划详情（列表行 + 明细） */
export interface CollectPlanDetail extends CollectPlan {
  items: PlanTagItem[]
}

/** 计划列表筛选 */
export interface PlanPageQuery {
  planName: string
  planStatus: number | ''
  planNo: string
  pageNo: number
  pageSize: number
}

/** 计划新增/编辑入参（编辑时带 id） */
export interface PlanSaveReq {
  id?: number
  planName: string
  tagTreeVersion: string
  vehicleScope: string[]
  dateFrom: string
  dateTo: string
  expireTime?: string
  remark?: string
  items: PlanTagItem[]
}

// ── 人员访问码 ──────────────────────────────────────────────
/** 人员访问码实体 */
export interface AccessCode {
  id: number
  accessCode: string
  tagger: string
  expireTime: string
  codeStatus: number
  lastUsedTime?: string
  remark?: string
  createTime?: string
}

/** 访问码筛选 */
export interface AccessCodeQuery {
  tagger: string
  codeStatus: number | ''
  pageNo: number
  pageSize: number
}

/** 访问码新增/编辑入参（编辑时带 id） */
export interface AccessCodeSaveReq {
  id?: number
  accessCode?: string
  tagger: string
  expireTime: string
  remark?: string
}

// ── 打标记录 ────────────────────────────────────────────────
/** 打标记录实体 */
export interface CollectRecord {
  id: number
  taskId: number
  planId: number
  planItemId: number
  tagCode: string
  tagName: string
  tagValue: string
  valueType: string
  vehicleNo: string
  bizDate: string
  endBizDate: string
  startTime: number
  endTime: number
  durationMs: number
  recordStatus: number
  inputMode: number
  tagger: string
  createTime?: string
}

/** 打标记录筛选 */
export interface RecordQuery {
  id: string
  planId: string
  taskId: string
  vehicleNo: string
  tagCode: string
  categoryCode: string
  tagValue: string
  recordStatusList: number[]
  inputMode: number | ''
  tagger: string
  bizDateFrom: string
  bizDateTo: string
  createTimeStart: string
  createTimeEnd: string
  orderBy: string
  pageNo: number
  pageSize: number
}

/** 批量操作类型：confirm 确认 / withdraw 撤回 / invalidate 作废 */
export type RecordAction = 'confirm' | 'withdraw' | 'invalidate'

// ── CLIP 台账 ───────────────────────────────────────────────
/** CLIP 台账实体 */
export interface CollectClip {
  id: number
  clipId: string
  vehicleNo: string
  /** 后端序列化为 [年, 月, 日] 数组 */
  bizDate: string | number[]
  startTime: number
  endTime: number
  durationMs: number
  clipSource?: string
  msgId?: string
  receiveTime?: number
  matchStatus: number
  matchTime?: number
  matchTagCount: number
  matchError?: string
  createTime?: string | number
  /** 以下字段由 CLIP 详情接口返回 */
  receiveDelayMs?: number
  msgBody?: unknown
  /** 打标结果（后端字段名为 results） */
  results?: ClipTagResult[]
}

/** CLIP 筛选 */
export interface ClipQuery {
  vehicleNo: string
  bizDateFrom: string
  bizDateTo: string
  matchStatus: number | ''
  clipId: string
  pageNo: number
  pageSize: number
}

/** CLIP 批量重算入参 */
export interface ClipRematchReq {
  ids: number[]
}

/** CLIP 详情里的一条打标结果 */
export interface ClipTagResult {
  id?: number
  tagName: string
  tagCode?: string
  tagValue: string
  /** 毫秒或纳秒（number 通常为毫秒、string 可能为纳秒，展示前统一归一化） */
  startTime: number | string | null
  endTime: number | string | null
  valueType: string
  valueUnit?: string | null
  tagValueNum?: number | null
  /** 0~1 区间，展示时 ×100 */
  confidence: number
  source: string
  sourceId?: string | number
  sourceExt?: string
  resultSource?: string | null
  tagTreeVersion?: string
  status?: number
  creator?: string
  createTime?: number | string
  updater?: string
  updateTime?: number | string
  entityType?: string
  entityId?: string
  entityVin?: string
  targetId?: string | number | null
}

// ── 车辆候选 ────────────────────────────────────────────────
export interface VehicleCandidate {
  id: number
  vehicleNo: string
  remark?: string
  createTime?: string
}

/** 新增车辆候选入参 */
export interface VehicleSaveReq {
  vehicleNo: string
  remark?: string
}