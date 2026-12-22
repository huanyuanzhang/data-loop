import request from '@/config/axios'

// Clip 列表项
export interface ClipRespVO {
  id: number | undefined
  clipNo: string
  vehicleId: string
  sourceType: string
  sourceRefId: string
  /** PingCode 详情页地址（sourceType 为 PINGCODE 时可点击跳转） */
  pingCodeUrl?: string
  cutSourceType: string
  cutSourceId: string
  durationSec: number | undefined
  processStatus: string
  qualityStatus: string
  lifecycleStatus: string
  startTime: string
  endTime: string
  artifactCount: number | undefined
  clipPath: string
  /** 标注项目状态：key 为标注项目名，value 为该 Clip 在该项目的标注状态 */
  labelStatus?: Record<string, { status?: number; gtPath?: string; deliveryDate?: string }> | null
  createTime: string
}

// Clip 分页查询参数
export interface ClipPageParam extends PageParam {
  clipNo?: string
  vehicleId?: string
  sourceType?: string
  sourceRefIds?: string[]
  cutSourceType?: string
  cutSourceIds?: string[]
  processStatus?: string
  qualityStatus?: string
  lifecycleStatus?: string
  /** 标注项目编码（多选，与数据搜索 metadataFilter.taskTypeList 一致） */
  taskTypeList?: string[]
  startTimeBegin?: string
  startTimeEnd?: string
  durationSec?: number
  sortField?: string
  sortOrder?: 'asc' | 'desc' | ''
}

// Clip 统计
export interface ClipStatisticsRespVO {
  totalCount: number
  todayNewCount: number
  standardizedCount: number
  standardizedRate: number
  qualityStatusCountMap: Record<string, number>
  qualityPassRate: number
  lifecycleStatusCountMap: Record<string, number>
}

// 产物清单项
export interface ClipArtifactItemRespVO {
  id: number
  type: string
  name: string
  format: string
  size: number
  status: string
  storageUri: string
  /** 帧数（仅 parsed.* 类产物返回） */
  frameCount?: number
  /** 帧率 Hz，字符串透传避免精度丢失（仅 parsed.* 类产物返回） */
  frequencyHz?: string
  /** topic 名称（仅 parsed.* 类产物返回） */
  topic?: string
}

// 产物清单分组
export interface ClipArtifactGroupRespVO {
  groupKey: string
  groupName: string
  items: ClipArtifactItemRespVO[]
}

// Clip 关联 BagFile
export interface ClipBagFileRefRespVO {
  id: number
  bagFileId: number
  seqIndex: number
  fileUri: string
  startNs: number
  endNs: number
}

// 分页查询 Clip 列表
export const getClipPage = (data: ClipPageParam) => {
  return request.post({ url: '/data/clip/page', data })
}

// 查询 Clip 统计
export const getClipStatistics = () => {
  return request.get({ url: '/data/clip/statistics' })
}

// 数据挖掘页面查询条件导出交付路径清单（clip_no / ebag_bos_path / gt_bos_path / gt_task_type）
export interface ClipSearchExportRespVO {
  clipNo: string
  pingcode: string
  ebagBosPath: string
  gtBosPath: string
  gtTaskType: string[]
}

// 游标分批导出响应：clips 为本批行，lastClipId 透传给下一批 cursor.lastClipId，hasMore=false 结束
export interface ClipSearchExportPageRespVO {
  clips: ClipSearchExportRespVO[]
  lastClipId: number
  hasMore: boolean
  /** 仅首批返回（含会被剔除的 db3 Clip，仅供进度参考） */
  total?: number
}

// 按数据挖掘查询条件（非标签部分生效）游标分批导出交付路径清单
export const exportSearchClips = (data: unknown) => {
  return request.post<ClipSearchExportPageRespVO>({ url: '/data/clip/export-search', data })
}

// 查询 Clip 产物清单（按类型分组）
export const getClipArtifacts = (clipId: number | string) => {
  return request.get<ClipArtifactGroupRespVO[]>({ url: '/data/clip/artifacts?clipId=' + clipId })
}

// 查询 Clip 关联 BagFile 列表
export const getClipBagFileRefs = (clipId: number | string) => {
  return request.get<ClipBagFileRefRespVO[]>({ url: '/data/clip/bag-file-refs?clipId=' + clipId })
}