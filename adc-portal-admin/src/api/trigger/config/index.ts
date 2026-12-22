import request from '@/config/axios'

export type JsonObject = Record<string, any>

export interface TriggerDefVO {
  id?: number
  triggerId: string
  name: string
  description?: string
  triggerType?: string
  conditions?: JsonObject
  dataCollection?: JsonObject
  uploadPolicy?: JsonObject
  enabled?: boolean
  currentVersion?: number
  /** 当前最新的生效版本；配置选择规则版本时应以此字段作为默认值 */
  currentActiveVersion?: number
  priority?: string
  ownerTeam?: string
  status?: string
  tenantId?: number
  creator?: string
  createTime?: string
  updater?: string
  updateTime?: string
}

export interface TriggerDefUpdateReqVO {
  description?: string
  enabled?: boolean
}

export interface TriggerDefPageParam extends PageParam {
  triggerId?: string
  name?: string
  triggerType?: string
  status?: string[]
  priority?: string
  enabled?: boolean
  createTimeStart?: string
  createTimeEnd?: string
}

export type TriggerDefVersionStatus = 'draft' | 'effective'

export interface TriggerDefVersionVO {
  id?: number
  triggerId: string
  version?: number
  conditions?: JsonObject
  region?: JsonObject
  schedule?: JsonObject
  dataCollection?: JsonObject
  uploadPolicy?: JsonObject
  logConfig?: JsonObject
  topicGroups?: JsonObject
  wakeUpCdcuRecord?: boolean
  status?: TriggerDefVersionStatus
  comment?: string
  creator?: string
  updater?: string
  createTime?: string
  updateTime?: string
  deleted?: boolean
  tenantId?: number
}

export interface TriggerDefVersionPageParam extends PageParam {
  triggerId?: string
  version?: number
  status?: TriggerDefVersionStatus[]
  creator?: string
  createTimeStart?: string
  createTimeEnd?: string
}

export interface TriggerDefVersionCreateReqVO {
  triggerId: string
  conditions?: JsonObject
  region?: JsonObject
  schedule?: JsonObject
  dataCollection?: JsonObject
  uploadPolicy?: JsonObject
  logConfig?: JsonObject
  topicGroups?: JsonObject
  wakeUpCdcuRecord?: boolean
  comment?: string
}

export interface TriggerDefVersionUpdateReqVO {
  conditions?: JsonObject
  region?: JsonObject
  schedule?: JsonObject
  dataCollection?: JsonObject
  uploadPolicy?: JsonObject
  logConfig?: JsonObject
  topicGroups?: JsonObject
  wakeUpCdcuRecord?: boolean
  status?: TriggerDefVersionStatus
  comment?: string
}

export type TriggerConfigSoftwareVersion = 'RD_STABLE' | 'RD' | 'STABLE'
export type TriggerSoftwareVersionCompareOperator = '>' | '>=' | '=' | '<=' | '<'
export type TriggerConfigStatus = 'active' | 'archived' | 'draft'

export interface TriggerConfigVO {
  id?: number
  configId: string
  configName: string
  vehicleType: string
  softwareVersion?: TriggerConfigSoftwareVersion
  minSoftwareVersion?: string
  softwareVersionCompareOperator?: TriggerSoftwareVersionCompareOperator
  description?: string
  status?: TriggerConfigStatus
  currentVersion?: number
  tenantId?: number
  creator?: string
  createTime?: string
  updater?: string
  updateTime?: string
}

export interface TriggerConfigPageParam extends PageParam {
  configId?: string
  configName?: string
  vehicleType?: string
  creator?: string
  createTimeStart?: string
  createTimeEnd?: string
}

/** 新建配置时配置 ID 由后端生成 */
export interface TriggerConfigCreateReqVO {
  configName: string
  vehicleType: string
  softwareVersion?: TriggerConfigSoftwareVersion
  minSoftwareVersion?: string
  softwareVersionCompareOperator?: TriggerSoftwareVersionCompareOperator
  description?: string
  status?: TriggerConfigStatus
}

export interface TriggerConfigUpdateReqVO {
  configName: string
  vehicleType: string
  softwareVersion?: TriggerConfigSoftwareVersion
  minSoftwareVersion?: string
  softwareVersionCompareOperator?: TriggerSoftwareVersionCompareOperator
  description?: string
  status?: TriggerConfigStatus
}

export interface TriggerConfigVersionTriggerRef {
  triggerId: string
  version: number
}

export interface TriggerConfigVersionTriggerRef {
  triggerId: string
  version: number
}

export interface TriggerConfigVersionVO {
  id?: number
  configId: string
  /** 当前版本关联的 Trigger 规则及其固定版本 */
  triggerRefs?: TriggerConfigVersionTriggerRef[]
  /** 兼容旧响应 */
  triggerIds?: string[]
  vehicleType?: string
  version?: number
  checksum?: string
  configJson?: JsonObject
  /** 是否通过完整配置 JSON 导入生成 */
  jsonImport?: boolean
  /** 全局配置 */
  globalSetting?: JsonObject
  /** 信号源配置 */
  signalSources?: JsonObject
  grayReleaseRules?: JsonObject
  status?: string
  comment?: string
  tenantId?: number
  creator?: string
  createTime?: string
  updater?: string
  updateTime?: string
}

export interface TriggerConfigVersionPageParam extends PageParam {
  configId?: string
  version?: number
  status?: string[]
  creator?: string
  createTimeStart?: string
  createTimeEnd?: string
}

/** 配置版本仅允许由用户将草稿手动调整为生效，其他状态由后端流程维护 */
export type TriggerConfigVersionManualStatus = 'active'

/** 创建配置版本时至少需要关联一条 Trigger 规则 */
export interface TriggerConfigVersionCreateReqVO {
  configId: string
  triggerRefs: TriggerConfigVersionTriggerRef[]
  globalSetting?: JsonObject
  signalSources?: JsonObject
  grayReleaseRules?: JsonObject
  comment?: string
}

/** 草稿版本内容支持按需更新；状态只允许手动调整为生效 */
export interface TriggerConfigVersionUpdateReqVO {
  /** 完整配置 JSON；不传表示不修改，传入后由后端整体替换并同步配置列 */
  configJson?: JsonObject
  status?: TriggerConfigVersionManualStatus
  triggerRefs?: TriggerConfigVersionTriggerRef[]
  globalSetting?: JsonObject
  signalSources?: JsonObject
  grayReleaseRules?: JsonObject
  comment?: string
}

export interface TriggerConfigVersionImportReqVO {
  configId: string
  configJson: JsonObject
  comment?: string
}

export interface TriggerFailurePauseThresholdVO {
  /** 最大失败车辆数，失败车辆数 >= 该值时暂停整个发布 */
  maxFailureCount?: number
  /** 最大失败率百分比，失败率 >= 该值时暂停整个发布 */
  maxFailureRatePercent?: number
  /** 校验类错误次数，错误次数 >= 该值时暂停整个发布 */
  checksumErrorCount?: number
}

export interface TriggerRetryStrategyVO {
  /** 单车最大重试次数，0 表示不重试 */
  maxRetries?: number
  /** 重试间隔秒数，未传时后端默认 30 秒 */
  retryIntervalSeconds?: number
}

export interface TriggerReleaseReqVO {
  configId?: string
  version?: number
  releaseBatch?: string
  vehicleIds: string[]
  grayTag?: string
  effectiveTime?: number
  failurePauseThreshold?: TriggerFailurePauseThresholdVO
  retryStrategy?: TriggerRetryStrategyVO
}

/** 正式发布在灰度成功的同一发布 ID 上继续推进 */
export interface TriggerFormalReleaseReqVO {
  releaseBatch: string
  /** VEHICLE_IDS：指定车辆；VEHICLE_TYPE：配置绑定车型全量 */
  deliveryScope?: 'VEHICLE_IDS' | 'VEHICLE_TYPE'
  /** VEHICLE_IDS 模式必填，VEHICLE_TYPE 模式可省略 */
  vehicleIds?: string[]
  /** 车型全量模式的黑名单车辆 */
  excludedVehicleIds?: string[]
  effectiveTime?: number
  failurePauseThreshold?: TriggerFailurePauseThresholdVO
  retryStrategy?: TriggerRetryStrategyVO
}

export interface TriggerConfigReleaseVO {
  id?: number
  releaseBatch: string
  configId: string
  /** 发布接口直接返回的配置绑定车型，无需按 configId 二次查询配置 */
  vehicleType?: string
  softwareVersion?: TriggerConfigSoftwareVersion
  minSoftwareVersion?: string
  softwareVersionCompareOperator?: TriggerSoftwareVersionCompareOperator
  version: number
  releasePhase?: 'gray' | 'formal' | 'rollback'
  totalVehicles?: number
  successCount?: number
  failureCount?: number
  grayFailurePauseThreshold?: TriggerFailurePauseThresholdVO
  grayRetryStrategy?: TriggerRetryStrategyVO
  grayEffectiveTime?: string
  formalFailurePauseThreshold?: TriggerFailurePauseThresholdVO
  formalRetryStrategy?: TriggerRetryStrategyVO
  formalEffectiveTime?: string
  grayTag?: string
  rollbackVersion?: number
  status?: string
  pausedReason?: string
  tenantId?: number
  creator?: string
  createTime?: string
  updater?: string
  updateTime?: string
}

export interface TriggerConfigReleasePageParam extends PageParam {
  releaseBatch?: string
  configId?: string
  version?: number
  releasePhase?: 'gray' | 'formal' | 'rollback' | ''
  status?: string[]
  createTimeStart?: string
  createTimeEnd?: string
}

/** 发布阶段车辆状态计数，由后端基于完整发布数据汇总 */
export interface TriggerReleaseStageCountsVO {
  total: number
  successCount: number
  failedCount: number
  runningCount: number
  pausedCount: number
}

/** 发布ID的灰度、正式阶段车辆状态汇总 */
export interface TriggerReleaseStageSummaryVO {
  releaseBatch: string
  configId: string
  version: number
  releasePhase?: 'gray' | 'formal' | 'rollback'
  status?: string
  gray: TriggerReleaseStageCountsVO
  formal: TriggerReleaseStageCountsVO
}

export interface TriggerConfigDeliveryVO {
  id?: number
  deliveryId?: string
  releaseBatch?: string
  releasePhase?: 'gray' | 'formal' | 'rollback'
  configId?: string
  version?: number
  vehicleId?: string
  vehicleType?: string
  softwareVersion?: TriggerConfigSoftwareVersion
  minSoftwareVersion?: string
  softwareVersionCompareOperator?: TriggerSoftwareVersionCompareOperator
  messageId?: string
  deliveryStatus?: string
  ackStatus?: string
  /** 当前生效配置 ID */
  activeConfigId?: string
  /** 当前生效配置版本 */
  activeConfigVersion?: number
  activeVersion?: number
  /** 回滚目标配置 ID（发布快照记录的上一已知良好配置） */
  rollbackConfigId?: string
  /** 回滚目标配置版本 */
  rollbackVersion?: number
  engineVersion?: string
  /** 单车当前生效的软件版本 */
  effectiveSoftwareVersion?: Record<string, unknown>
  retryCount?: number
  retryStrategyJson?: JsonObject
  nextRetryAt?: string
  effectiveTime?: string
  errorReason?: string
  sentAt?: string
  ackAt?: string
  tenantId?: number
  createTime?: string
  updateTime?: string
  deleted?: boolean
}

export interface TriggerDeliveryPageParam extends PageParam {
  configId?: string
  version?: number
  vehicleId?: string
  vehicleType?: string
  releasePhase?: 'gray' | 'formal' | 'rollback' | ''
  deliveryStatus?: string[]
  sentAtStart?: string
  sentAtEnd?: string
}

export interface TriggerConfigDeliveryListParam {
  configId?: string
  vehicleId?: string
  deliveryStatus?: string
}

export interface TriggerVehicleVO {
  id?: number
  vehicleId?: string
  vin: string
  vehicleType?: string
  tenantId?: number
  onlineStatus?: string
  /** 最近一次心跳时间，后端当前返回毫秒时间戳，兼容历史日期字符串 */
  lastHeartbeatTime?: number | string
  /** 当前生效配置 ID */
  activeConfigId?: string
  /** 当前生效配置版本 */
  activeConfigVersion?: number
  previousConfigId?: string
  previousConfigVersion?: number
  softwareVersions?: Record<string, unknown>
  lastDeliveryId?: string
  lastReleaseBatch?: string
  lastDeliveryStatus?: string
  lastDeliveryTime?: string
  deliveryTotalCount?: number
  deliverySuccessCount?: number
  deliveryFailedCount?: number
  createTime?: string
  updateTime?: string
}

export interface TriggerVehiclePageParam extends PageParam {
  vin?: string
  vehicleId?: string
  vehicleType?: string
  onlineStatus?: string[]
  activeConfigId?: string
  lastReleaseBatch?: string
  lastDeliveryStatus?: string[]
  lastDeliveryResult?: '' | 'success' | 'failed'
}

export interface TriggerVehicleStatsVO {
  totalCount?: number
  onlineCount?: number
  offlineCount?: number
  abnormalCount?: number
}

export interface TriggerVehicleOnlineSessionVO {
  vin?: string
  vehicleId?: string
  date?: string
  /** 上线时间，毫秒时间戳 */
  onlineTime?: number
  /** 下线时间，毫秒时间戳；仍在线时为空 */
  offlineTime?: number
  /** 在线时长，毫秒；仍在线时为空 */
  onlineDuration?: number
}

export interface TriggerVehicleOnlineDetailVO {
  vin?: string
  vehicleId?: string
  vehicleType?: string
  onlineStatus?: string
  lastHeartbeatTime?: number
  records?: TriggerVehicleOnlineSessionVO[]
}

export interface TriggerVehicleOnlineDetailParam {
  startTime?: string
  endTime?: string
  limit?: number
}

export const getTriggerDefPage = (params: TriggerDefPageParam) =>
  request.get<PageResult<TriggerDefVO[]>>({ url: '/collection/trigger/defs', params })
export const getAllTriggerDefs = async (
  params: Omit<TriggerDefPageParam, 'pageNo' | 'pageSize'> = {}
) => {
  const pageSize = 200
  const firstPage = await getTriggerDefPage({ ...params, pageNo: 1, pageSize })
  const list = [...(firstPage.list || [])]
  const pageCount = Math.ceil((firstPage.total || list.length) / pageSize)
  if (pageCount <= 1) return list
  const remainingPages = await Promise.all(
    Array.from({ length: pageCount - 1 }, (_, index) =>
      getTriggerDefPage({ ...params, pageNo: index + 2, pageSize })
    )
  )
  for (const page of remainingPages) list.push(...(page.list || []))
  return list
}
export const createTriggerDef = (data: TriggerDefVO) =>
  request.post<TriggerDefVO>({ url: '/collection/trigger/defs', data })
export const updateTriggerDef = (id: number, data: TriggerDefUpdateReqVO) =>
  request.put({ url: '/collection/trigger/defs/' + id, data })
export const deleteTriggerDef = (id: number) =>
  request.delete({ url: '/collection/trigger/defs/' + id })

export const getTriggerDefVersionPage = (params: TriggerDefVersionPageParam) =>
  request.get<PageResult<TriggerDefVersionVO[]>>({
    url: '/collection/trigger/defs/versions',
    params
  })

export const createTriggerDefVersion = (data: TriggerDefVersionCreateReqVO) =>
  request.post<TriggerDefVersionVO>({
    url: '/collection/trigger/defs/versions',
    data
  })

export const updateTriggerDefVersion = (id: number, data: TriggerDefVersionUpdateReqVO) =>
  request.put<TriggerDefVersionVO>({
    url: '/collection/trigger/defs/versions/' + id,
    data
  })

export const getTriggerConfigPage = (params: TriggerConfigPageParam) =>
  request.get<PageResult<TriggerConfigVO[]>>({ url: '/collection/trigger/configs', params })
export const createTriggerConfig = (data: TriggerConfigCreateReqVO) =>
  request.post<TriggerConfigVO>({ url: '/collection/trigger/configs', data })
export const updateTriggerConfig = (id: number, data: TriggerConfigUpdateReqVO) =>
  request.put<TriggerConfigVO>({ url: '/collection/trigger/configs/' + id, data })
export const deleteTriggerConfig = (id: number) =>
  request.delete({ url: '/collection/trigger/configs/' + id })
export const getConfigTriggerDefs = (configId: string) =>
  request.get<TriggerDefVO[]>({ url: '/collection/trigger/configs/' + configId + '/trigger-defs' })

export const getConfigVersionPage = (params: TriggerConfigVersionPageParam) =>
  request.get<PageResult<TriggerConfigVersionVO[]>>({
    url: '/collection/trigger/configs/versions',
    params
  })
export const createConfigVersion = (data: TriggerConfigVersionCreateReqVO) =>
  request.post<TriggerConfigVersionVO>({ url: '/collection/trigger/configs/versions', data })
export const importConfigVersion = (data: TriggerConfigVersionImportReqVO) =>
  request.post<TriggerConfigVersionVO>({
    url: '/collection/trigger/configs/versions/import',
    data
  })
export const updateConfigVersion = (id: number, data: TriggerConfigVersionUpdateReqVO) =>
  request.put<TriggerConfigVersionVO>({
    url: `/collection/trigger/configs/versions/${id}`,
    data
  })
export const updateConfigVersionStatus = (id: number, status: TriggerConfigVersionManualStatus) =>
  request.put<TriggerConfigVersionVO>({
    url: `/collection/trigger/configs/versions/${id}`,
    data: { status }
  })
export const grayReleaseConfigVersion = (data: TriggerReleaseReqVO) =>
  request.post<TriggerConfigDeliveryVO[]>({
    url: '/collection/trigger/configs/versions/gray-release',
    data
  })
export const formalReleaseConfigVersion = (data: TriggerFormalReleaseReqVO) =>
  request.post<TriggerConfigDeliveryVO[]>({
    url: '/collection/trigger/configs/versions/formal-release',
    data
  })

export const getConfigReleasePage = (params: TriggerConfigReleasePageParam) =>
  request.get<PageResult<TriggerConfigReleaseVO[]>>({
    url: '/collection/trigger/configs/releases',
    params
  })
export const getReleaseStageSummary = (releaseBatch: string) =>
  request.get<TriggerReleaseStageSummaryVO>({
    url: '/collection/trigger/configs/releases/' + releaseBatch + '/stage-summary'
  })
export const finishConfigRelease = (releaseBatch: string) =>
  request.post<TriggerConfigReleaseVO>({
    url: '/collection/trigger/configs/releases/' + releaseBatch + '/finish',
    data: {}
  })
export const rollbackConfigRelease = (releaseBatch: string, data: { vehicleIds?: string[] }) =>
  request.post<TriggerConfigDeliveryVO[]>({
    url: '/collection/trigger/configs/releases/' + releaseBatch + '/rollback',
    data
  })
export const getRollbackDeliveries = (releaseBatch: string) =>
  request.get<TriggerConfigDeliveryVO[]>({
    url: '/collection/trigger/configs/releases/' + releaseBatch + '/rollback/deliveries'
  })
export const getReleaseDeliveryPage = (releaseBatch: string, params: TriggerDeliveryPageParam) =>
  request.get<PageResult<TriggerConfigDeliveryVO[]>>({
    url: '/collection/trigger/configs/releases/' + releaseBatch + '/deliveries',
    params
  })
export const getConfigDeliveries = (params: TriggerConfigDeliveryListParam) =>
  request.get<TriggerConfigDeliveryVO[]>({
    url: '/collection/trigger/configs/deliveries',
    params
  })
export const getVehiclePage = (params: TriggerVehiclePageParam) =>
  request.get<PageResult<TriggerVehicleVO[]>>({ url: '/collection/trigger/vehicle', params })
export const getVehicleStats = () =>
  request.get<TriggerVehicleStatsVO>({ url: '/collection/trigger/vehicle/stats' })
export const getVehicleOnlineDetail = (vin: string, params?: TriggerVehicleOnlineDetailParam) =>
  request.get<TriggerVehicleOnlineDetailVO>({
    url: `/collection/trigger/vehicle/online-detail/${encodeURIComponent(vin)}`,
    params
  })
export const getVehicleTypes = () =>
  request.get<string[]>({ url: '/collection/trigger/vehicle/vehicle-types' })
export const getVehicleSoftwareVersions = () =>
  request.get<string[]>({ url: '/collection/trigger/vehicles/software-versions' })
