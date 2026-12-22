import request from '@/config/axios'
import type { ClipLabelStatusValue } from '@/api/data/slice'

export type DatasetType = 'CLIP' | 'SLICE'
export type DatasetUsageType =
  | 'GENERAL'
  | 'ANNOTATION'
  | 'GT'
  | 'TRAINING'
  | 'EVALUATION'
  | 'SIMULATION'
export type DatasetSourceType = 'MINING' | 'MANUAL' | 'COLLECTION' | 'IMPORT' | 'DERIVED'
export type DatasetVisibility = 'PRIVATE' | 'TENANT' | 'PUBLIC'

export interface DatasetCreateReqVO {
  datasetNo: string
  name: string
  description?: string
  datasetType?: DatasetType
  usageType?: DatasetUsageType
  sourceType: DatasetSourceType
  sourceRefId?: string
  taskType?: string
  visibility?: DatasetVisibility
  tags?: string
  metadata?: string
  clipNoList?: string[]
  /** 创建即发布：MINING 来源为导入完成后自动发布，其他来源创建成功后立即发布 */
  publish?: boolean
  /** 发布使用类型：仅 usageType=SIMULATION 且 publish=true 时必填，其余数据集忽略 */
  publishUseType?: DatasetVersionUseType
}

/** 数据集版本使用类型 */
export type DatasetVersionUseType = 'SIMULATION' | 'REPLAY'

export interface DatasetPageReqVO extends PageParam {
  name?: string
  datasetNo?: string
  /** 关键字：数据集名称 / dataset_no 任一模糊匹配 */
  keyword?: string
  datasetType?: DatasetType | ''
  usageType?: DatasetUsageType | ''
  sourceType?: DatasetSourceType | ''
  status?: string
  /** 创建人（用户 ID，后端精确匹配） */
  creator?: string
  /** 标注项目（projectCode，后端精确匹配，多选） */
  taskTypeList?: string[]
}

export interface DatasetNoPreviewReqVO {
  datasetType: DatasetType
  usageType?: DatasetUsageType
  taskType?: string
}

export interface DatasetSyncReqVO {
  datasetId: number
}

export interface DatasetVersionCreateReqVO {
  datasetId: number
  description?: string
  changeSummary?: string
  metadata?: string
}

export interface DatasetVersionRespVO {
  id: number
  datasetId: number
  versionNo: string
  status: 'BUILDING' | 'RELEASED' | 'DEPRECATED' | string
  /** 仿真数据集版本使用类型，值为 dataset_version_usage_type 字典 key */
  useType?: string
  itemCount?: number
  totalSizeBytes?: number
  manifestUri?: string
  manifestChecksum?: string
  freezeTime?: string
  releaseTime?: string
  description?: string
  changeSummary?: string
  statistics?: string
  pipelineInstanceId?: number
  metadata?: string
  miningRound?: string
  createTime?: string
  updateTime?: string
}

export interface DatasetRespVO {
  id: number
  datasetNo: string
  name: string
  description?: string
  datasetType?: DatasetType
  usageType?: DatasetUsageType
  sourceType?: DatasetSourceType
  sourceRefId?: string
  taskType?: string
  visibility?: DatasetVisibility
  tags?: string
  metadata?: string
  latestVersionId?: number
  latestVersionNo?: string
  latestVersionStatus?: string
  /** 最新版本使用类型，值为 dataset_version_usage_type 字典 key */
  latestVersionUseType?: string
  /** 最新版本预热状态 */
  preheatStatus?: 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'PARTIAL' | 'FAILED' | 'CANCELLED' | string
  latestItemCount?: number
  latestVersionTime?: string
  status?: string
  creator?: string
  creatorName?: string
  createTime?: string | number
  updateTime?: string | number
}

/** 分页查询数据平台数据集 */
export const getDatasetPage = (params: DatasetPageReqVO) =>
  request.post<PageResult<DatasetRespVO[]>>({ url: '/data/dataset/page', data: params })

/** 获取数据平台数据集详情 */
export const getDataset = (id: number) =>
  request.get<DatasetRespVO>({ url: '/data/dataset/get', params: { id } })

/**
 * 数据集详情页 KPI 统计（Clip 数 / 总帧数 / 总时长）
 * 设计：剪贴到「概览」tab 顶部 3 张 KPI 卡使用
 */
export interface DatasetStatisticsRespVO {
  datasetId: number
  latestVersionId: number
  /** Clip 数（仅 type=CLIP 的 item） */
  clipCount: number
  /** 总帧数 */
  frameCount: number
  /** 总时长（秒） */
  durationSec: number
}
export const getDatasetStatistics = (datasetId: number) =>
  request.get<DatasetStatisticsRespVO>({ url: '/data/dataset/detail-statistics', params: { datasetId } })

/** 预览数据集编号 */
export const previewDatasetNo = (params: DatasetNoPreviewReqVO) =>
  request.get<string>({ url: '/data/dataset/no/preview', params })

/** 归档数据平台数据集 */
export const archiveDataset = (id: number) =>
  request.post<boolean>({
    url: '/data/dataset/archive',
    params: { id },
    headersType: 'application/x-www-form-urlencoded'
  })

/** 冻结数据集：ACTIVE → LOCKED（单向，不可回退；id 为数据集 ID，query 参数） */
export const freezeDataset = (id: number) =>
  request.post<boolean>({ url: '/data/dataset/freeze', params: { id } })

/** 删除数据集（逻辑删除）：仅送标（ANNOTATION）数据集支持删除；已发布版本 BOS manifest.json 状态置为 DEPRECATED */
export const deleteDataset = (datasetId: number) =>
  request.delete<boolean>({ url: '/data/dataset/delete', params: { datasetId } })

/** 同步挖掘数据并创建新版本 */
export const syncMiningDataset = (data: DatasetSyncReqVO) =>
  request.post<number>({ url: '/data/dataset/sync', data })

/** 最新挖掘轮次信息（详情页「同步挖掘增量」按钮的增量角标） */
export interface DatasetMiningLatestRoundRespVO {
  taskNo: string
  taskName: string
  taskStatus: string
  totalHitCount: number
  totalRounds: number
  roundNo: number
  roundStatus: string
  roundHitCount: number
  /** 本轮相对上一轮的新增命中数，按钮显示 (+N) 的取值 */
  roundIncrementCount: number
  roundStartTime: string
  roundEndTime: string
}
export const getDatasetMiningLatestRound = (datasetId: number) =>
  request.get<DatasetMiningLatestRoundRespVO | null>({
    url: '/data/dataset/mining-latest-round',
    params: { datasetId }
  })

/** 创建 BUILDING 状态的数据集版本 */
export const createDatasetVersion = (data: DatasetVersionCreateReqVO) =>
  request.post<number>({ url: '/data/dataset/version/create', data })

/** 发布（冻结）版本：BUILDING → RELEASED */
export interface DatasetVersionReleaseReqVO {
  versionId: number
  /** 仿真数据集发布时必传，值为 dataset_version_usage_type 字典 key */
  useType?: string
}
export const releaseDatasetVersion = (data: DatasetVersionReleaseReqVO) =>
  request.post<number>({ url: '/data/dataset/version/release', data })

/** 废弃版本：RELEASED → DEPRECATED（versionId 为 query 参数） */
export const deprecateDatasetVersion = (versionId: number) =>
  request.post<number>({ url: '/data/dataset/version/deprecate', params: { versionId } })

/** 更新版本变更说明（仅更新 description 字段） */
export interface DatasetVersionUpdateDescriptionReqVO {
  versionId: number
  description?: string
}
export const updateDatasetVersionDescription = (data: DatasetVersionUpdateDescriptionReqVO) =>
  request.post<boolean>({ url: '/data/dataset/version/update-description', data })

/** 根据数据集 ID 获取版本列表 */
export const getDatasetVersions = (datasetId: number) =>
  request.get<DatasetVersionRespVO[]>({ url: '/data/dataset/versions', params: { datasetId } })

/** 创建数据平台数据集 */
export const createDataset = (data: DatasetCreateReqVO) =>
  request.post<number>({ url: '/data/dataset/create', data })

/** 新建预览（KPI 概览）：按 sourceType + sourceRefId/clipNoList 返回 total / passCount / failedCount */
export interface DatasetOverviewReqVO {
  sourceType: DatasetSourceType
  sourceRefId?: string
  clipNoList?: string[]
  usageType?: DatasetUsageType
}
export interface DatasetOverviewRespVO {
  sourceType: DatasetSourceType
  total: number
  passCount: number
  failedCount: number
}
export const previewOverview = (data: DatasetOverviewReqVO) =>
  request.post<DatasetOverviewRespVO>({ url: '/data/dataset/create/preview/overview', data })

/** 新建数据集 Step 1 的「选择挖掘任务」下拉：未绑定数据集的可用挖掘任务 */
export interface UnboundMiningTaskVO {
  id: number
  taskNo: string
  taskName: string
  status: string
  creator: string
  totalHitCount: number
  totalRounds?: number
  latestIncrementCount?: number
  createTime: number
}
export const getUnboundMiningTasks = () =>
  request.get<UnboundMiningTaskVO[]>({ url: '/data/dataset/mining-task/unbound' })

/** 批量查询挖掘任务各轮次的入集数据集 */
export interface MiningTaskDatasetRoundVO {
  round: string
  status: string
  versionId: number
  versionNo: string
  endTime: number
}
export interface MiningTaskDatasetVO {
  miningTaskId: number
  datasetId: number
  datasetNo: string
  datasetName: string
  datasetStatus: string
  latestVersionId: number
  latestVersionNo: string
  latestVersionStatus: string
  latestMiningRound: string
  latestVersionTime: number
  rounds: MiningTaskDatasetRoundVO[]
}
/** 入参为挖掘任务 ID 数组；返回按 dataset 维度展开，rounds 内为已入集的轮次 */
export const getDatasetsByMiningTasks = (ids: number[]) =>
  request.post<MiningTaskDatasetVO[]>({ url: '/data/dataset/by-mining-tasks', data: ids })

export interface DatasetRoundSyncReqVO {
  datasetId: number
  roundNo: number
}
/** 挖掘任务轮次同步数据入集 */
export const syncDataset = (data: DatasetRoundSyncReqVO) =>
  request.post<boolean>({ url: '/data/dataset/sync', data })

/** 批量加入 Clip 到数据集（存在 BUILDING 版本则追加，否则自动创建新版本） */
export interface DatasetBatchAddClipsReqVO {
  datasetId: number
  clipNoList: string[]
  /** 加入即发布：true 加入后发布该草稿版本，发布失败不回滚已加入条目 */
  publish?: boolean
  /** 发布使用类型：仅仿真数据集且 publish=true 时必填，其余数据集忽略 */
  publishUseType?: DatasetVersionUseType
}
/** 批量加入 Clip 返回体 */
export interface DatasetBatchAddClipsRespVO {
  versionId: number
  addedCount: number
  skippedExistingCount: number
  failedCount: number
  failedReasons?: Record<string, string>
  /** publish=true 时返回：true 发布成功；false 发布失败（条目已加入，可手动重试发布） */
  published?: boolean
  publishFailedReason?: string
}
export const batchAddClips = (data: DatasetBatchAddClipsReqVO) =>
  request.post<DatasetBatchAddClipsRespVO>({ url: '/data/dataset/items/batch-add-clips', data })

/** 从 BUILDING 状态的数据集版本中批量移出 Clip */
export interface DatasetBatchRemoveClipsReqVO {
  versionId: number
  clipNoList: string[]
}
export const batchRemoveClips = (data: DatasetBatchRemoveClipsReqVO) =>
  request.post<number>({ url: '/data/dataset/items/remove', data })

/** 加入数据集的候选数据集列表（CLIP 类型可加入/自动建版本的数据集） */
export interface DatasetJoinCandidateVO {
  id: number
  datasetNo: string
  name: string
  datasetType: 'CLIP' | 'SLICE_DATA'
  usageType: string
  sourceType?: string
  taskType?: string
  status: 'ACTIVE' | 'LOCKED' | 'ARCHIVED'
  itemCount?: number
  buildingExists?: boolean
  targetVersionNo?: string
}
export const getJoinCandidates = (datasetType: 'CLIP' | 'SLICE_DATA') =>
  request.get<DatasetJoinCandidateVO[]>({
    url: '/data/dataset/join-candidates',
    params: { datasetType }
  })

/** 新建预览（Clip 分页列表）：按 sourceType + sourceRefId/clipNoList + pageNo + pageSize 返回分页后的 clips */
export interface PreviewClipVO {
  clipId: number
  clipNo: string
  lifecycleStatus: string
  qualityStatus: string
  processStatus: string
  valid: boolean
  /** valid=false 时的拒绝原因；hover 展示 */
  remark: string
  /** 标注项目状态：key 为项目名，value 为 { status, gtPath, deliveryDate } */
  labelStatus?: Record<string, ClipLabelStatusValue> | null
}
export interface PreviewPageReqVO {
  sourceType: DatasetSourceType
  sourceRefId?: string
  clipNoList?: string[]
  pageNo: number
  pageSize: number
  usageType?: DatasetUsageType
}
export interface PreviewPageRespVO {
  sourceType: DatasetSourceType
  total: number
  pageNo: number
  pageSize: number
  clips: PreviewClipVO[]
}
export const previewPage = (data: PreviewPageReqVO) =>
  request.post<PreviewPageRespVO>({ url: '/data/dataset/create/preview/page', data })

/** Clip 分页查询（版本 tab 的 Clip 列表） */
export interface ClipPageReqVO extends PageParam {
  /** 版本 ID（数字） */
  versionId: number
  clipNo?: string
  vehicleId?: string
  /** PingCode 编号 */
  pingCode?: string
  sourceType?: string
  processStatus?: string
  qualityStatus?: string
  lifecycleStatus?: string
  /** 采集开始日期（YYYYMMDD，如 20260922） */
  collectDateStart?: string
  /** 采集结束日期（YYYYMMDD，如 20260923） */
  collectDateEnd?: string
  sortField?: string
  sortOrder?: string
}

/** 版本内 clip 详情（与后端 /data/clip/page 返回一致） */
export interface ClipVO {
  id: number
  clipNo: string
  vehicleId: string
  clipPath: string
  /** 业务来源 */
  sourceType: string
  /** 业务来源 ID */
  sourceRefId: string
  /** 数据来源（切分来源类型） */
  cutSourceType: string
  /** 数据来源 ID */
  cutSourceId: string
  /** 时长（秒） */
  durationSec: number
  processStatus: string
  qualityStatus: string
  lifecycleStatus: string
  /** 开始时间（毫秒时间戳） */
  startTime: number
  /** 完成时间（毫秒时间戳） */
  endTime: number
  /** 产物数 */
  artifactCount: number
  createTime: number
}

export const getClipPage = (params: ClipPageReqVO) =>
  request.get<PageResult<ClipVO[]>>({ url: '/data/clip/page', params })

// ─── 标签分布统计（概览 tab）──────────────────────────────────
// 说明：后端透传的标签统计字段均为 snake_case，前端按 snake_case 取值，不依赖 camelCase 转换。

/** 标签总览：统计行（TOTAL 汇总行 / CATEGORY 场景行） */
export interface DatasetTagOverviewRowVO {
  /** 统计层级：TOTAL 汇总 / CATEGORY 场景 */
  stat_level: string
  /** 一级场景编码 / 名称（TOTAL 行为 null） */
  scenario_l1_code: string | null
  scenario_l1: string | null
  /** 二级场景编码 / 名称（TOTAL 行为 null）；scenario_l2_code 即明细接口 l2Code 入参 */
  scenario_l2_code: string | null
  scenario_l2: string | null
  /** 三级场景编码 / 名称（标签无三级时为 null） */
  scenario_l3_code: string | null
  scenario_l3: string | null
  /** 命中次数（一条 Clip 命中多个标签分别计数） */
  occ_cnt: number
  /** 命中 Clip 数（去重） */
  clip_cnt: number
  /** 数据集 Clip 总数 */
  total_clips: number
  /** 命中 Clip 占比（%） */
  clip_pct: number
  /** 已有标签数 */
  tag_cnt: number
  /** 缺失标签数（覆盖缺口） */
  missing_cnt: number
  /** 标签键数 */
  tag_key_cnt: number
}

/** 标签总览响应 data 结构 */
export interface DatasetTagOverviewRespVO {
  totalNum: number
  pageSize: number
  pageNum: number
  rows: DatasetTagOverviewRowVO[]
}

/** 标签 KEY 明细：KEY 下的分布明细行（NUMBER_BUCKET 分桶 / VALUE 枚举值） */
export interface DatasetTagKeyDetailRowVO {
  stat_level: string
  scenario_l1_code: string | null
  scenario_l1: string | null
  scenario_l2_code: string | null
  scenario_l2: string | null
  scenario_l3_code: string | null
  scenario_l3: string | null
  scenario_key_code: string
  scenario_key: string
  /** 分桶/枚举值标签（如 0-30、150+、变道（切入）） */
  scenario_value: string | null
  value_type: 'NUMBER' | 'ENUM'
  scenario_min_value: number | null
  scenario_max_value: number | null
  value_unit: string | null
  occ_cnt: number
  clip_cnt: number
  total_clips: number
  clip_pct: number
}

/** 标签 KEY 明细：单个标签 KEY 及其分布明细 */
export interface DatasetTagKeyVO {
  stat_level: string
  scenario_l1_code: string | null
  scenario_l1: string | null
  scenario_l2_code: string | null
  scenario_l2: string | null
  scenario_l3_code: string | null
  scenario_l3: string | null
  scenario_key_code: string
  scenario_key: string
  /** 值类型：NUMBER（直方图） / ENUM（枚举行） */
  value_type: 'NUMBER' | 'ENUM'
  value_unit: string | null
  scenario_min_value: number | null
  scenario_max_value: number | null
  occ_cnt: number
  clip_cnt: number
  total_clips: number
  clip_pct: number
  /** 缺失标签数（ENUM 卡片「无此标签 M 条」缺口值） */
  missing_cnt: number
  details: DatasetTagKeyDetailRowVO[]
}

/** 标签总览（左侧「目录结构」导航卡）；数据集无版本时 data 为 null */
export const getDatasetTagOverview = (datasetId: number) =>
  request.get<DatasetTagOverviewRespVO | null>({
    url: '/data/dataset/tag-overview',
    params: { datasetId }
  })

/** 标签 KEY 明细（右侧标签键分布卡片）；l2Code 不传默认 ALL；l3Code 选中三级场景时才传，缺省 ALL 查全部三级场景 */
export const getDatasetTagKeyDetails = (datasetId: number, l2Code = 'ALL', l3Code?: string) =>
  request.get<DatasetTagKeyVO[]>({
    url: '/data/dataset/tag-key-details',
    params: { datasetId, l2Code, ...(l3Code ? { l3Code } : {}) }
  })

// ── 数据集条目状态 ────────────────────────────────

/** 修改数据集条目状态：仅 AVAILABLE（可送标）/ UNAVAILABLE（不可送标），按 datasetId + clipId 更新该数据集所有版本 */
export const updateDatasetItemStatus = (data: {
  datasetId: number
  clipId: number
  status: 'AVAILABLE' | 'UNAVAILABLE'
}) => request.post<number>({ url: '/data/dataset/items/update-status', data })
