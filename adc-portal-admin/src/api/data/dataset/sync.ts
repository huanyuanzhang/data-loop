import request from '@/config/axios'
import { DICT_TYPE, getDictLabel, getStrDictOptions } from '@/utils/dict'
import type { StringDictDataType } from '@/utils/dict'

/** 跨云同步目标区域（取值由字典 dataset_sync_target_region 维护，与后端 DatasetSyncTargetEnum 一致） */
export type DatasetSyncTarget = string

/** 同步目标区域选项（字典 dataset_sync_target_region） */
export const getSyncTargetOptions = (): StringDictDataType[] =>
  getStrDictOptions(DICT_TYPE.DATASET_SYNC_TARGET_REGION)

export const syncTargetLabel = (region?: string | null): string =>
  region ? getDictLabel(DICT_TYPE.DATASET_SYNC_TARGET_REGION, region) || region : '—'

/** 同步任务状态选项（字典 dataset_sync_task_status） */
export const getSyncTaskStatusOptions = (): StringDictDataType[] =>
  getStrDictOptions(DICT_TYPE.DATASET_SYNC_TASK_STATUS)

export const syncTaskStatusLabel = (status?: string | null): string =>
  status ? getDictLabel(DICT_TYPE.DATASET_SYNC_TASK_STATUS, status) || status : '—'

/** Clip 明细状态选项（字典 dataset_sync_clip_status） */
export const getSyncClipStatusOptions = (): StringDictDataType[] =>
  getStrDictOptions(DICT_TYPE.DATASET_SYNC_CLIP_STATUS)

export const syncClipStatusLabel = (status?: string | null): string =>
  status ? getDictLabel(DICT_TYPE.DATASET_SYNC_CLIP_STATUS, status) || status : '—'

/** 版本副本状态文案（字典 dataset_sync_replica_status） */
export const syncReplicaStatusLabel = (status?: string | null): string =>
  status ? getDictLabel(DICT_TYPE.DATASET_SYNC_REPLICA_STATUS, status) || status : '未同步'

/** 活动任务（允许取消，同目标串行） */
export const isSyncTaskActive = (status?: string | null): boolean =>
  status === 'SCANNING' || status === 'COPYING'

export interface DatasetSyncReplicaCellRespVO {
  /** 副本状态：AVAILABLE / NOT_AVAILABLE / null（无副本行=未同步） */
  replicaStatus: string | null
  lastSyncTime: string | null
  lastSuccessTaskId: number | null
  /** 活动任务 id，非空时按钮显示「查看同步」 */
  activeTaskId: number | null
  activeTaskNo: string | null
}

export interface DatasetSyncReplicaVersionRowRespVO {
  versionId: number
  versionNo: string
  /** 版本状态：BUILDING / RELEASED / DEPRECATED */
  versionStatus: string
  itemCount: number | null
  /** key = targetRegion；未同步目标无副本行时 cell 为 null 或 replicaStatus 为空 */
  cells: Record<string, DatasetSyncReplicaCellRespVO | null> | null
}

export interface DatasetSyncReplicaMatrixRespVO {
  versions: DatasetSyncReplicaVersionRowRespVO[]
}

export interface DatasetSyncTaskCreateReqVO {
  versionId: number
  targetRegion: DatasetSyncTarget
}

export interface DatasetSyncTaskCreateRespVO {
  taskId: number
  taskNo: string
  /** true=命中幂等/快速路径返回已有任务；false=本次新建 */
  existed: boolean
}

export interface DatasetSyncTaskRespVO {
  id: number
  taskNo: string
  replicaId: number
  datasetId: number
  versionId: number
  targetRegion: string
  datasetUri: string
  pipelineInstanceCode: string | null
  attempt: number
  status: string
  totalClipCount: number | null
  skippedCount: number
  pendingCount: number
  succeededCount: number
  failedCount: number
  cancelledCount: number
  errorMessage: string | null
  startTime: string | null
  finishTime: string | null
  createTime: string | null
  /** 创建人昵称（后端批量反查填充，可能为空） */
  creatorName: string | null
  /** layout 示例（取首条明细的源/目标地址，进度抽屉折叠块展示） */
  sampleSourceUri: string | null
  sampleTargetUri: string | null
}

export interface DatasetSyncTaskPageReqVO {
  pageNo: number
  pageSize: number
  datasetId?: number
  versionId?: number
  targetRegion?: string
  status?: string
}

export interface DatasetSyncTaskClipRespVO {
  id: number
  clipNo: string
  status: string
  errorMessage: string | null
  totalBytes: number | null
}

export interface DatasetSyncTaskClipPageReqVO {
  status?: string
  pageNo?: number
  pageSize?: number
}

/** 副本矩阵（行=版本，列=同步目标） */
export const getSyncReplicaMatrix = (datasetId: number) =>
  request.get<DatasetSyncReplicaMatrixRespVO>({
    url: `/data/dataset-sync/dataset/${datasetId}/replicas`
  })

/** 创建跨云同步任务（幂等：同版本同目标活动任务直接返回原任务） */
export const createSyncTask = (data: DatasetSyncTaskCreateReqVO) =>
  request.post<DatasetSyncTaskCreateRespVO>({
    url: '/data/dataset-sync/sync/task',
    data
  })

/** 分页获得跨云同步任务列表 */
export const getSyncTaskPage = (params: DatasetSyncTaskPageReqVO) =>
  request.get<PageResult<DatasetSyncTaskRespVO[]>>({
    url: '/data/dataset-sync/sync/task/page',
    params
  })

/** 获得同步任务详情（进度抽屉头部） */
export const getSyncTask = (id: number) =>
  request.get<DatasetSyncTaskRespVO>({
    url: `/data/dataset-sync/sync/task/${id}`
  })

/** 分页获得同步任务 Clip 明细 */
export const getSyncTaskClips = (id: number, params: DatasetSyncTaskClipPageReqVO) =>
  request.get<PageResult<DatasetSyncTaskClipRespVO[]>>({
    url: `/data/dataset-sync/sync/task/${id}/clips`,
    params
  })

/**
 * 重试同步任务
 * force=false：仅 FAILED/PENDING/CANCELLED 行重置后增量重跑（重新提交流水线）
 * force=true：强制重同步，删除目标 _SYNC_SUCCESS 标记 + 全部明细（含已成功）重置 PENDING 整体重跑
 */
export const retrySyncTask = (id: number, force = false) =>
  request.post<boolean>({ url: `/data/dataset-sync/sync/task/${id}/retry`, params: { force } })

/** 取消同步（仅活动任务；明细 PENDING 行置 CANCELLED，成功记录保留） */
export const cancelSyncTask = (id: number) =>
  request.post<boolean>({ url: `/data/dataset-sync/sync/task/${id}/cancel` })
