import request from '@/config/axios'
import { joinUrl } from '@/utils/url'
import type {
  ClipConditionGroup,
  ClipLifecycleStatus,
  ClipMetadataFilter,
  ClipQualityStatus,
  ClipProcessStatus,
  ClipSourceType,
  ClipTimeRange
} from '@/api/data/slice'

export interface MiningTaskPageReqVO {
  status?: string
  keyword?: string
  creator?: string
  pageNum: number
  pageSize: number
}

export interface MiningTaskVO {
  id: number
  taskNo?: string
  taskName?: string
  remark?: string
  dailyRerun?: boolean
  status?: string
  creator?: string
  totalHitCount?: number
  totalRounds?: number
  latestIncrementCount?: number
  lastError?: string
  createTime?: string | number
  updateTime?: string | number
  /** 挖掘条件快照（对象或 JSON 字符串） */
  conditionSnapshot?: unknown
  /** 运行轮次列表 */
  rounds?: MiningTaskRoundVO[]
}

export interface MiningTaskCreateReqVO {
  name: string
  remark?: string
  condition: {
    collectTime: ClipTimeRange & { days?: number }
    metadataFilter?: ClipMetadataFilter
    tagFilter?: ClipConditionGroup[]
    /** 标签来源（字典 tag_source_type，多选），与 metadataFilter / tagFilter 同级 */
    resultSources?: string[]
  }
}

export interface MiningTaskRoundVO {
  roundNo?: number
  status?: string
  hitCount?: number
  incrementCount?: number
  pageCount?: number
  incrementPreview?: string[]
  startTime?: string | number
  endTime?: string | number
  errorMsg?: string
}

export interface MiningTaskDetailVO extends MiningTaskVO {}

export type MiningTaskSourceType = ClipSourceType
export type MiningTaskQualityStatus = ClipQualityStatus
export type MiningTaskProcessStatus = ClipProcessStatus
export type MiningTaskLifecycleStatus = ClipLifecycleStatus

export interface MiningTaskPageRespVO {
  list: MiningTaskVO[]
  pageNum: number
  pageSize: number
  total: number
  totalPages: number
}

export interface MiningTaskClipPageReqVO {
  id: number
  roundNo?: number
  pageNum: number
  pageSize: number
}

export interface MiningTaskClipPageRespVO {
  clipNos: string[]
  pageNum: number
  pageSize: number
  total: number
  totalPages: number
}

// 该服务的网关路径已包含 admin-api，不能继续拼接门户默认的 /admin-api。
const MINING_TASK_API_PREFIX = joinUrl(
  import.meta.env.VITE_BASE_URL,
  '/admin-api/mining/miningTask'
)

/** 分页查询挖掘任务 */
export const getMiningTaskPage = (params: MiningTaskPageReqVO) =>
  request.get<MiningTaskPageRespVO>({ url: `${MINING_TASK_API_PREFIX}/page`, params })

/** 创建挖掘任务 */
export const createMiningTask = (data: MiningTaskCreateReqVO) =>
  request.post<MiningTaskDetailVO>({ url: `${MINING_TASK_API_PREFIX}/create`, data })

/** 获取挖掘任务详情 */
export const getMiningTaskDetail = (id: number) =>
  request.get<MiningTaskDetailVO>({ url: `${MINING_TASK_API_PREFIX}/get/detail`, params: { id } })

/** 分页查询任务命中的 clipNo（roundNo 不传查全部轮次） */
export const getMiningTaskClips = (params: MiningTaskClipPageReqVO) =>
  request.get<MiningTaskClipPageRespVO>({ url: `${MINING_TASK_API_PREFIX}/get/clips`, params })

/** 重跑挖掘任务（非执行中状态可调用） */
export const rerunMiningTask = (id: number) =>
  request.post<boolean>({ url: `${MINING_TASK_API_PREFIX}/rerun`, params: { id } })
