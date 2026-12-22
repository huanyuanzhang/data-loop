/**
 * 版本 tab 的 clip 详情 composable
 *
 * 职责：版本选择、筛选状态、分页、圈选、真实接口调用（/data/clip/page）
 * 不涉及：UI 渲染、路由跳转
 *
 * 设计稿依据：dataset_v1.html 1289-1382 行的「版本 tab + 版本数据详情」区域
 */
import { computed, reactive, ref, watch } from 'vue'
import type { DatasetVersionRespVO } from '@/api/data/dataset'
import type { ClipGtPreheatFilter, ClipItemStatus, ClipVO } from '@/api/data/slice'
import { queryClips } from '@/api/data/slice'
import { dateUtil, formatToDateTime } from '@/utils/dateUtil'
import {
  buildTagChips,
  deserializeTagGroups,
  removeTagCondition,
  serializeTagGroups,
  type TagGroupDraft
} from '@/components/TagFilter/tag-filter'
import type { QuickConditionSnapshot } from '@/api/data/mining/quickCondition'

// ── 枚举与选项（与后端 /data/clip/page 对齐） ────────────────────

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

/** 数据来源类型 */
export type ClipCutSourceType = 'raw' | 'slice'

/** 版本数据范围：整版 / 仅本版新增 */
export type VersionDataScope = 'ALL' | 'INCREMENT'

/** 时间范围快捷选项 */
export type TimeRangeQuick =
  | 'today'
  | 'yesterday'
  | '7days'
  | '30days'
  | '3months'
  | '6months'
  | 'custom'

const BUS_SOURCES: ClipBusinessSource[] = [
  'COLLECTION',
  'TRIGGER',
  'PINGCODE',
  'MANUAL',
  'MINING'
]
const PROCESS_STATUSES: ClipProcessStatus[] = [
  'SEGMENTED',
  'STANDARDIZING',
  'STANDARDIZED',
  'FAILED'
]
const QUALITY_STATUSES: ClipQualityStatus[] = ['UNKNOWN', 'PASS', 'WARNING', 'FAIL']
const LIFECYCLES: ClipLifecycle[] = ['ACTIVE', 'ARCHIVED', 'DEPRECATED']
const CUT_SOURCE_TYPES: ClipCutSourceType[] = ['raw', 'slice']

// ── 时间范围计算 ──────────────────────────────────────────

/** 把快捷选项转成具体起止日期（YYYYMMDD）；'custom' 由外部 timeStart/timeEnd 决定 */
const resolveQuickRange = (quick: TimeRangeQuick): { start: string; end: string } | null => {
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

// ── Composable ────────────────────────────────────────────

/** 'YYYYMMDD' → 'YYYY-MM-DD'（供 <input type="date"> 展示） */
const ymdToInput = (ym: string) => `${ym.slice(0, 4)}-${ym.slice(4, 6)}-${ym.slice(6, 8)}`

/** 'YYYYMMDD' → 本地起始时刻（00:00:00） */
const ymdToStart = (ym: string) => {
  const y = Number(ym.slice(0, 4))
  const m = Number(ym.slice(4, 6))
  const d = Number(ym.slice(6, 8))
  return formatToDateTime(new Date(y, m - 1, d, 0, 0, 0, 0))
}

/** 'YYYYMMDD' → 本地结束时刻（23:59:59） */
const ymdToEnd = (ym: string) => {
  const y = Number(ym.slice(0, 4))
  const m = Number(ym.slice(4, 6))
  const d = Number(ym.slice(6, 8))
  return formatToDateTime(new Date(y, m - 1, d, 23, 59, 59, 999))
}

/** 把车辆 ID 输入按 ，、,、/ 拆分成数组（去空、去首尾空格） */
const splitVehicleIds = (value: string): string[] =>
  value
    .split(/[，,\/]/)
    .map((item) => item.trim())
    .filter(Boolean)

/** 把 ID 输入按中文逗号、英文逗号拆分成数组（去空、去首尾空格） */
const splitIds = (value: string): string[] =>
  value
    .split(/[，,]/)
    .map((item) => item.trim())
    .filter(Boolean)

/** 版本发布时间 → 毫秒时间戳；未发布或时间无效时返回 undefined */
const releaseTimeMs = (version: DatasetVersionRespVO): number | undefined => {
  if (!version.releaseTime) return undefined
  const ms = dateUtil(version.releaseTime).valueOf()
  return Number.isNaN(ms) ? undefined : ms
}

/** 把批量输入（PingCode 编号 / Clip 编码）按 换行/逗号/空格/分号 拆分成数组（去空、去重、忽略大小写重复） */
export const parseCodes = (value: string): string[] => {
  const seen = new Set<string>()
  const out: string[] = []
  ;(value || '').split(/[\s,;，、；]+/).forEach((token) => {
    const key = token.trim()
    if (key && !seen.has(key.toLowerCase())) {
      seen.add(key.toLowerCase())
      out.push(key)
    }
  })
  return out
}

/** 统计批量输入识别到的编号数与去重数 */
export const countCodes = (value: string): { count: number; dup: number } => {
  const rawCount = (value || '').split(/[\s,;，、；]+/).filter((t) => t.trim()).length
  const ids = parseCodes(value)
  return { count: ids.length, dup: rawCount - ids.length }
}

export const useDatasetVersionDetail = (
  versions: () => DatasetVersionRespVO[],
  /** 是否处于版本 tab 激活态；false 时不主动拉取 clip */
  active: () => boolean = () => true
) => {
  /** 当前选中的版本 id（默认 = 第一个版本） */
  const selectedVersionId = ref<number | undefined>(versions()[0]?.id)
  /** 选中的版本对象 */
  const selectedVersion = computed<DatasetVersionRespVO | undefined>(() =>
    versions().find((v) => v.id === selectedVersionId.value)
  )

  /**
   * 「仅本版新增」的增量基准版本：按发布时间取当前版本之前最近一次发布的版本。
   * 当前版本尚未发布时取全列表最近一次发布；
   * 当前版本是第一个已发布版本时没有基准，返回 undefined（此时「仅本版新增」等同整版）。
   */
  const previousReleasedVersion = computed<DatasetVersionRespVO | undefined>(() => {
    const current = selectedVersion.value
    if (!current) return undefined
    const currentMs = releaseTimeMs(current)
    let prev: DatasetVersionRespVO | undefined
    let prevMs: number | undefined
    versions().forEach((v) => {
      if (v.id === current.id) return
      const ms = releaseTimeMs(v)
      if (ms == null) return
      // 已发布版本的发布时间必须早于当前版本的发布时间
      if (currentMs != null && ms >= currentMs) return
      if (prevMs == null || ms > prevMs) {
        prev = v
        prevMs = ms
      }
    })
    return prev
  })

  /** 时间 filter（默认近 6 个月） */
  const timeRange = ref<TimeRangeQuick>('6months')
  const timeStart = ref<string>('')
  const timeEnd = ref<string>('')

  /** 把默认「近 6 个月」起止日期同步到时间框展示 */
  const fillDefaultRange = () => {
    const range = resolveQuickRange('6months')
    timeStart.value = range ? ymdToInput(range.start) : ''
    timeEnd.value = range ? ymdToInput(range.end) : ''
  }
  fillDefaultRange()

  /** filter-grid 字段（设计稿 1320-1326 行） */
  const clipNo = ref<string>('')
  /** Clip 编码批量编号数组（批量弹框确认后写入，优先级高于单条输入） */
  const clipNos = ref<string[]>([])
  const vehicleId = ref<string>('')
  /** PingCode 单条手动输入文本 */
  const pingcode = ref<string>('')
  /** PingCode 批量编号数组（批量弹框确认后写入，优先级高于单条输入） */
  const pingcodes = ref<string[]>([])
  const businessSource = ref<ClipBusinessSource[]>([])
  const sourceRefIds = ref<string>('')
  const cutSourceType = ref<ClipCutSourceType | ''>('')
  const cutSourceIds = ref<string>('')
  const qualityStatus = ref<ClipQualityStatus | ''>('')
  const processStatus = ref<ClipProcessStatus | ''>('STANDARDIZED')
  const lifecycleStatus = ref<ClipLifecycle | ''>('')
  const clipPreheatStatusList = ref<string[]>([])
  const gtPreheatStatusList = ref<ClipGtPreheatFilter[]>([])
  /** 送标标记：AVAILABLE=可送标，UNAVAILABLE=不可送标，仅送标数据集使用 */
  const itemStatus = ref<ClipItemStatus | ''>('')
  /** 标注项目（多选，与数据集列表 taskType 一致，精确匹配） */
  const taskType = ref<string[]>([])
  /** 标签来源（多选，字典 tag_source_type，与数据搜索页一致） */
  const resultSources = ref<string[]>([])

  /** 标签筛选草稿（标签查询弹框的数据源） */
  const tagGroups = ref<TagGroupDraft[]>([])

  /** 标签筛选 chips（展示用） */
  const tagChips = computed(() => buildTagChips(tagGroups.value))

  /** 标签筛选参数（预留：后续换新接口作为 tagFilter 传给后端） */
  const tagFilter = computed(() => serializeTagGroups(tagGroups.value))

  /** 输入框展示文本：批量态显示「首个 等 N 个编号」，否则显示手动输入 */
  const pingcodeInput = computed(() =>
    pingcodes.value.length
      ? pingcodes.value[0] + (pingcodes.value.length > 1 ? ` 等 ${pingcodes.value.length} 个编号` : '')
      : pingcode.value
  )
  /** 是否处于批量态 */
  const pingcodeApplied = computed(() => pingcodes.value.length > 0)

  /** Clip 编码输入框展示文本：批量态显示「首个 等 N 个编码」，否则显示手动输入 */
  const clipNoInput = computed(() =>
    clipNos.value.length
      ? clipNos.value[0] + (clipNos.value.length > 1 ? ` 等 ${clipNos.value.length} 个编码` : '')
      : clipNo.value
  )
  /** Clip 编码是否处于批量态 */
  const clipNoApplied = computed(() => clipNos.value.length > 0)

  /** 业务来源 ID 批量数组（批量弹框确认后写入，优先级高于单条输入） */
  const sourceRefIdList = ref<string[]>([])
  /** 业务来源 ID 输入框展示文本：批量态显示「首个 等 N 个 ID」，否则显示手动输入 */
  const sourceRefIdInput = computed(() =>
    sourceRefIdList.value.length
      ? sourceRefIdList.value[0] +
        (sourceRefIdList.value.length > 1 ? ` 等 ${sourceRefIdList.value.length} 个 ID` : '')
      : sourceRefIds.value
  )
  /** 业务来源 ID 是否处于批量态 */
  const sourceRefIdApplied = computed(() => sourceRefIdList.value.length > 0)

  /** 数据来源 ID 批量数组（批量弹框确认后写入，优先级高于单条输入） */
  const cutSourceIdList = ref<string[]>([])
  /** 数据来源 ID 输入框展示文本：批量态显示「首个 等 N 个 ID」，否则显示手动输入 */
  const cutSourceIdInput = computed(() =>
    cutSourceIdList.value.length
      ? cutSourceIdList.value[0] +
        (cutSourceIdList.value.length > 1 ? ` 等 ${cutSourceIdList.value.length} 个 ID` : '')
      : cutSourceIds.value
  )
  /** 数据来源 ID 是否处于批量态 */
  const cutSourceIdApplied = computed(() => cutSourceIdList.value.length > 0)

  /** 圈选 clip 集合：key(clipId || clipNo) → ClipVO */
  const pickedMap = ref<Map<string, ClipVO>>(new Map())

  /** clip 圈选 key（clipId 优先，兜底 clipNo） */
  const clipKey = (c: ClipVO) => c.clipId || c.clipNo || ''

  /** 圈选的 id 集合（供复选框勾选态判断） */
  const pickedIds = computed(() => new Set(pickedMap.value.keys()))

  /** 分页（游标分页） */
  const page = reactive({ pageNum: 1, pageSize: 200 })
  const hasMore = ref(false)
  const hasPrev = ref(false)
  const firstClipId = ref('')
  const lastClipId = ref('')

  /** 当前页 clip 数据（服务端分页） */
  const clips = ref<ClipVO[]>([])
  const total = ref(0)
  const loading = ref(false)

  /** 版本数据范围：整版（ALL）/ 仅本版新增（INCREMENT） */
  const versionDataScope = ref<VersionDataScope>('ALL')

  /**
   * 页面查询请求体（与数据搜索页 buildQueryRequest 同构），fetchClips 与仿真导出共用，
   * 避免两处构造漂移；direction 控制游标方向，导出摊开后 page/sort/tagFilter 由后端忽略
   */
  const buildQueryRequest = (direction?: 'NEXT' | 'PREV') => {
    const v = selectedVersion.value
    if (!v) return null
    const onlyIncrement = versionDataScope.value === 'INCREMENT'
    // 增量基准 = 上一个已发布版本的发布时间；首版没有基准，按整版查询
    const prevReleaseTime = previousReleasedVersion.value?.releaseTime
    // 原值含毫秒，格式化只保留到秒会截断毫秒导致对比失效，统一加 1 秒兜底
    const incrementBaseline =
      onlyIncrement && prevReleaseTime
        ? formatToDateTime(dateUtil(prevReleaseTime).add(1, 'second'))
        : undefined
    // 无基准时「仅本版新增」等同整版，不下发增量过滤
    const onlyVersionIncrement = onlyIncrement && !!incrementBaseline
    const range =
      timeRange.value === 'custom'
        ? { start: timeStart.value.replace(/-/g, ''), end: timeEnd.value.replace(/-/g, '') }
        : resolveQuickRange(timeRange.value)
    return {
      querySource: 'DATASET' as const,
        collectTime: {
          start: range?.start ? ymdToStart(range.start) : undefined,
          end: range?.end ? ymdToEnd(range.end) : undefined
        },
      dataset: {
        datasetId: v.datasetId,
        versionId: v.id,
          // 版本发布时间统一为 yyyy-MM-dd HH:mm:ss（增量过滤基准 = 上一已发布版本）
        onlyVersionIncrement,
        versionReleaseTime: incrementBaseline,
        itemStatus: itemStatus.value || undefined,
        clipPreheatStatusList: clipPreheatStatusList.value.length
          ? [...clipPreheatStatusList.value]
          : undefined,
        gtPreheatStatusList: gtPreheatStatusList.value.length
          ? gtPreheatStatusList.value.map((item) => ({
              labelType: item.labelType,
              statuses: [...item.statuses]
            }))
          : undefined
      },
      metadataFilter: {
        // 批量态只传 clipNos 数组，手动输入仍传单个 clipNo
        clipNo: clipNos.value.length ? undefined : clipNo.value || undefined,
        clipNos: clipNos.value.length ? [...clipNos.value] : undefined,
        vehicleIds: splitVehicleIds(vehicleId.value),
        sourceTypes: businessSource.value,
        // 批量态只传 sourceRefIds 数组，手动输入仍按逗号拆分
        sourceRefIds: sourceRefIdList.value.length
          ? [...sourceRefIdList.value]
          : splitIds(sourceRefIds.value),
        pingcodes:
          pingcodes.value.length
            ? [...pingcodes.value]
            : pingcode.value.trim()
              ? parseCodes(pingcode.value)
              : undefined,
        qualityStatus: undefined,
        standardizationStatus: 'STANDARDIZED' as const,
        artifactTypes: [],
        cutSourceType: cutSourceType.value || undefined,
        cutSourceIds: cutSourceIdList.value.length
          ? [...cutSourceIdList.value]
          : splitIds(cutSourceIds.value),
        lifecycleStatus: lifecycleStatus.value || undefined,
        taskTypeList: taskType.value.length ? taskType.value : undefined
      },
      tagFilter: tagFilter.value,
      // 标签来源与 metadataFilter / tagFilter 同级；未选时不传，避免后端按空数组过滤
      resultSources: resultSources.value.length ? [...resultSources.value] : undefined,
      page: {
        pageNum: page.pageNum,
        pageSize: page.pageSize,
        startClipId: direction === 'PREV' ? firstClipId.value : '',
        endClipId: direction === 'NEXT' ? lastClipId.value : '',
        direction
      }
    }
  }

  const quickConditionSnapshot = computed<QuickConditionSnapshot>(() => {
    const request = buildQueryRequest()
    return {
      collectTime: request?.collectTime || {},
      dataset: request?.dataset,
      metadataFilter: request?.metadataFilter,
      tagFilter: request?.tagFilter,
      resultSources: request?.resultSources
    }
  })

  const applyQuickCondition = async (snapshot: QuickConditionSnapshot, done?: () => void) => {
    const metadata = snapshot.metadataFilter || {}
    timeRange.value = 'custom'
    timeStart.value = snapshot.collectTime?.start?.slice(0, 10) || ''
    timeEnd.value = snapshot.collectTime?.end?.slice(0, 10) || ''
    clipNo.value = metadata.clipNo || ''
    clipNos.value = [...(metadata.clipNos || [])]
    vehicleId.value = (metadata.vehicleIds || []).join(',')
    pingcode.value = ''
    pingcodes.value = [...(metadata.pingcodes || [])]
    businessSource.value = [...(metadata.sourceTypes || [])] as ClipBusinessSource[]
    sourceRefIds.value = ''
    sourceRefIdList.value = [...(metadata.sourceRefIds || [])]
    cutSourceType.value = (metadata.cutSourceType || '') as ClipCutSourceType | ''
    cutSourceIds.value = ''
    cutSourceIdList.value = [...(metadata.cutSourceIds || [])]
    lifecycleStatus.value = (metadata.lifecycleStatus || '') as ClipLifecycle | ''
    taskType.value = [...(metadata.taskTypeList || [])]
    resultSources.value = [...(snapshot.resultSources || [])]
    itemStatus.value = (snapshot.dataset?.itemStatus || '') as ClipItemStatus | ''
    clipPreheatStatusList.value = [...(snapshot.dataset?.clipPreheatStatusList || [])]
    gtPreheatStatusList.value = (snapshot.dataset?.gtPreheatStatusList || []).map((item) => ({
      labelType: item.labelType,
      statuses: [...item.statuses]
    }))
    tagGroups.value = await deserializeTagGroups(snapshot.tagFilter || [])
    pickedMap.value = new Map()
    page.pageNum = 1
    await fetchClips()
    done?.()
  }

  /** 拉取当前版本、当前筛选下的 clip 分页（游标分页） */
  const fetchClips = async (direction?: 'NEXT' | 'PREV') => {
    if (!selectedVersion.value) {
      clips.value = []
      total.value = 0
      return
    }
    loading.value = true
    try {
      const resp = await queryClips(buildQueryRequest(direction)!)
      clips.value = resp.clips ?? []
      total.value = resp.pageInfo?.total ?? 0
      hasMore.value = resp.pageInfo?.hasMore ?? false
      hasPrev.value = resp.pageInfo?.hasPrev ?? false
      firstClipId.value = resp.pageInfo?.firstClipId || ''
      lastClipId.value = resp.pageInfo?.lastClipId || ''
    } catch {
      clips.value = []
      total.value = 0
    } finally {
      loading.value = false
    }
  }

  /** 当前页（兼容模板 pagedClips 语义） */
  const pagedClips = computed(() => clips.value)

  /** 圈选状态：当前页全选 / 部分选 / 全不选 */
  const pickStateOnPage = computed<'none' | 'partial' | 'all'>(() => {
    if (!clips.value.length) return 'none'
    const all = clips.value.every((c) => pickedMap.value.has(clipKey(c)))
    if (all) return 'all'
    const any = clips.value.some((c) => pickedMap.value.has(clipKey(c)))
    return any ? 'partial' : 'none'
  })

  const pickedCount = computed(() => pickedMap.value.size)

  /** 圈选的 ClipVO 列表（提交「加入/新建数据集」用） */
  const pickedClips = computed(() => Array.from(pickedMap.value.values()))

  // ── Actions ───────────────────────────────────────────

  const selectVersion = (id: number) => {
    selectedVersionId.value = id
    pickedMap.value = new Map()
    page.pageNum = 1
    void fetchClips()
  }

  /** 切换版本数据范围（整版 / 仅本版新增）：清空圈选并重新查询 */
  const setVersionDataScope = (scope: VersionDataScope) => {
    if (versionDataScope.value === scope) return
    versionDataScope.value = scope
    pickedMap.value = new Map()
    page.pageNum = 1
    void fetchClips()
  }

  const setTimeRange = (quick: TimeRangeQuick) => {
    timeRange.value = quick
    if (quick !== 'custom') {
      const range = resolveQuickRange(quick)
      timeStart.value = range ? ymdToInput(range.start) : ''
      timeEnd.value = range ? ymdToInput(range.end) : ''
    }
    page.pageNum = 1
    void fetchClips()
  }

  const setTimeStart = (value: string) => {
    timeStart.value = value
    timeRange.value = 'custom'
    page.pageNum = 1
    void fetchClips()
  }

  const setTimeEnd = (value: string) => {
    timeEnd.value = value
    timeRange.value = 'custom'
    page.pageNum = 1
    void fetchClips()
  }

  /** 重置所有 filter：时间 / 字段 / 智能搜索 chips / 圈选 */
  const resetFilter = () => {
    timeRange.value = '6months'
    fillDefaultRange()
    clipNo.value = ''
    clipNos.value = []
    vehicleId.value = ''
    pingcode.value = ''
    pingcodes.value = []
    businessSource.value = []
    sourceRefIds.value = ''
    sourceRefIdList.value = []
    cutSourceType.value = ''
    cutSourceIds.value = ''
    cutSourceIdList.value = []
    qualityStatus.value = ''
    processStatus.value = 'STANDARDIZED'
    lifecycleStatus.value = ''
    itemStatus.value = ''
    clipPreheatStatusList.value = []
    gtPreheatStatusList.value = []
    taskType.value = []
    resultSources.value = []
    tagGroups.value = []
    pickedMap.value = new Map()
    page.pageNum = 1
    void fetchClips()
  }

  /** 查询按钮：回到第 1 页并请求 */
  const changeField = () => {
    pickedMap.value = new Map()
    page.pageNum = 1
    void fetchClips()
  }

  /** 手动输入 PingCode：清空批量态 */
  const onPingcodeInput = (value: string) => {
    pingcodes.value = []
    pingcode.value = value
  }

  /** 批量确认：写入编号数组并立即查询（清空单值输入与圈选，避免残留旧条件/不可见 Clip） */
  const applyPingcodeBatch = (ids: string[]) => {
    pingcodes.value = ids
    pingcode.value = ''
    pickedMap.value = new Map()
    page.pageNum = 1
    void fetchClips()
  }

  /** 手动输入 Clip 编码：清空批量态 */
  const onClipNoInput = (value: string) => {
    clipNos.value = []
    clipNo.value = value
  }

  /** Clip 编码批量确认：写入编码数组并立即查询（清空单值输入与圈选，避免残留旧条件/不可见 Clip） */
  const applyClipNoBatch = (ids: string[]) => {
    clipNos.value = ids
    clipNo.value = ''
    pickedMap.value = new Map()
    page.pageNum = 1
    void fetchClips()
  }

  /** 手动输入业务来源 ID：清空批量态 */
  const onSourceRefIdInput = (value: string) => {
    sourceRefIdList.value = []
    sourceRefIds.value = value
  }

  /** 业务来源 ID 批量确认：写入 ID 数组并立即查询（清空单值输入与圈选） */
  const applySourceRefIdBatch = (ids: string[]) => {
    sourceRefIdList.value = ids
    sourceRefIds.value = ''
    pickedMap.value = new Map()
    page.pageNum = 1
    void fetchClips()
  }

  /** 手动输入数据来源 ID：清空批量态 */
  const onCutSourceIdInput = (value: string) => {
    cutSourceIdList.value = []
    cutSourceIds.value = value
  }

  /** 数据来源 ID 批量确认：写入 ID 数组并立即查询（清空单值输入与圈选） */
  const applyCutSourceIdBatch = (ids: string[]) => {
    cutSourceIdList.value = ids
    cutSourceIds.value = ''
    pickedMap.value = new Map()
    page.pageNum = 1
    void fetchClips()
  }

  // ── 圈选相关 ─────────────────────────────────────────

  const togglePick = (clip: ClipVO, on?: boolean) => {
    const key = clipKey(clip)
    const next = new Map(pickedMap.value)
    if (on === undefined) {
      if (next.has(key)) next.delete(key)
      else next.set(key, clip)
    } else if (on) {
      next.set(key, clip)
    } else {
      next.delete(key)
    }
    pickedMap.value = next
  }

  const togglePickAllOnPage = (next: boolean) => {
    const m = new Map(pickedMap.value)
    clips.value.forEach((c) => {
      if (next) m.set(clipKey(c), c)
      else m.delete(clipKey(c))
    })
    pickedMap.value = m
  }

  const clearPicks = () => {
    pickedMap.value = new Map()
  }

  // ── 标签筛选（弹框接入，后端暂不支持 /data/clip/page 传参） ──

  const applyTagGroups = (groups: TagGroupDraft[]) => {
    tagGroups.value = groups
  }

  const removeTagChip = (id: string) => {
    tagGroups.value = removeTagCondition(tagGroups.value, id)
  }

  // ── 分页 ────────────────────────────────────────────

  const changePrevPage = () => {
    if (!hasPrev.value) return
    page.pageNum = Math.max(1, page.pageNum - 1)
    void fetchClips('PREV')
  }

  const changeNextPage = () => {
    if (!hasMore.value) return
    page.pageNum += 1
    void fetchClips('NEXT')
  }

  const changePageSize = (size: number) => {
    page.pageSize = size
    page.pageNum = 1
    void fetchClips()
  }

  /**
   * versions 引用变化时，仅在选中版本失效时重置并重查；
   * 避免每次重拉版本列表（如切 tab 触发 fetchVersions）都重复请求 clip。
   */
  watch(
    () => versions(),
    (list) => {
      if (!active() || !list.length) return
      if (!list.find((v) => v.id === selectedVersionId.value)) {
        selectedVersionId.value = list[0]?.id
        pickedMap.value = new Map()
        page.pageNum = 1
        void fetchClips()
      }
    }
  )

  /**
   * 版本 tab 激活态变为激活时拉取 clip。
   * 面板由 versions.length 延迟挂载，因此首次执行必须 immediate。
   */
  watch(
    active,
    (isActive) => {
      if (!isActive) return
      const list = versions()
      if (!list.length) return
      if (!list.find((v) => v.id === selectedVersionId.value)) {
        selectedVersionId.value = list[0]?.id
        pickedMap.value = new Map()
        page.pageNum = 1
      }
      void fetchClips()
    },
    { immediate: true }
  )

  return {
    // state
    selectedVersionId,
    selectedVersion,
    timeRange,
    timeStart,
    timeEnd,
    vehicleId,
    pingcode,
    pingcodes,
    pingcodeInput,
    pingcodeApplied,
    businessSource,
    sourceRefIds,
    sourceRefIdList,
    sourceRefIdInput,
    sourceRefIdApplied,
    cutSourceType,
    cutSourceIds,
    cutSourceIdList,
    cutSourceIdInput,
    cutSourceIdApplied,
    qualityStatus,
    processStatus,
    lifecycleStatus,
    itemStatus,
    clipPreheatStatusList,
    gtPreheatStatusList,
    taskType,
    resultSources,
    tagGroups,
    tagChips,
    tagFilter,
    pickedIds,
    pickStateOnPage,
    pickedCount,
    pickedClips,
    clipNo,
    clipNos,
    clipNoInput,
    clipNoApplied,
    page,
    hasMore,
    hasPrev,
    clips,
    pagedClips,
    total,
    loading,
    versionDataScope,
    quickConditionSnapshot,
    // actions
    selectVersion,
    setVersionDataScope,
    setTimeRange,
    setTimeStart,
    setTimeEnd,
    changeField,
    resetFilter,
    fetchClips,
    buildQueryRequest,
    applyQuickCondition,
    onPingcodeInput,
    applyPingcodeBatch,
    onClipNoInput,
    applyClipNoBatch,
    onSourceRefIdInput,
    applySourceRefIdBatch,
    onCutSourceIdInput,
    applyCutSourceIdBatch,
    parseCodes,
    countCodes,
    togglePick,
    togglePickAllOnPage,
    clearPicks,
    applyTagGroups,
    removeTagChip,
    changePrevPage,
    changeNextPage,
    changePageSize,
    // constants（设计稿 1322-1326 行的可选项，供模板渲染）
    BUSINESS_SOURCE_OPTIONS: BUS_SOURCES,
    QUALITY_OPTIONS: QUALITY_STATUSES,
    PROCESS_OPTIONS: PROCESS_STATUSES,
    LIFECYCLE_OPTIONS: LIFECYCLES,
    CUT_SOURCE_OPTIONS: CUT_SOURCE_TYPES
  }
}
