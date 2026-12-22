/**
 * 数据集查询表单（DatasetFilterCard）的状态与动作
 *
 * 职责：维护「版本数据详情」查询卡片里的 9 项筛选状态（采集时间 + filter-grid 7 字段 + 智能搜索），
 *       提供设置、重置、patch 等动作，并把当前值组装成对外参数对象。
 * 不涉及：UI 渲染、接口请求、分页、圈选。
 *
 * 说明：本文件为独立交付物，不依赖 useDatasetVersionDetail 的内部类型，保证 DatasetFilterCard 可单独复用。
 */
import { computed, ref } from 'vue'

// ── 类型与选项（字段 key 保持与后端 /data/clip/page 对齐） ────────

/** 时间范围快捷选项 */
export type TimeRangeQuick =
  | 'today'
  | 'yesterday'
  | '7days'
  | '30days'
  | '3months'
  | '6months'
  | 'custom'

/** 业务来源 */
export type ClipBusinessSource =
  | 'COLLECTION'
  | 'TRIGGER'
  | 'PINGCODE'
  | 'MANUAL'
  | 'MINING'

/** 处理状态 */
export type ClipProcessStatus =
  | 'SEGMENTED'
  | 'STANDARDIZING'
  | 'STANDARDIZED'
  | 'FAILED'

/** 质量状态 */
export type ClipQualityStatus = 'UNKNOWN' | 'PASS' | 'WARNING' | 'FAIL'

/** 生命周期 */
export type ClipLifecycle = 'ACTIVE' | 'ARCHIVED' | 'DEPRECATED'

/** 智能搜索 chip */
export interface SmartSearchChip {
  id: number
  relation: 'AND' | 'OR'
  field: string
  op: string
  value: string
}

/** 查询表单对外参数（字段即 9 项筛选的 key） */
export interface DatasetFilterParams {
  /** 时间范围快捷标识 */
  timeRange: TimeRangeQuick
  /** 开始日期（YYYY-MM-DD） */
  timeStart: string
  /** 结束日期（YYYY-MM-DD） */
  timeEnd: string
  vehicleId: string
  pingcode: string
  businessSource: ClipBusinessSource | ''
  qualityStatus: ClipQualityStatus | ''
  processStatus: ClipProcessStatus | ''
  lifecycleStatus: ClipLifecycle | ''
  /** 标注项目多选 */
  projects: string[]
  /** 智能搜索条件 */
  smartChips: SmartSearchChip[]
}

/** 可被隐藏的字段 key */
export type FilterFieldKey =
  | 'timeRange'
  | 'vehicleId'
  | 'pingcode'
  | 'businessSource'
  | 'qualityStatus'
  | 'processStatus'
  | 'lifecycleStatus'
  | 'projects'
  | 'smartSearch'

/** 业务来源可选项 */
export const BUSINESS_SOURCE_OPTIONS: readonly ClipBusinessSource[] = [
  'COLLECTION',
  'TRIGGER',
  'PINGCODE',
  'MANUAL',
  'MINING'
]

/** 质量状态可选项 */
export const QUALITY_OPTIONS: readonly ClipQualityStatus[] = [
  'UNKNOWN',
  'PASS',
  'WARNING',
  'FAIL'
]

/** 处理状态可选项 */
export const PROCESS_OPTIONS: readonly ClipProcessStatus[] = [
  'SEGMENTED',
  'STANDARDIZING',
  'STANDARDIZED',
  'FAILED'
]

/** 生命周期可选项 */
export const LIFECYCLE_OPTIONS: readonly ClipLifecycle[] = [
  'ACTIVE',
  'ARCHIVED',
  'DEPRECATED'
]

/** 标注项目可选项（后端暂无项目列表接口，前端固定） */
export const PROJECT_OPTIONS: readonly string[] = [
  '未经标注',
  '3d_fusion',
  'lane_bev',
  'occ'
]

// ── 时间范围计算 ──────────────────────────────────────────

/** 把快捷选项转成具体起止日期（YYYYMMDD） */
const resolveQuickRange = (
  quick: TimeRangeQuick
): { start: string; end: string } | null => {
  if (quick === 'custom') return null
  const today = new Date()
  const fmt = (d: Date) => {
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const dd = String(d.getDate()).padStart(2, '0')
    return `${y}${m}${dd}`
  }
  const offsetDays = (base: Date, days: number) => {
    const d = new Date(base)
    d.setDate(d.getDate() + days)
    return d
  }
  const offsetMonths = (base: Date, months: number) => {
    const d = new Date(base)
    const day = d.getDate()
    d.setDate(1)
    d.setMonth(d.getMonth() - months)
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()))
    return d
  }
  switch (quick) {
    case 'today':
      return { start: fmt(today), end: fmt(today) }
    case 'yesterday':
      return { start: fmt(offsetDays(today, -1)), end: fmt(offsetDays(today, -1)) }
    case '7days':
      return { start: fmt(offsetDays(today, -6)), end: fmt(today) }
    case '30days':
      return { start: fmt(offsetDays(today, -29)), end: fmt(today) }
    case '3months':
      return { start: fmt(offsetMonths(today, 3)), end: fmt(today) }
    case '6months':
      return { start: fmt(offsetMonths(today, 6)), end: fmt(today) }
  }
}

/** 'YYYYMMDD' → 'YYYY-MM-DD'（供 <input type="date"> 展示） */
const ymdToInput = (ym: string) =>
  `${ym.slice(0, 4)}-${ym.slice(4, 6)}-${ym.slice(6, 8)}`

// ── Composable ────────────────────────────────────────────

export const useDatasetFilter = () => {
  // ── 状态 ──────────────────────────────────────────────
  const timeRange = ref<TimeRangeQuick>('6months')
  const timeStart = ref<string>('')
  const timeEnd = ref<string>('')

  const vehicleId = ref<string>('')
  const pingcode = ref<string>('')
  const businessSource = ref<ClipBusinessSource | ''>('')
  const qualityStatus = ref<ClipQualityStatus | ''>('')
  const processStatus = ref<ClipProcessStatus | ''>('STANDARDIZED')
  const lifecycleStatus = ref<ClipLifecycle | ''>('')
  const projects = ref<string[]>([])
  const smartChips = ref<SmartSearchChip[]>([])

  /** 把默认「近 6 个月」起止日期同步到时间框展示 */
  const fillDefaultRange = () => {
    const range = resolveQuickRange('6months')
    timeStart.value = range ? ymdToInput(range.start) : ''
    timeEnd.value = range ? ymdToInput(range.end) : ''
  }
  fillDefaultRange()

  // ── 对外参数（响应式快照，字段 key 恒在，隐藏字段仅留默认空值） ──
  const params = computed<DatasetFilterParams>(() => ({
    timeRange: timeRange.value,
    timeStart: timeStart.value,
    timeEnd: timeEnd.value,
    vehicleId: vehicleId.value,
    pingcode: pingcode.value,
    businessSource: businessSource.value,
    qualityStatus: '',
    processStatus: 'STANDARDIZED',
    lifecycleStatus: lifecycleStatus.value,
    projects: [...projects.value],
    smartChips: [...smartChips.value]
  }))

  // ── 动作 ──────────────────────────────────────────────
  const setTimeRange = (quick: TimeRangeQuick) => {
    timeRange.value = quick
    if (quick !== 'custom') {
      const range = resolveQuickRange(quick)
      timeStart.value = range ? ymdToInput(range.start) : ''
      timeEnd.value = range ? ymdToInput(range.end) : ''
    }
  }

  const setTimeStart = (value: string) => {
    timeStart.value = value
    timeRange.value = 'custom'
  }

  const setTimeEnd = (value: string) => {
    timeEnd.value = value
    timeRange.value = 'custom'
  }

  const addSmartChip = (chip: Omit<SmartSearchChip, 'id' | 'relation'>) => {
    if (!chip.field || !chip.value.trim()) return
    smartChips.value = [
      ...smartChips.value,
      {
        id: Date.now() + Math.floor(Math.random() * 1000),
        relation: 'AND',
        ...chip
      }
    ]
  }

  const removeSmartChip = (id: number) => {
    smartChips.value = smartChips.value.filter((c) => c.id !== id)
  }

  const toggleProject = (name: string) => {
    const list = projects.value
    projects.value = list.includes(name)
      ? list.filter((n) => n !== name)
      : [...list, name]
  }

  /** 批量更新部分字段（供 slot 内容联动使用） */
  const patch = (partial: Partial<DatasetFilterParams>) => {
    if (partial.timeRange !== undefined) setTimeRange(partial.timeRange)
    if (partial.timeStart !== undefined) setTimeStart(partial.timeStart)
    if (partial.timeEnd !== undefined) setTimeEnd(partial.timeEnd)
    if (partial.vehicleId !== undefined) vehicleId.value = partial.vehicleId
    if (partial.pingcode !== undefined) pingcode.value = partial.pingcode
    if (partial.businessSource !== undefined)
      businessSource.value = partial.businessSource
    qualityStatus.value = ''
    processStatus.value = 'STANDARDIZED'
    if (partial.lifecycleStatus !== undefined)
      lifecycleStatus.value = partial.lifecycleStatus
    if (partial.projects !== undefined) projects.value = [...partial.projects]
    if (partial.smartChips !== undefined)
      smartChips.value = [...partial.smartChips]
  }

  /** 重置所有筛选回默认（近 6 个月 + 其余全空） */
  const reset = () => {
    timeRange.value = '6months'
    fillDefaultRange()
    vehicleId.value = ''
    pingcode.value = ''
    businessSource.value = ''
    qualityStatus.value = ''
    processStatus.value = 'STANDARDIZED'
    lifecycleStatus.value = ''
    projects.value = []
    smartChips.value = []
  }

  return {
    // state
    timeRange,
    timeStart,
    timeEnd,
    vehicleId,
    pingcode,
    businessSource,
    qualityStatus,
    processStatus,
    lifecycleStatus,
    projects,
    smartChips,
    params,
    // actions
    setTimeRange,
    setTimeStart,
    setTimeEnd,
    addSmartChip,
    removeSmartChip,
    toggleProject,
    patch,
    reset,
    // 可选项常量
    BUSINESS_SOURCE_OPTIONS,
    QUALITY_OPTIONS,
    PROCESS_OPTIONS,
    LIFECYCLE_OPTIONS,
    PROJECT_OPTIONS
  }
}
