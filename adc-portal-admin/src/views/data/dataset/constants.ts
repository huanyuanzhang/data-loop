/**
 * 数据集模块的纯常量与标签映射
 *
 * 仅放不依赖运行时、无副作用的数据。任何需要 ref/computed 的逻辑都放在 composables 中。
 */
import type { DatasetUsageType, DatasetSourceType } from '@/api/data/dataset'

/** 用途可选项（与后端 DatasetUsageType 一一对应）
 *  - enabled=false 暂不展示（后续会启用），true 正常展示 */
export const USAGE_OPTIONS: ReadonlyArray<{
  label: string
  value: DatasetUsageType
  enabled: boolean
}> = [
  { label: '通用', value: 'GENERAL', enabled: true },
  { label: '送标', value: 'ANNOTATION', enabled: true },
  { label: 'GT', value: 'GT', enabled: false },
  { label: '训练', value: 'TRAINING', enabled: false },
  { label: '评测', value: 'EVALUATION', enabled: false },
  { label: '仿真', value: 'SIMULATION', enabled: true }
] as const

/** 数据集类型可选项 */
export const DATASET_TYPE_OPTIONS: ReadonlyArray<{ label: string; value: string }> = [
  { label: 'Clip（30s 标准化段）', value: 'CLIP' },
  { label: 'SLICE_DATA（2min 事件切片）', value: 'SLICE' }
] as const

/** 数据集类型 code → header 短标签（设计稿 detail-header 显式渲染为「Clip / Slice」首字母大写） */
export const DATASET_TYPE_LABELS: Readonly<Record<string, string>> = Object.freeze(
  DATASET_TYPE_OPTIONS.reduce<Record<string, string>>((acc, item) => {
    acc[item.value] = item.label.split('（')[0] // 取括号前短名
    return acc
  }, {})
)

/** 来源类型可选项 */
export const SOURCE_TYPE_OPTIONS: ReadonlyArray<{ label: string; value: DatasetSourceType }> = [
  { label: '挖掘任务', value: 'MINING' },
  { label: '人工圈选', value: 'MANUAL' },
  { label: '系统衍生', value: 'DERIVED' }
] as const

/** 状态可选项 */
export const STATUS_OPTIONS: ReadonlyArray<{ label: string; value: string }> = [
  { label: 'ACTIVE', value: 'ACTIVE' },
  { label: 'LOCKED', value: 'LOCKED' },
  { label: 'ARCHIVED', value: 'ARCHIVED' }
] as const

/** 用途 code → 展示名 */
export const USAGE_LABELS: Readonly<Record<string, string>> = Object.freeze(
  USAGE_OPTIONS.reduce<Record<string, string>>((acc, item) => {
    acc[item.value] = item.label
    return acc
  }, {})
)

/** 来源 code → 展示名 */
export const SOURCE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  MINING: '挖掘任务',
  MANUAL: '人工圈选',
  COLLECTION: '数据采集',
  IMPORT: '导入',
  DERIVED: '系统衍生'
})

/** 版本状态 → el-tag type */
export const VERSION_STATUS_TAG_TYPE: Readonly<Record<string, string>> = Object.freeze({
  RELEASED: 'success',
  DEPRECATED: 'info',
  BUILDING: 'warning'
})

/** 版本状态 → status-dot 颜色类（设计稿 .status-dot.green/orange/gray） */
export const VERSION_STATUS_DOT_CLASS: Readonly<Record<string, string>> = Object.freeze({
  BUILDING: 'orange',
  RELEASED: 'green',
  DEPRECATED: 'gray'
})

/** 版本状态 → 中文展示名 */
export const VERSION_STATUS_TEXT: Readonly<Record<string, string>> = Object.freeze({
  BUILDING: '构建中',
  RELEASED: '已发布',
  DEPRECATED: '已废弃'
})

/** 版本状态单向流转顺序（「变更版本状态」弹框 radio-chip 展示顺序） */
export const VERSION_STATUS_ORDER = ['BUILDING', 'RELEASED', 'DEPRECATED'] as const

/** 版本状态单向流转：当前状态 → 唯一可选到的下一状态（设计稿 VER_NEXT） */
export const VERSION_STATUS_NEXT: Readonly<Record<string, string>> = Object.freeze({
  BUILDING: 'RELEASED',
  RELEASED: 'DEPRECATED'
})

/** 数据集状态 → el-tag type */
export const DATASET_STATUS_TAG_TYPE: Readonly<Record<string, string>> = Object.freeze({
  ACTIVE: 'success',
  LOCKED: 'warning',
  ARCHIVED: 'info'
})

/** 数据集状态 → 中文展示名 */
export const DATASET_STATUS_TEXT: Readonly<Record<string, string>> = Object.freeze({
  ACTIVE: '活跃',
  LOCKED: '已冻结',
  ARCHIVED: '已归档'
})

/** 数据集状态单向流转顺序 */
export const DATASET_STATUS_ORDER = ['ACTIVE', 'LOCKED', 'ARCHIVED'] as const

/**
 * 用途 code → header tag 颜色类
 * 严格按 design/dataset_v1.html 第 1518-1521 行实例映射：
 *   GENERAL     → blue    (设计稿实例：<span class="tag blue">GENERAL</span>)
 *   ANNOTATION  → orange  (设计稿实例：<span class="tag orange">ANNOTATION</span>)
 *   GT          → purple  (设计稿实例：<span class="tag purple">GT</span>)
 *   TRAINING    → green   (设计稿实例：<span class="tag green">TRAINING</span>)
 *   EVALUATION  → cyan    (设计稿色系剩余 cyan 推给评测)
 *   SIMULATION  → magenta (设计稿色系剩余 magenta 推给仿真)
 */
export const USAGE_TAG_CLASS: Readonly<Record<string, string>> = Object.freeze({
  GENERAL: 'blue',
  ANNOTATION: 'orange',
  GT: 'purple',
  TRAINING: 'green',
  EVALUATION: 'cyan',
  SIMULATION: 'magenta'
})

/** 数据集类型 → header tag 颜色类（命名避让 UnoCSS 工具类：不用 .outline 以免注入 outline-style） */
export const DATASET_TYPE_TAG_CLASS: Readonly<Record<string, string>> = Object.freeze({
  CLIP: 'hollow',
  SLICE: 'hollow'
})

/** 数据集状态 → status-dot 颜色类（设计稿 .status-dot.green/orange/gray/blue） */
export const DATASET_STATUS_DOT_CLASS: Readonly<Record<string, string>> = Object.freeze({
  ACTIVE: 'green',
  LOCKED: 'orange',
  ARCHIVED: 'gray'
})

/** 数据集状态单向流转：当前状态 → 唯一可选到的下一状态（ACTIVE → LOCKED → ARCHIVED，ARCHIVED 为终态无下一状态） */
export const DATASET_STATUS_NEXT: Readonly<Record<string, string>> = Object.freeze({
  ACTIVE: 'LOCKED',
  LOCKED: 'ARCHIVED'
})

/** 默认 page size */
export const DEFAULT_PAGE_SIZE = 10

// ── clip 详情用映射（设计稿 1322-1325, 1365 行）────────────────

/** clip 业务来源 code → 中文展示名 */
export const CLIP_BUSINESS_SOURCE_TEXT: Readonly<Record<string, string>> = Object.freeze({
  COLLECTION: '日常采集',
  TRIGGER: 'Trigger 触发',
  PINGCODE: 'PingCode',
  MANUAL: '人工创建',
  MINING: '数据挖掘'
})

/** clip 数据来源类型 code → 中文展示名 */
export const CLIP_CUT_SOURCE_TYPE_TEXT: Readonly<Record<string, string>> = Object.freeze({
  raw: '原始数据',
  slice: '切片数据'
})

/** clip 处理状态 code → 中文展示名 */
export const CLIP_PROCESS_STATUS_TEXT: Readonly<Record<string, string>> = Object.freeze({
  SEGMENTED: '已切分',
  STANDARDIZING: '标准化中',
  STANDARDIZED: '处理完成',
  FAILED: '标准化失败'
})

/** clip 质量状态 code → 中文展示名 */
export const CLIP_QUALITY_STATUS_TEXT: Readonly<Record<string, string>> = Object.freeze({
  UNKNOWN: '未知',
  PASS: '通过',
  WARNING: '警告',
  FAIL: '失败'
})

/** clip 质量状态 → tag 颜色类（设计稿 .tag-blue/green/yellow/red） */
export const CLIP_QUALITY_TAG_CLASS: Readonly<Record<string, string>> = Object.freeze({
  UNKNOWN: 'gray',
  PASS: 'green',
  WARNING: 'yellow',
  FAIL: 'red'
})

/** clip 生命周期 code → 中文展示名 */
export const CLIP_LIFECYCLE_TEXT: Readonly<Record<string, string>> = Object.freeze({
  ACTIVE: '活跃',
  ARCHIVED: '已归档',
  DEPRECATED: '已弃用'
})

/** clip 生命周期 → tag 颜色类 */
export const CLIP_LIFECYCLE_TAG_CLASS: Readonly<Record<string, string>> = Object.freeze({
  ACTIVE: 'green',
  ARCHIVED: 'gray',
  DEPRECATED: 'gray'
})
