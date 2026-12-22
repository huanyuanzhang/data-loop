/**
 * 采集车打标模块的纯常量与状态映射
 *
 * 文案与颜色严格按设计稿「标签打标与CLIP自动打标-前端交互原型」的 tone 映射：
 *   green → green, amber → orange, red → red, gray → gray, cyan → cyan, indigo → indigo
 */

// ── 打标计划状态：2=进行中，5=已关闭 ─────────────────────────
export const PLAN_STATUS_TEXT: Readonly<Record<number, string>> = Object.freeze({
  2: '进行中',
  5: '已关闭'
})

export const PLAN_STATUS_TAG_CLASS: Readonly<Record<number, string>> = Object.freeze({
  2: 'green',
  5: 'red'
})

export const PLAN_STATUS_OPTIONS: ReadonlyArray<{ label: string; value: number | '' }> = [
  { label: '全部', value: '' },
  { label: '进行中', value: 2 },
  { label: '已关闭', value: 5 }
]

// ── 人员访问码状态：1=生效中，2=已过期，3=已停用 ─────────────
export const CODE_STATUS_TEXT: Readonly<Record<number, string>> = Object.freeze({
  1: '生效中',
  2: '已过期',
  3: '已停用'
})

export const CODE_STATUS_TAG_CLASS: Readonly<Record<number, string>> = Object.freeze({
  1: 'green',
  2: 'gray',
  3: 'red'
})

export const CODE_STATUS_OPTIONS: ReadonlyArray<{ label: string; value: number | '' }> = [
  { label: '全部', value: '' },
  { label: '生效中', value: 1 },
  { label: '已过期', value: 2 },
  { label: '已停用', value: 3 }
]

// ── 打标记录状态：1=待筛选，2=已筛选，3=已作废 ───────────────
export const RECORD_STATUS_TEXT: Readonly<Record<number, string>> = Object.freeze({
  1: '待筛选',
  2: '已筛选',
  3: '已作废'
})

export const RECORD_STATUS_TAG_CLASS: Readonly<Record<number, string>> = Object.freeze({
  1: 'orange',
  2: 'green',
  3: 'red'
})

export const RECORD_STATUS_OPTIONS: ReadonlyArray<{ label: string; value: number | '' }> = [
  { label: '全部', value: '' },
  { label: '待筛选', value: 1 },
  { label: '已筛选', value: 2 },
  { label: '已作废', value: 3 }
]

// ── 录入方式：1=实时打点，2=手工补录，3=文字打点 ────────────────────────
export const INPUT_MODE_TEXT: Readonly<Record<number, string>> = Object.freeze({
  1: '实时打点',
  2: '手工补录',
  3: '文字打点'
})

export const INPUT_MODE_TAG_CLASS: Readonly<Record<number, string>> = Object.freeze({
  1: 'cyan',
  2: 'indigo',
  3: 'green'
})

export const INPUT_MODE_OPTIONS: ReadonlyArray<{ label: string; value: number | '' }> = [
  { label: '全部', value: '' },
  { label: '实时打点', value: 1 },
  { label: '手工补录', value: 2 },
  { label: '文字打点', value: 3 },
]

// ── CLIP 匹配状态：1=待匹配，2=已匹配，3=无命中，4=匹配失败 ──
export const MATCH_STATUS_TEXT: Readonly<Record<number, string>> = Object.freeze({
  1: '待匹配',
  2: '已匹配',
  3: '无命中',
  4: '匹配失败'
})

export const MATCH_STATUS_TAG_CLASS: Readonly<Record<number, string>> = Object.freeze({
  1: 'orange',
  2: 'green',
  3: 'gray',
  4: 'red'
})

export const MATCH_STATUS_OPTIONS: ReadonlyArray<{ label: string; value: number | '' }> = [
  { label: '全部', value: '' },
  { label: '待匹配', value: 1 },
  { label: '已匹配', value: 2 },
  { label: '无命中', value: 3 },
  { label: '匹配失败', value: 4 }
]

// ── 值类型（CLIP 详情里结果行的值类型） ──────────────────────
export const VALUE_TYPE_TEXT: Readonly<Record<string, string>> = Object.freeze({
  ENUM: '枚举',
  NUMBER: '数值',
  STRING: '文本',
  JSON: 'JSON',
  BOOL: '布尔'
})

export const VALUE_TYPE_TAG_CLASS: Readonly<Record<string, string>> = Object.freeze({
  ENUM: 'purple',
  NUMBER: 'green',
  STRING: 'blue',
  JSON: 'orange',
  BOOL: 'cyan'
})

// ── 批量操作上限 ────────────────────────────────────────────
export const RECORD_BATCH_MAX = 500
export const CLIP_BATCH_MAX = 200
/** 打标记录业务日期最大跨度（天） */
export const RECORD_DATE_MAX_DAYS = 92

// ── 车编号格式（字母、数字、下划线、连字符，最长 64 位） ──────
export const VEHICLE_RE = /^[A-Za-z0-9_-]{1,64}$/

/** 默认每页条数 */
export const DEFAULT_PAGE_SIZE = 10