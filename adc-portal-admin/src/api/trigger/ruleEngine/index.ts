import request from '@/config/axios'

export type RuleEngineMode = 'global' | 'custom'
export type RuleEnginePeriod = 'day' | 'week' | 'month'
export type RuleEngineExceedAction = 'reject' | 'degrade'
export type SoftwareVersionType = 'RD_STABLE' | 'RD' | 'STABLE'
export type SoftwareVersionOperator = '>' | '>=' | '<' | '<=' | '='

export interface UploadRuleConditionVO {
  type: 'count' | 'size'
  value: number
  unit?: string
}

export interface UploadRuleLimitVO {
  id?: string
  logic: 'and' | 'or'
  conditions: UploadRuleConditionVO[]
  period: RuleEnginePeriod
  onExceed: RuleEngineExceedAction
}

export interface UploadRuleScheduleVO {
  start?: string
  end?: string
}

export interface UploadRuleSoftwareVersionVO {
  operator: SoftwareVersionOperator
  version?: string
  maxVersion?: string
  softwareVersionType: SoftwareVersionType
}

export interface UploadRuleDefaultsVO {
  sensors: string[]
  limits: UploadRuleLimitVO[]
  schedule: UploadRuleScheduleVO
  topicBlacklist?: string
  uploadFile: boolean
  recordEvent: boolean
  createPingcode: boolean
}

export interface UploadRuleOverrideVO {
  sen?: { mode: RuleEngineMode; sensors?: string[] }
  lim?: { mode: RuleEngineMode; limits?: UploadRuleLimitVO[] }
  sch?: { mode: RuleEngineMode; schedule?: UploadRuleScheduleVO }
  ext?: {
    mode: RuleEngineMode
    topicBlacklist?: string
    uploadFile?: boolean
    recordEvent?: boolean
    createPingcode?: boolean
  }
}

export interface UploadRuleItemVO {
  triggerId: string
  ovr?: UploadRuleOverrideVO
}

export interface UploadRuleEngineSaveReqVO {
  name?: string
  enabled?: boolean
  vehicleTypes?: string[]
  softwareVersion?: UploadRuleSoftwareVersionVO
  defaults?: UploadRuleDefaultsVO
  rules?: UploadRuleItemVO[]
}

export interface UploadRuleEngineVO extends UploadRuleEngineSaveReqVO {
  id: number
  name: string
  enabled: boolean
  vehicleTypes: string[]
  softwareVersion: UploadRuleSoftwareVersionVO
  defaults: UploadRuleDefaultsVO
  rules: UploadRuleItemVO[]
  ruleCount?: number
  creator?: string
  updater?: string
  createTime?: string
  updateTime?: string
}

export interface UploadRuleEngineConflictVO {
  engineIds: number[]
  names: string[]
  vehicleTypeOverlap: string[]
  ruleOverlap: string[]
  softwareVersionOverlap: boolean
}

export const getUploadRuleEnginePage = (params: {
  name?: string
  vehicleType?: string
  pageNo: number
  pageSize: number
}) =>
  request.get<PageResult<UploadRuleEngineVO[]>>({
    url: '/collection/upload-rule-engine/page',
    params
  })

export const getUploadRuleEngine = (id: number) =>
  request.get<UploadRuleEngineVO>({
    url: '/collection/upload-rule-engine/get',
    params: { id }
  })

export const createUploadRuleEngine = (data: UploadRuleEngineSaveReqVO) =>
  request.post<UploadRuleEngineVO>({
    url: '/collection/upload-rule-engine/create',
    data
  })

export const updateUploadRuleEngine = (id: number, data: UploadRuleEngineSaveReqVO) =>
  request.put<UploadRuleEngineVO>({
    url: `/collection/upload-rule-engine/${id}`,
    data
  })

export const deleteUploadRuleEngine = (id: number) =>
  request.delete<void>({ url: `/collection/upload-rule-engine/${id}` })

export const getUploadRuleEngineConflicts = () =>
  request.get<UploadRuleEngineConflictVO[]>({
    url: '/collection/upload-rule-engine/conflicts'
  })
