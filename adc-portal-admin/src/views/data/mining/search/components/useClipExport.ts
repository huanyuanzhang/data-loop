import { computed, ref } from 'vue'
import * as SliceApi from '@/api/data/slice'
import type {
  ClipQualityStatus,
  ClipVO,
  ClipConditionGroup,
  ClipMetadataFilter,
  ClipSortRequest,
  ClipTagSummaryGroup,
  ClipTagSummaryResponse,
  ClipTagSummarySegment,
  ClipTimeRange
} from '@/api/data/slice'
import { useMessage } from '@/hooks/web/useMessage'
import { createCsvTarget, ExportAbortedError, supportsFileStream, type CsvTarget } from './clipCsv'

export type ClipExportType = 'list' | 'tagSummary'

export interface ClipExportCondition {
  collectTime: ClipTimeRange
  metadataFilter?: ClipMetadataFilter
  tagFilter?: ClipConditionGroup[]
  /** 标签来源（字典 tag_source_type，多选），与 metadataFilter / tagFilter 同级 */
  resultSources?: string[]
  sort?: ClipSortRequest[]
}

export interface UseClipExportOptions {
  /** 当前检索条件（不含分页），导出与页面查询共用同一套条件 */
  buildCondition: () => ClipExportCondition
  getTotal: () => number
  getSelectedClips: () => ClipVO[]
  formatQualityStatus: (value?: ClipQualityStatus) => string
  formatTimestamp: (value?: number) => string
}

const EXPORT_PAGE_SIZE = 500
/** /tagSummary/batchByNo 单次最多 50 个 clipNo */
const TAG_SUMMARY_BATCH_SIZE = 50
/** 受限并发避免压垮后端 */
const TAG_SUMMARY_CONCURRENCY = 3
/** 进度同步间隔毫秒数：期间计数先落在普通变量，避免逐行触发响应式渲染 */
const PROGRESS_SYNC_INTERVAL = 200

const LIST_HEADER = ['Clip 编号', '车辆 ID', '业务来源 ID', '质量状态', '标注项目', 'Clip 路径', '开始时间', '结束时间']

const SUMMARY_HEADER = [
  'Clip 编号',
  '标签编码',
  '标签名称',
  '标签路径',
  '类目路径',
  '值类型',
  '标签值',
  '结果来源',
  '打标级别',
  '起始帧号',
  '结束帧号',
  '区间起始时间',
  '区间结束时间'
]

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
/** 让出主线程一个宏任务：给浏览器绘制进度与响应输入（含取消按钮）的机会 */
const yieldToMain = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

const fileNameStamp = () => {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
}

export const useClipExport = (options: UseClipExportOptions) => {
  const message = useMessage()

  const confirmVisible = ref(false)
  const exportType = ref<ClipExportType>('list')
  const scope = ref<'selected' | 'all'>('all')
  const progressVisible = ref(false)
  const running = ref(false)
  const doneCount = ref(0)
  const totalCount = ref(0)
  const failedClipCount = ref(0)
  const streamSupported = supportsFileStream()
  /** 协作式取消：中断翻页循环与并发任务，在请求间隙生效 */
  let cancelled = false
  /** 进度节流：行/条级计数先累计到普通变量，随页边界或定时器统一写入响应式状态 */
  let pendingDoneDelta = 0
  let pendingFailedDelta = 0
  let progressTimer: ReturnType<typeof setTimeout> | null = null

  const flushProgress = () => {
    if (progressTimer) {
      clearTimeout(progressTimer)
      progressTimer = null
    }
    if (pendingDoneDelta) doneCount.value += pendingDoneDelta
    if (pendingFailedDelta) failedClipCount.value += pendingFailedDelta
    pendingDoneDelta = 0
    pendingFailedDelta = 0
  }

  const bumpProgress = (done = 0, failed = 0) => {
    pendingDoneDelta += done
    pendingFailedDelta += failed
    if (!progressTimer) progressTimer = setTimeout(flushProgress, PROGRESS_SYNC_INTERVAL)
  }

  const percentage = computed(() =>
    totalCount.value > 0
      ? Math.min(100, Math.round((doneCount.value / totalCount.value) * 100))
      : 0
  )

  const buildListRow = (clip: ClipVO) => [
    clip.clipNo,
    clip.vehicleId,
    clip.sourceRefId,
    options.formatQualityStatus(clip.qualityStatus),
    Object.keys(clip.labelStatus || {}).join('/'),
    clip.clipPath,
    options.formatTimestamp(clip.startTime),
    options.formatTimestamp(clip.endTime)
  ]

  const buildSummaryRow = (
    clip: ClipVO,
    group: ClipTagSummaryGroup,
    segment?: ClipTagSummarySegment
  ) => [
    clip.clipNo,
    group.tagCode,
    group.tagName,
    group.tagPath,
    group.categoryNamePath,
    group.valueType,
    group.tagValue,
    group.resultSource,
    segment?.levels?.length ? segment.levels.join('/') : group.level,
    segment?.firstFrameNo,
    segment?.lastFrameNo,
    segment?.firstFrameTs,
    segment?.lastFrameTs
  ]

  const withRetry = async <T>(task: () => Promise<T>): Promise<T> => {
    try {
      return await task()
    } catch (error) {
      if (cancelled) throw error
      await sleep(500)
      return await task()
    }
  }

  /** 逐页游标翻页：以 hasMore + lastClipId 终止，回调整页消费，进度在页边界节流推进 */
  const forEachQueryPage = async (
    consume: (clips: ClipVO[]) => Promise<void>
  ) => {
    const condition = options.buildCondition()
    let pageNum = 1
    let startClipId = ''
    let endClipId = ''
    let hasMore = true
    while (hasMore && !cancelled) {
      const resp = await withRetry(() =>
        SliceApi.queryClips({
          ...condition,
          // 导出场景标识：与页面常规查询区分
          querySource: 'EXPORT',
          page: {
            pageNum,
            pageSize: EXPORT_PAGE_SIZE,
            startClipId: pageNum > 1 ? startClipId : undefined,
            endClipId: pageNum > 1 ? endClipId : undefined,
            direction: pageNum > 1 ? 'NEXT' : undefined
          }
        })
      )
      // /query 游标响应通常不带 total，分母依赖初始化时的已知总数；响应带 total 时才覆盖
      const pageTotal = resp.total ?? resp.pageInfo?.total
      if (pageTotal != null && pageTotal > 0) totalCount.value = pageTotal
      await consume(resp.clips || [])
      hasMore = resp.pageInfo?.hasMore ?? false
      startClipId = resp.pageInfo?.firstClipId || ''
      endClipId = resp.pageInfo?.lastClipId || ''
      if (hasMore && (!startClipId || !endClipId)) break
      pageNum += 1
      // 页边界统一落一次进度并让出主线程，浏览器得以绘制进度、处理取消
      flushProgress()
      await yieldToMain()
    }
  }

  /** 整页一次性拼接追加；计数走节流累计，不逐行写响应式状态 */
  const appendListRows = async (target: CsvTarget, clips: ClipVO[]) => {
    if (cancelled || !clips.length) return
    await target.appendRows(clips.map((clip) => buildListRow(clip)))
    bumpProgress(clips.length)
  }

  const appendSummaryRows = async (
    target: CsvTarget,
    clip: ClipVO,
    summary?: ClipTagSummaryResponse
  ) => {
    const groups = summary?.groups || []
    // 先同步拼齐该 Clip 的全部行再一次写入：减少 await 次数，行也不会被并发批次隔开
    const rows: unknown[][] = []
    for (const group of groups) {
      const segments = group.segments?.length ? group.segments : [undefined]
      for (const segment of segments) {
        rows.push(buildSummaryRow(clip, group, segment))
      }
    }
    if (rows.length) await target.appendRows(rows)
  }

  const appendTagSummaries = async (target: CsvTarget, clips: ClipVO[]) => {
    const queue = clips.filter((clip) => clip.clipNo)
    const batches: ClipVO[][] = []
    for (let i = 0; i < queue.length; i += TAG_SUMMARY_BATCH_SIZE) {
      batches.push(queue.slice(i, i + TAG_SUMMARY_BATCH_SIZE))
    }
    let index = 0
    const worker = async () => {
      while (index < batches.length && !cancelled) {
        const batch = batches[index++] as ClipVO[]
        try {
          const summaries = await withRetry(() =>
            SliceApi.getClipTagSummaryBatch(batch.map((clip) => clip.clipNo as string))
          )
          if (cancelled) return
          // 响应可能不存在的编号被跳过，按 clipNo 建索引保持 CSV 行序与页面一致
          const summaryMap = new Map(
            (summaries || []).map((summary) => [summary.clipNo, summary])
          )
          for (const clip of batch) {
            const summary = summaryMap.get(clip.clipNo as string)
            await appendSummaryRows(target, clip, summary)
            bumpProgress(1, summary ? 0 : 1)
          }
        } catch {
          bumpProgress(batch.length, batch.length)
        }
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(TAG_SUMMARY_CONCURRENCY, batches.length) }, worker)
    )
  }

  const runExport = async () => {
    cancelled = false
    running.value = true
    doneCount.value = 0
    failedClipCount.value = 0
    pendingDoneDelta = 0
    pendingFailedDelta = 0
    const type = exportType.value
    const selected = scope.value === 'selected' ? options.getSelectedClips() : []
    // 分母用页面 /all 接口的已知总数初始化，否则 /query 翻页不带 total 时进度条恒为 0%
    totalCount.value = selected.length || options.getTotal()
    const suggestedName = `${type === 'list' ? 'Clip列表' : 'Clip标签汇总'}_${fileNameStamp()}.csv`
    let target: CsvTarget | null = null
    try {
      target = await createCsvTarget(suggestedName)
      await target.appendRow(type === 'list' ? LIST_HEADER : SUMMARY_HEADER)
      if (type === 'list') {
        if (selected.length) {
          await appendListRows(target, selected)
        } else {
          await forEachQueryPage((clips) => appendListRows(target as CsvTarget, clips))
        }
      } else if (selected.length) {
        await appendTagSummaries(target, selected)
      } else {
        await forEachQueryPage((clips) => appendTagSummaries(target as CsvTarget, clips))
      }
      if (cancelled) {
        await target.cancel()
        message.warning('已取消导出')
        return
      }
      // 收尾前把剩余计数一次性写入，保证完成提示里的数字准确
      flushProgress()
      await target.finish()
      const unit = type === 'list' ? '条 Clip' : '个 Clip 的标签汇总'
      const failedTip = failedClipCount.value
        ? `，其中 ${failedClipCount.value} 个 Clip 的标签汇总获取失败`
        : ''
      message.success(`导出完成，共 ${doneCount.value} ${unit}${failedTip}`)
    } catch (error) {
      await target?.cancel()
      if (error instanceof ExportAbortedError) return
      if (cancelled) {
        message.warning('已取消导出')
        return
      }
      message.error(`导出失败：${(error as Error)?.message || '未知错误'}`)
    } finally {
      flushProgress()
      running.value = false
      progressVisible.value = false
    }
  }

  const openExport = (type: ClipExportType) => {
    if (running.value) return
    exportType.value = type
    scope.value = options.getSelectedClips().length ? 'selected' : 'all'
    confirmVisible.value = true
  }

  const confirmExport = () => {
    confirmVisible.value = false
    progressVisible.value = true
    void runExport()
  }

  const cancelExport = () => {
    cancelled = true
  }

  return {
    confirmVisible,
    exportType,
    scope,
    streamSupported,
    progressVisible,
    running,
    doneCount,
    totalCount,
    failedClipCount,
    percentage,
    openExport,
    confirmExport,
    cancelExport
  }
}
