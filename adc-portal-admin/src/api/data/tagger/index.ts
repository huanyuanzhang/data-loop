import request from '@/config/axios'
import { joinUrl } from '@/utils/url'

export interface TaggerVO {
  id: number
  taggerCode: string
  taggerName: string
  status: 'ONLINE' | 'OFFLINE' | string
  versionId?: number
  versionNo?: string
  pipelineId?: string
  pipelineName?: string
  owner?: string
  description?: string
  // 有效标签关联行数（值粒度），对应列表「标签个数」列
  tagCnt?: number
  createdAt?: string | number
  updatedAt?: string | number
}

export interface TaggerVersionVO {
  id: number
  taggerId?: number
  version: string
  status: 'ACTIVE' | 'DEPRECATED' | string
  releaseNote?: string
  activatedAt?: string | number
  activatedBy?: string
  createdAt?: string | number
  updatedAt?: string | number
}

export interface TaggerScopeVO {
  id: number
  taggerId: number
  sourceType: string
  enabled: boolean
  effectiveFrom?: string | number
  effectiveTo?: string | number
  createdAt?: string | number
  updatedAt?: string | number
}

export interface TaggerTagVO {
  id: number
  taggerId?: number
  taggerCode?: string
  tagCode: string
  tagValue?: string
  tagValueType?: string
  remark?: string
  createTime?: string | number
  updateTime?: string | number
}

export interface TaggerTagItemReqVO {
  tagCode: string
  tagValue: string
  remark?: string
}

export interface TaggerTagSaveReqVO {
  taggerCode: string
  items: TaggerTagItemReqVO[]
}

export interface TaggerTagSaveRespVO {
  added: number
  skipped: number
}

export interface PipelineOptionVO {
  pipelineId: string
  pipelineName: string
  taskKeys?: string[]
}

export interface TaggerMetadataVO {
  pipelines: PipelineOptionVO[]
  sourceTypes: string[]
}

export interface TaggerDetailVO {
  tagger: TaggerVO
  versions: TaggerVersionVO[]
  scopes: TaggerScopeVO[]
  tagCodes?: TaggerTagVO[]
}

export interface PageRows<T> {
  total: number
  rows: T[]
  list?: T[]
}

export interface TaggerPageParams {
  keyword?: string
  status?: string
  // 按标签反查：只返回在 tagger_tag 里有该 tagCode 有效行的 tagger
  tagCode?: string
  // 细到标签值反查，需与 tagCode 一起传（ENUM 才有值级）
  tagValue?: string
  pageNum: number
  pageSize: number
}

export interface TaggerCreateReqVO {
  taggerCode: string
  taggerName: string
  description?: string
  owner?: string
  pipelineId?: string | null
  version?: { version: string; releaseNote?: string; activate: boolean } | null
  scopes: Array<{
    sourceType: string
    enabled: boolean
    effectiveFrom?: string | null
    effectiveTo?: string | null
  }>
  // 初始标签关联（可空；item 结构与绑定标签一致，建档同事务写入）
  tags?: TaggerTagItemReqVO[] | null
}

export interface TaggerBackfillSegmentVO {
  id?: number
  segmentNo?: number
  seqFrom?: number
  seqTo?: number
  cursor?: number
  status?: 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED' | string
}

export interface TaggerBackfillTaskVO {
  id: number
  taskType: 'BACKFILL' | 'RETAG' | 'RETRY' | string
  triggerMode?: 'MANUAL' | 'SCHEDULED' | 'EVENT' | string
  status:
    | 'RUNNING'
    | 'PAUSED'
    | 'COMPLETED'
    | 'COMPLETED_WITH_ERRORS'
    | 'CLOSED'
    | string
  taggerId: number
  taggerName?: string
  targetVersion?: string
  batchSize?: number
  dispatchTimeoutSec?: number
  rateLimit?: number
  endReason?: string
  pausedBy?: string
  pausedAt?: string | number
  createdBy?: string
  createdAt?: string | number
  finishedAt?: string | number
  segments?: TaggerBackfillSegmentVO[]
}

export interface TaggerBackfillSegmentProgressVO extends TaggerBackfillSegmentVO {
  progressPercent?: number
}

export interface TaggerBackfillProgressVO {
  taskId: number
  taskType?: string
  triggerMode?: string
  status?: string
  taggerId: number
  targetVersion?: string
  endReason?: string
  createdAt?: string | number
  finishedAt?: string | number
  totalSegments?: number
  completedSegments?: number
  segments?: TaggerBackfillSegmentProgressVO[]
  remainingGapCount?: number
  inflightRunCount?: number
  dispatchedBatchCount?: number
  settledBatchCount?: number
  cumulativeAttemptCount?: number
  cumulativeSuccessCount?: number
  cumulativeFailedCount?: number
}

export interface TaggerBackfillPageParams {
  status?: string
  taggerId?: number
  targetVersion?: string
  taskType?: string
  pageNum: number
  pageSize: number
}

export interface TaggerBackfillCreateReqVO {
  taggerId: number
  taskType: 'BACKFILL' | 'RETAG' | 'RETRY' | string
  triggerMode?: 'MANUAL' | 'SCHEDULED' | 'EVENT' | string
  batchSize?: number
  rateLimit?: number
  dispatchTimeoutSec?: number
}

export interface TaggerPendingEventVO {
  id: number
  eventType?: 'PIPELINE_CALLBACK' | 'CLIP_CREATED' | string
  status?: 'WAITING' | 'PROCESSING' | 'DONE' | 'QUARANTINED' | string
  topic?: string
  tag?: string
  consumerGroup?: string
  messageId?: string
  payload?: string
  pipelineId?: string
  pipelineRunId?: string
  clipNo?: string
  retryCount?: number
  lastError?: string
  firstReceivedAt?: string | number
  nextRetryAt?: string | number
  createdAt?: string | number
  updatedAt?: string | number
}

// Tagger 回调到达记录（失败回调列表按 exec_status='FAILED' 过滤）
export interface TaggerCallbackRecordVO {
  id: number
  pipelineId?: string
  pipelineRunId?: string
  clipNo?: string
  // 无 results / inputs 的 item 级失败为 ''
  taggerCode?: string
  // 已登记 tagger 的 ID；未登记为 null
  taggerId?: number | null
  resultStatus?: string
  execStatus?: 'SUCCESS' | 'FAILED' | string
  errorCode?: string
  errorMessage?: string
  actualVersion?: string
  createdAt?: string | number
}

export interface TaggerCallbackRecordPageParams {
  taggerCode?: string
  clipNo?: string
  // 前缀匹配
  errorMessage?: string
  pageNum: number
  pageSize: number
}

// FAILED 缺口行：无主或挂终态任务且无在途尝试的滞留行可人工重试/删除
export interface TaggerFailedGapRowVO {
  id: number
  clipNo?: string
  taggerId?: number
  taggerCode?: string
  // 缺口类型（FAILED 域）
  gapType?: string
  targetVersion?: string
  sourceType?: string
  clipCreatedAt?: string | number
  // NULL = 无主；挂终态任务 = 滞留待释放
  taskId?: number | null
  // 执行权释放时保留的原归属追溯
  lastTaskId?: number | null
  createdAt?: string | number
  updatedAt?: string | number
  // 无尝试事实为 null，语义同 0；达上限不再自动重试
  failCount?: number | null
  // DISPATCHED = 在途
  attemptStatus?: string
  attemptErrorCode?: string
  taskStatus?: string
  taskType?: string
}

export interface TaggerFailedGapPageParams {
  taggerCode?: string
  clipNo?: string
  targetVersion?: string
  // 最新尝试状态（如 FAILED / DISPATCHED）
  attemptStatus?: string
  // 最新尝试错误码（如 TIMEOUT）
  errorCode?: string
  pageNum: number
  pageSize: number
}

export interface TaggerGapReconcileReqVO {
  snapshotId?: string
  clipNos: string[]
  cleanupObsolete?: boolean
}

export interface TaggerGapReconcileRespVO {
  snapshotId?: string
  totalCandidates?: number
  insertedNew?: number
  newVersionRow?: number
  alreadyExists?: number
  alreadyAchieved?: number
  notApplicable?: number
  needsReview?: number
  cleaned?: number
  needsReviewClipNos?: string[]
}

// 条件导入时间范围：只接受固定 start/end（'yyyy-MM-dd HH:mm:ss' 或 ISO 8601），不支持相对时间 days
export interface TaggerGapImportTimeRangeVO {
  start?: string
  end?: string
}

// 条件导入筛选：clip 状态服务端固定 STANDARDIZED，不接受传值
export interface TaggerGapImportFilterReqVO {
  // clip 创建时间范围（入库时间 create_time）
  createTime?: TaggerGapImportTimeRangeVO
  // clip 采集时间范围（clip start_time）
  collectTime?: TaggerGapImportTimeRangeVO
  // clip 编码批量过滤（精确 IN，服务端 trim/去空/去重）
  clipNos?: string[]
  // 车辆编码批量过滤（精确 IN，服务端 trim/去空/去重）
  vehicleIds?: string[]
  filterPresent?: boolean
  timeRangeValid?: boolean
}

export interface TaggerGapImportPreviewRespVO {
  // 条件命中的已标准化 clip 数
  matchedClipCount?: number
  // 单次导入 clip 数上限
  maxClips?: number
  // 超限禁止导入，需收窄筛选条件
  exceeded?: boolean
}

// 扇出作业参数：留空取系统默认
export interface TaggerGapImportDispatchParamsVO {
  // 单页发起 clip 数（1~1000）
  batchSize?: number
  // 单作业单调度周期发起页数
  rateLimit?: number
  // 发起后等待回调的超时阈值秒
  dispatchTimeoutSec?: number
}

export interface TaggerGapConditionImportReqVO {
  filter: TaggerGapImportFilterReqVO
  dispatchParams?: TaggerGapImportDispatchParamsVO
}

// 补扫扇出结果项：skipped=true 时不建作业且 taskId 为空
export interface TaggerGapDispatchJobItemVO {
  taggerId?: number
  taggerCode?: string
  taggerName?: string
  targetVersion?: string
  taskId?: number | null
  // 本次新插入缺口数
  newGapCount?: number
  skipped?: boolean
  // VERSION_DRIFT / TAGGER_UNAVAILABLE / CREATE_FAILED
  skipReason?: string
}

export interface TaggerGapConditionImportRespVO {
  // 互斥计数摘要
  summary?: TaggerGapReconcileRespVO
  // true = 分页查询异常提前终止，summary / jobs 仅反映已成功处理部分
  aborted?: boolean
  // QUERY_FAILED
  abortReason?: string
  // 每个有新插入缺口的 (tagger, targetVersion) 一行
  jobs?: TaggerGapDispatchJobItemVO[]
}

export interface ClipTagStatusVO {
  id?: number
  clipNo: string
  taggerId: number
  taggerCode?: string
  taggerName?: string
  sourceType?: string
  targetVersion?: string
  achievedVersion?: string
  achievedAt?: string | number
  coverageState?: string
  attemptVersion?: string
  attemptStatus?: string
  progressState?: string
  attemptErrorCode?: string
  attemptRunId?: string
  failCount?: number
  updatedAt?: string | number
  achievedHistoryId?: number
  attemptHistoryId?: number
}

export interface ClipTagHistoryVO {
  id?: number
  clipNo: string
  taggerId: number
  taggerCode?: string
  taggerName?: string
  taggerVersion?: string
  actualCodeVersion?: string
  pipelineId?: string
  pipelineRunId?: string
  triggerType?: string
  triggerMode?: string
  batchId?: number | string
  sourceTaskId?: number | string
  execStatus?: string
  errorCode?: string
  errorMessage?: string
  dispatchedAt?: string | number
  startedAt?: string | number
  finishedAt?: string | number
  durationMs?: number
  createdAt?: string | number
}

export interface ClipInfoVO {
  clipNo: string
  sourceType?: string
  createTime?: string | number
  statuses: ClipTagStatusVO[]
}

export interface ClipTagDetailVO {
  clip?: ClipInfoVO
  history: ClipTagHistoryVO[]
  historyTotal: number
}

const normalizePage = <T>(data?: PageRows<T>): PageRows<T> => ({
  total: data?.total || 0,
  rows: data?.rows || data?.list || []
})

// 新版接口文档已给出门户网关路径。这里使用绝对地址，避免 axios 的默认
// /admin-api baseURL 与文档路径重复拼接。
const TAGGER_API_PREFIX = joinUrl(import.meta.env.VITE_BASE_URL, '/admin-api/mining/tagger')
const TAGGER_VERSION_API_PREFIX = joinUrl(
  import.meta.env.VITE_BASE_URL,
  '/admin-api/mining/taggerVersion'
)
const TAGGER_SCOPE_API_PREFIX = joinUrl(
  import.meta.env.VITE_BASE_URL,
  '/admin-api/mining/taggerScope'
)
const TAGGER_TAG_API_PREFIX = joinUrl(import.meta.env.VITE_BASE_URL, '/admin-api/mining/taggerTag')
const TAGGER_CLIP_API_PREFIX = joinUrl(
  import.meta.env.VITE_BASE_URL,
  '/admin-api/mining/taggerClip'
)
const TAGGER_BACKFILL_API_PREFIX = joinUrl(
  import.meta.env.VITE_BASE_URL,
  '/admin-api/mining/taggerBackfillTask'
)
const TAGGER_PENDING_EVENT_API_PREFIX = joinUrl(
  import.meta.env.VITE_BASE_URL,
  '/admin-api/mining/taggerPendingEvent'
)
const TAGGER_CALLBACK_RECORD_API_PREFIX = joinUrl(
  import.meta.env.VITE_BASE_URL,
  '/admin-api/mining/taggerCallbackRecord'
)
const TAGGER_FAILED_GAP_API_PREFIX = joinUrl(
  import.meta.env.VITE_BASE_URL,
  '/admin-api/mining/taggerFailedGap'
)
const TAGGER_GAP_RECONCILE_API_PREFIX = joinUrl(
  import.meta.env.VITE_BASE_URL,
  '/admin-api/mining/taggerGapReconcile'
)

export const getTaggerPage = async (params: TaggerPageParams) =>
  normalizePage(await request.get<PageRows<TaggerVO>>({ url: `${TAGGER_API_PREFIX}/page`, params }))

export const getTaggerDetail = (id: number) =>
  request.get<TaggerDetailVO>({ url: `${TAGGER_API_PREFIX}/get/detail`, params: { id } })

export const getTaggerMetadata = () =>
  request.get<TaggerMetadataVO>({ url: `${TAGGER_API_PREFIX}/pipeline/metadata` })

export const createTagger = (data: TaggerCreateReqVO) =>
  request.post<TaggerDetailVO>({ url: `${TAGGER_API_PREFIX}/create/full`, data })

export const updateTagger = (data: Pick<TaggerVO, 'id' | 'taggerName' | 'owner' | 'description'>) =>
  request.post<boolean>({ url: `${TAGGER_API_PREFIX}/update`, data })

export const setTaggerOnline = (id: number, online: boolean) =>
  request.post<boolean>({
    url: `${TAGGER_API_PREFIX}/${online ? 'online' : 'offline'}`,
    params: { id }
  })

export const bindTaggerPipeline = (id: number, pipelineId?: string) =>
  request.post<boolean>({ url: `${TAGGER_API_PREFIX}/bind`, params: { id, pipelineId } })

export const registerTaggerVersion = (data: {
  taggerId: number
  version: string
  releaseNote?: string
}) => request.post<number>({ url: `${TAGGER_VERSION_API_PREFIX}/register`, data })

export const activateTaggerVersion = (id: number) =>
  request.post<boolean>({ url: `${TAGGER_VERSION_API_PREFIX}/activate`, params: { id } })

export const getTaggerVersionList = (taggerId: number) =>
  request.get<TaggerVersionVO[]>({
    url: `${TAGGER_VERSION_API_PREFIX}/list`,
    params: { taggerId }
  })

export const saveTaggerScope = (data: Omit<TaggerScopeVO, 'id'> & { id?: number }) =>
  request.post<number>({ url: `${TAGGER_SCOPE_API_PREFIX}/save`, data })

export const deleteTaggerScope = (id: number) =>
  request.post<boolean>({ url: `${TAGGER_SCOPE_API_PREFIX}/delete`, params: { id } })

export const getTaggerScopeList = (taggerId: number) =>
  request.get<TaggerScopeVO[]>({
    url: `${TAGGER_SCOPE_API_PREFIX}/list`,
    params: { taggerId }
  })

// 标签关联清单：按 taggerCode 查询，不校验 tagger 是否已登记
export const getTaggerTagList = async (taggerCode: string) =>
  (await request.get<TaggerTagVO[]>({
    url: `${TAGGER_TAG_API_PREFIX}/list`,
    params: { taggerCode }
  })) || []

// 批量绑定（幂等：已存在跳过，已删除复活）；tagCode 须存在于当前发布树，ENUM 值须在枚举域内
export const saveTaggerTag = (data: TaggerTagSaveReqVO) =>
  request.post<TaggerTagSaveRespVO>({ url: `${TAGGER_TAG_API_PREFIX}/save`, data })

// 解绑该值：按行主键逻辑删除，可重新绑定恢复
export const deleteTaggerTag = (id: number) =>
  request.post<boolean>({ url: `${TAGGER_TAG_API_PREFIX}/delete`, params: { id } })

// 解绑整标签：删除该 tagger 下此 tagCode 的全部有效行，返回删除行数
export const deleteTaggerTagByTag = (taggerCode: string, tagCode: string) =>
  request.post<number>({
    url: `${TAGGER_TAG_API_PREFIX}/deleteByTag`,
    params: { taggerCode, tagCode }
  })

export const getClipTagStatusPage = async (params: {
  clipNo?: string
  taggerId?: number
  attemptStatus?: string
  pageNum: number
  pageSize: number
}) =>
  normalizePage(
    await request.get<PageRows<ClipTagStatusVO>>({
      url: `${TAGGER_CLIP_API_PREFIX}/status/page`,
      params
    })
  )

export const getClipTagDetail = (clipNo: string, historyLimit = 50) =>
  request.get<ClipTagDetailVO>({
    url: `${TAGGER_CLIP_API_PREFIX}/get/detail`,
    params: { clipNo, historyLimit }
  })

export const replayClipCreated = (clipNo: string) =>
  request.post<boolean>({
    url: `${TAGGER_CLIP_API_PREFIX}/replayClipCreated`,
    params: { clipNo }
  })

// 补扫作业（BACKFILL/RETAG/RETRY 作业行，不含 REALTIME 实例行）
export const getBackfillTaskPage = async (params: TaggerBackfillPageParams) =>
  normalizePage(
    await request.get<PageRows<TaggerBackfillTaskVO>>({
      url: `${TAGGER_BACKFILL_API_PREFIX}/page`,
      params
    })
  )

export const getBackfillTaskDetail = (id: number) =>
  request.get<TaggerBackfillTaskVO>({
    url: `${TAGGER_BACKFILL_API_PREFIX}/detail`,
    params: { id }
  })

export const getBackfillTaskProgress = (id: number) =>
  request.get<TaggerBackfillProgressVO>({
    url: `${TAGGER_BACKFILL_API_PREFIX}/progress`,
    params: { id }
  })

// 创建补扫作业：target_version 由后端取创建时点当前 ACTIVE 并冻结分母
export const createBackfillTask = (data: TaggerBackfillCreateReqVO) =>
  request.post<number>({ url: `${TAGGER_BACKFILL_API_PREFIX}/create`, data })

export const pauseBackfillTask = (id: number) =>
  request.post<boolean>({ url: `${TAGGER_BACKFILL_API_PREFIX}/pause`, params: { id } })

export const resumeBackfillTask = (id: number) =>
  request.post<boolean>({ url: `${TAGGER_BACKFILL_API_PREFIX}/resume`, params: { id } })

// 结束作业（PAUSED → CLOSED，不可逆）；receiveTaskId 可将释放的缺口定向移交
export const closeBackfillTask = (id: number, receiveTaskId?: number) =>
  request.post<boolean>({
    url: `${TAGGER_BACKFILL_API_PREFIX}/close`,
    params: { id, receiveTaskId }
  })

// 待处理事件（隔离与重放）：仅查询 QUARANTINED 事件，研判后授权重放
export const getQuarantinedPendingEvents = (limit = 100) =>
  request.get<TaggerPendingEventVO[]>({
    url: `${TAGGER_PENDING_EVENT_API_PREFIX}/quarantined/list`,
    params: { limit }
  })

export const replayPendingEvent = (id: number) =>
  request.post<boolean>({
    url: `${TAGGER_PENDING_EVENT_API_PREFIX}/replay`,
    params: { id }
  })

// 失败回调记录分页：exec_status='FAILED'，taggerCode / clipNo 等值，errorMessage 前缀过滤，id 倒序
export const getTaggerCallbackRecordPage = async (params: TaggerCallbackRecordPageParams) =>
  normalizePage(
    await request.get<PageRows<TaggerCallbackRecordVO>>({
      url: `${TAGGER_CALLBACK_RECORD_API_PREFIX}/page`,
      params
    })
  )

// Gap 对账导入：候选清单是增量补入指令而非删除指令
export const importGapReconcile = (data: TaggerGapReconcileReqVO) =>
  request.post<TaggerGapReconcileRespVO>({
    url: `${TAGGER_GAP_RECONCILE_API_PREFIX}/import`,
    data
  })

// 条件导入预览计数：无副作用，仅比对命中已标准化 clip 数与单次上限
export const previewGapReconcileByCondition = (data: TaggerGapImportFilterReqVO) =>
  request.post<TaggerGapImportPreviewRespVO>({
    url: `${TAGGER_GAP_RECONCILE_API_PREFIX}/importByCondition/preview`,
    data
  })

// 条件导入：按 dm_clip 条件圈选已标准化 clip 对账补入缺口，并按本次新插入缺口扇出 BACKFILL 作业
// 服务端分页并行处理，耗时随命中量增长，覆盖默认 30s 超时
export const importGapReconcileByCondition = (data: TaggerGapConditionImportReqVO) =>
  request.post<TaggerGapConditionImportRespVO>({
    url: `${TAGGER_GAP_RECONCILE_API_PREFIX}/importByCondition`,
    data,
    timeout: 120_000
  })

// FAILED 缺口分页：id 倒序，附最新尝试态与归属任务态
export const getTaggerFailedGapPage = async (params: TaggerFailedGapPageParams) =>
  normalizePage(
    await request.get<PageRows<TaggerFailedGapRowVO>>({
      url: `${TAGGER_FAILED_GAP_API_PREFIX}/page`,
      params
    })
  )

// 人工重试：清零 fail_count 并并入单个跨 tagger 的 MANUAL RETRY 任务，返回新任务 ID
export const retryTaggerFailedGap = (ids: number[]) =>
  request.post<number>({ url: `${TAGGER_FAILED_GAP_API_PREFIX}/retry`, data: { ids } })

// 删除：仅滞留行（无主或挂终态任务且无在途尝试），返回删除条数
export const deleteTaggerFailedGap = (ids: number[]) =>
  request.post<number>({ url: `${TAGGER_FAILED_GAP_API_PREFIX}/delete`, data: { ids } })
