import request from '@/config/axios'
import { joinUrl } from '@/utils/url'

export interface VizDataItem {
  id: number
  vizNo: string
  type: string
  sourceType: string
  sourceId: string
  vizFormat: string
  vizDataPath: string
  vizDataVersion: string
  fileSize: number
  convertTool: string
  convertConfig: string
  convertStatus: string
  convertStartTime: number
  convertEndTime: number
  pipelineInstanceId: number
  pipelineInstanceCode: string
  pipelineTaskId: number
  createTime: number
  foxgloveUrl: string
}

export interface SliceDataRespVO {
  id: number | undefined
  sliceDataNo: string
  rawDataId: number | undefined
  collectTaskId: number | undefined
  collectRecordId: number | undefined
  fileName: string
  fileType: string
  dataType: string
  size: number | undefined
  filePath: string
  unzipPath: string
  vehicleId: string
  collectDate: string
  moduleName: string
  agentName: string
  startTime: string
  endTime: string
  durationSec: number | undefined
  sliceJobId: string
  sliceTotalTime: string
  unzipSize: number | undefined
  status: string
  statusDict: string
  qcStatus: string
  qcStatusDict: string
  qcReportPath: string
  pingCodeId: string
  pingCodeNo: string
  pingCodeTitle: string
  pingCodeIssueTime: number | undefined
  pingCodeUrl: string
  downloadUrl?: string | string[]
  downloadUrlList?: string | string[]
  errorMessage?: string
  createTime: string
  metadataJson?: unknown
  sliceJobJson?: unknown
  vizDataList?: VizDataItem[]
}

export interface SlicePageParam extends PageParam {
  sliceDataNo?: string
  rawDataId?: number
  fileName?: string
  fileType?: string
  dataType?: string
  vehicleId?: string
  moduleName?: string
  topic?: string
  collectDateStart?: string
  collectDateEnd?: string
  qcStatus?: string
  pingCodeNo?: string
  pingCodeTitle?: string
  sortField?: string
  sortOrder?: 'asc' | 'desc' | ''
}

// 分页查询切片数据
export const getSlicePage = (data: SlicePageParam) => {
  return request.post({ url: '/data/slice/page', data })
}

// 重试切clip结果明细
export interface ClipRetryItem {
  sourceNo: string
  success: boolean
  message: string
}

export interface ClipRetryResult {
  total: number
  successCount: number
  items: ClipRetryItem[]
}

// 人工重试切clip（仅clip_failed状态允许，单次最多100条）
export const retrySliceClip = (data: { sliceDataNos: string[] }) => {
  return request.post<ClipRetryResult>({ url: '/data/slice/retry-clip', data })
}

// 数据检索（Clip QueryEngine）
export type ClipSourceType = 'COLLECTION' | 'TRIGGER' | 'PINGCODE' | 'MANUAL' | 'MINING'
export type ClipQualityStatus = 'PASS' | 'WARNING' | 'FAIL' | 'UNKNOWN'
export type ClipProcessStatus = 'SEGMENTED' | 'STANDARDIZING' | 'STANDARDIZED' | 'FAILED'
export type ClipLifecycleStatus = 'ACTIVE' | 'ARCHIVED' | 'DEPRECATED'
export type ClipOperator =
  | 'EQ'
  | 'IN'
  | 'IN_ALL'
  | 'NOT_IN'
  | 'GT'
  | 'LT'
  | 'GTE'
  | 'LTE'
  | 'LIKE'
  | 'BETWEEN'
  | 'EXISTS'
  | 'CONTAINS'
export type ClipValueType = 'STRING' | 'INT' | 'NUMBER' | 'BOOLEAN' | 'TIMESTAMP'

export interface ClipTimeRange {
  start?: string
  end?: string
}

export interface ClipMetadataFilter {
  /** Clip 编码（单个输入） */
  clipNo?: string
  /** Clip 编码（批量查询，多个编号） */
  clipNos?: string[]
  vehicleIds?: string[]
  sourceTypes?: ClipSourceType[]
  sourceRefIds?: string[]
  /** PingCode 编号（批量查询，多个编号） */
  pingcodes?: string[]
  qualityStatus?: ClipQualityStatus
  standardizationStatus?: ClipProcessStatus
  artifactTypes?: string[]
  cutSourceType?: string
  cutSourceIds?: string[]
  lifecycleStatus?: ClipLifecycleStatus
  labelingStatus?: boolean
  datasetStatus?: boolean
  /** 标注项目编码（多选，与数据集列表 taskTypeList 一致，精确匹配） */
  taskTypeList?: string[]
}

export interface ClipCondition {
  categoryCode?: string
  tagPath?: string
  field?: string
  operator?: ClipOperator
  value?: unknown
  valueType?: ClipValueType
}

export interface ClipConditionGroup {
  logic?: 'AND' | 'OR'
  /** 组间连接关系：第一个组不传，后续组承接原 logic 的值（AND/OR） */
  joiner?: 'AND' | 'OR'
  conditions?: ClipCondition[]
  children?: ClipConditionGroup[]
}

export interface ClipPageRequest {
  pageNum?: number
  pageSize?: number
  startClipId?: string
  endClipId?: string
  direction?: 'NEXT' | 'PREV'
}

export interface ClipSortRequest {
  field?: string
  direction?: 'ASC' | 'DESC'
}

/** 数据集条目送标状态：AVAILABLE=可送标，UNAVAILABLE=不可送标 */
export type ClipItemStatus = 'AVAILABLE' | 'UNAVAILABLE'

export interface ClipDatasetScope {
  datasetId?: number
  versionId?: number
  /** 仅查询本版新增 Clip（true 时按 versionReleaseTime 过滤增量） */
  onlyVersionIncrement?: boolean
  /** 版本发布时间（onlyVersionIncrement 为 true 时作为增量基准时间），格式 yyyy-MM-dd HH:mm:ss */
  versionReleaseTime?: string
  /** 条目送标状态（AVAILABLE=可送标，UNAVAILABLE=不可送标），仅送标数据集使用 */
  itemStatus?: ClipItemStatus
  /** Clip 预热状态（多选） */
  clipPreheatStatusList?: string[]
  /** GT 预热状态（按标注项目筛选） */
  gtPreheatStatusList?: ClipGtPreheatFilter[]
}

export interface ClipGtPreheatFilter {
  /** 标注项目编码 */
  labelType: string
  /** 该项目下的预热状态（多选） */
  statuses: string[]
}

/** 查询来源标识：DATASET = 数据集详情版本 tab，EXPORT = 挖掘搜索页导出，MINING_SEARCH = 正常检索（一般可不传） */
export type ClipQuerySource = 'DATASET' | 'EXPORT' | 'MINING_SEARCH'

export interface ClipQueryRequest {
  collectTime: ClipTimeRange
  dataset?: ClipDatasetScope
  metadataFilter?: ClipMetadataFilter
  tagFilter?: ClipConditionGroup[]
  /** 标签来源（字典 tag_source_type，多选），与 metadataFilter / tagFilter 同级 */
  resultSources?: string[]
  page: ClipPageRequest
  sort?: ClipSortRequest[]
  /** 查询来源（DATASET = 数据集详情版本 tab，EXPORT = 挖掘搜索页导出，MINING_SEARCH = 正常检索，一般可不传） */
  querySource?: ClipQuerySource
}

export interface ClipTagDetail {
  categoryNamePath?: string
  tagCode?: string
  tagName?: string
  tagValue?: string
}

export interface ClipVO {
  clipId?: string
  clipNo?: string
  clipPath?: string
  createTime?: number
  sourceRefId?: string
  /** PingCode 详情页地址（sourceType 为 PINGCODE 时可点击跳转） */
  pingCodeUrl?: string
  cutSourceType?: string
  cutSourceId?: string
  runId?: number
  vehicleId?: string
  startTime?: number
  endTime?: number
  durationSec?: number
  sourceType?: ClipSourceType
  tags?: string[]
  tagDetails?: ClipTagDetail[]
  artifacts?: string[]
  artifactCount?: number
  qualityStatus?: ClipQualityStatus
  processStatus?: ClipProcessStatus
  labelingStatus?: boolean
  /** 是否存在 GT 标注（由数据集建模层推算的快捷位） */
  hasGT?: boolean
  /** GT 标注所属项目名列表（用于"标注项目"列） */
  gtProjectNames?: string[]
  /** 标注项目状态：key 为标注项目名，value 为该 Clip 在该项目的标注状态 */
  labelStatus?: Record<string, ClipLabelStatusValue> | null
  datasetStatus?: boolean
  playbackUrl?: string
  lifecycleStatus?: ClipLifecycleStatus
  /** Clip 预热状态 */
  preheatStatus?: string
  /** GT 预热状态：key 为标注项目，value 为该项目的预热状态 */
  gtPreheatStatus?: Record<string, { status?: string; error?: string }> | null
  /** 数据集条目状态（AVAILABLE 可送标 | UNAVAILABLE 不可送标 | EXPIRED 已过期），dataset 查询时返回 */
  itemStatus?: ClipItemStatus
}

export interface ClipLabelStatusValue {
  /** 标注状态：1=标注中，其余视为非标注中/未经标注 */
  status?: number
  /** 标注产物 GT 路径，有值时表示已产出 GT */
  gtPath?: string
  /** 交付日期（如 2026-09-18） */
  deliveryDate?: string
}

export interface ClipPageInfo {
  pageNum?: number
  pageSize?: number
  total?: number
  totalPages?: number
  hasMore?: boolean
  firstClipId?: string
  lastClipId?: string
  hasPrev?: boolean
}

export interface ClipSourceExecution {
  sourceName?: string
  hitCount?: number
  costMs?: number
  isTimeout?: boolean
  errorMsg?: string
}

export interface ClipQueryMessage {
  errorCode?: string
  businessCode?: string
  warningCode?: string
  message?: string
  items?: string[]
}

export interface ClipQueryResponse {
  queryId?: string
  clips?: ClipVO[]
  total?: number
  pageInfo?: ClipPageInfo
  sourceExecutions?: ClipSourceExecution[]
  errors?: ClipQueryMessage[]
  warnings?: ClipQueryMessage[]
  /** 标签检索生成的 SQL，未触发标签检索时为空 */
  tagQuerySql?: string
  /** 是否可查询条件命中首尾帧（COMBINE 表模式且请求含可计算标签条件时为 true） */
  tagFrameRangeAvailable?: boolean
}

export interface ClipBucketSpec {
  maxBuckets?: number
  tagCategory?: string
  interval?: string
  startTime?: string
  endTime?: string
}

export interface ClipDistributionRequest {
  collectTime: ClipTimeRange
  metadataFilter?: ClipMetadataFilter
  tagFilter?: ClipConditionGroup[]
  /** 标签来源（字典 tag_source_type，多选），与 metadataFilter / tagFilter 同级 */
  resultSources?: string[]
  distributionType?: 'TAG' | 'TIME' | 'QUALITY'
  bucketSpec?: ClipBucketSpec
}

export interface ClipQualityDistributionResponse {
  passCount?: number
  warningCount?: number
  failCount?: number
  unknownCount?: number
  total?: number
  passPercentage?: string
  warningPercentage?: string
  unknownPercentage?: string
  failPercentage?: string
}

// 该服务的网关前缀已包含 admin-api，不能继续拼接门户默认的 /admin-api。
const CLIP_API_PREFIX = joinUrl(import.meta.env.VITE_BASE_URL, '/admin-api/mining/clips')

export const queryClips = (data: ClipQueryRequest) =>
  request.post<ClipQueryResponse>({ url: `${CLIP_API_PREFIX}/query`, data })

/** Clip 编号全量查询请求（不分页，复用检索条件；命中数达上限时仅返回前 N 条） */
export interface ClipNoListRequest {
  collectTime: ClipTimeRange
  dataset?: ClipDatasetScope
  metadataFilter?: ClipMetadataFilter
  tagFilter?: ClipConditionGroup[]
  /** 标签来源（字典 tag_source_type，多选），与 metadataFilter / tagFilter 同级 */
  resultSources?: string[]
}

export interface ClipNoListResponse {
  clipNoList?: string[]
}

/** 根据检索条件全量获取 clipNo（不分页），用于「全选」后加入/新建数据集 */
export const getClipNoList = (data: ClipNoListRequest) =>
  request.post<ClipNoListResponse>({ url: `${CLIP_API_PREFIX}/clipNoList`, data })

export const getClipDetail = (clipNo: string) =>
  request.get<ClipVO>({ url: `${CLIP_API_PREFIX}/getOne/byNo`, params: { clipNo } })

export const getClipQualityDistribution = (data: ClipDistributionRequest) =>
  request.post<ClipQualityDistributionResponse>({
    url: `${CLIP_API_PREFIX}/distribution/quality`,
    data
  })

// ---- /statistics 检索结果总数接口 ----
export interface ClipStatisticsResponse {
  total?: number
}

/** 按检索条件统计 Clip 总量（body 复用 clipNoList 的检索条件，不含分页） */
export const getClipStatistics = (data: ClipNoListRequest) =>
  request.post<ClipStatisticsResponse>({ url: `${CLIP_API_PREFIX}/statistics`, data })

// ---- /distribution/all 全量分布接口 ----
export interface TagBucket {
  categoryCode?: string
  tagCode?: string
  tagName?: string
  tagValue?: string
  count?: number
  percentage?: string
}
export interface TagDistributionResponse {
  buckets?: TagBucket[]
}
export interface TimeBucket {
  timeLabel?: string
  start?: string
  end?: string
  count?: number
  percentage?: string
}
export interface TimeDistributionResponse {
  buckets?: TimeBucket[]
}
export interface DistributionError {
  type?: string
  kind?: string
  error?: string
}
export interface AllDistributionResponse {
  total?: number
  tagDistribution?: TagDistributionResponse
  timeDistribution?: TimeDistributionResponse
  qualityDistribution?: ClipQualityDistributionResponse
  errors?: DistributionError[]
}

export const getAllDistributions = (data: ClipDistributionRequest) =>
  request.post<AllDistributionResponse>({
    url: `${CLIP_API_PREFIX}/distribution/all`,
    data
  })

// ---- /tagSummary Clip 标签汇总 ----
export interface ClipTagSummarySegment {
  /** 该区间覆盖的打标级别，如 ['CLIP'] 或 ['FRAME'] */
  levels?: string[]
  firstFrameTs?: string
  lastFrameTs?: string
  firstFrameNo?: number
  lastFrameNo?: number
}

export interface ClipTagSummaryGroup {
  tagCode?: string
  tagName?: string
  tagPath?: string
  categoryNamePath?: string
  valueType?: string
  tagValue?: string
  resultSource?: string
  /** 打标级别：CLIP / FRAME */
  level?: string
  segments?: ClipTagSummarySegment[]
}

export interface ClipTagSummaryResponse {
  clipNo?: string
  frameCount?: number
  truncated?: boolean
  groups?: ClipTagSummaryGroup[]
}

export interface ClipTagFrameDetailParam {
  clipNo: string
  tagCode: string
  tagValue: string
  resultSource: string
  level: string
  firstFrameNo: number
  lastFrameNo: number
}

export interface ClipTagFrameDetailFrame {
  frameTs?: string
  frameNo?: number
  frameSid?: string
}

export interface ClipTagFrameDetailResponse {
  clipNo?: string
  level?: string
  tagCode?: string
  tagValue?: string
  resultSource?: string
  firstFrameNo?: number
  lastFrameNo?: number
  frameCount?: number
  frames?: ClipTagFrameDetailFrame[]
}

export const getClipTagSummary = (clipNo: string) =>
  request.get<ClipTagSummaryResponse>({
    url: `${CLIP_API_PREFIX}/tagSummary/byNo`,
    params: { clipNo }
  })

/** 根据 clipNo 列表批量获取标签汇总；逗号分隔去重后最多 50 个，不存在的编号跳过 */
export const getClipTagSummaryBatch = (clipNos: string[]) =>
  request.get<ClipTagSummaryResponse[]>({
    url: `${CLIP_API_PREFIX}/tagSummary/batchByNo`,
    params: { clipNos: clipNos.join(',') }
  })

export const getClipTagFrameDetail = (params: ClipTagFrameDetailParam) =>
  request.get<ClipTagFrameDetailResponse>({
    url: `${CLIP_API_PREFIX}/tagSummary/frames`,
    params
  })

// ---- /tagSummary/quality 质量标签汇总（cate_clip_metric 目录下标签 × 首尾帧），出入参与标签汇总一致 ----
export const getClipQualityTagSummary = (clipNo: string) =>
  request.get<ClipTagSummaryResponse>({
    url: `${CLIP_API_PREFIX}/tagSummary/quality/byNo`,
    params: { clipNo }
  })

// ---- /tagSummary/targets Clip 目标物列表 ----
export interface ClipTargetTag {
  tagCode?: string
  tagName?: string
  tagPath?: string
  categoryNamePath?: string
  /** NUMBER / BOOL / JSON 时不展示值（tagValue 为 null） */
  valueType?: string
  tagValue?: string
  resultSource?: string
  /** 层级：CLIP / FRAME */
  level?: string
}

export interface ClipTarget {
  targetId?: string
  /** 打标来源，与 targetId 同级 */
  resultSource?: string
  /** 目标物名称，后端可能不返回或返回空 */
  targetName?: string
  /** 首帧 frame_ts（纳秒字符串，避免前端 JS 精度丢失） */
  firstFrameTs?: string
  lastFrameTs?: string
  firstFrameNo?: number
  lastFrameNo?: number
  tags?: ClipTargetTag[]
}

export interface ClipTargetListResponse {
  clipNo?: string
  targets?: ClipTarget[]
}

export const getClipTargetList = (clipNo: string) =>
  request.get<ClipTargetListResponse>({
    url: `${CLIP_API_PREFIX}/tagSummary/targets`,
    params: { clipNo }
  })

// ---- /tagHitFrameRange 标签条件命中首尾帧 ----
export interface ClipTagHitFrameRangeTag {
  tagCode?: string
  tagName?: string
  /** 请求条件值回显（区间为边界对象，多值为数组） */
  value?: unknown
}

export interface ClipTagHitFrameRangeItem {
  /** 条件单元序号（按请求条件顺序编号，一次响应内稳定） */
  unitNo?: number
  /** 范围：EGO=自车条件 / TARGET=目标物条件组 */
  scope?: 'EGO' | 'TARGET' | string
  /** 目标物 ID（EGO 与无 target_id 的兜底条目为 null） */
  targetId?: string | null
  /** 打标来源，与 targetId 同级 */
  resultSource?: string
  tags?: ClipTagHitFrameRangeTag[]
  /** 首帧 frame_ts（纳秒字符串，避免前端 JS 精度丢失） */
  firstFrameTs?: string
  /** 尾帧 frame_ts（纳秒字符串） */
  lastFrameTs?: string
}

export interface ClipTagHitFrameRangeRequest {
  clipNo: string
  /** 采集时间范围（必填，与搜索接口一致） */
  collectTime: ClipTimeRange
  /** 标签条件分组，与搜索接口一致；为空时返回空列表 */
  tagFilter?: ClipConditionGroup[]
}

export const getClipTagHitFrameRange = (data: ClipTagHitFrameRangeRequest) =>
  request.post<ClipTagHitFrameRangeItem[]>({
    url: `${CLIP_API_PREFIX}/tagHitFrameRange`,
    data
  })
