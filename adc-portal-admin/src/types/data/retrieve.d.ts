export type TagLogic = 'AND' | 'OR'

export type TagValueType = 'STRING' | 'NUMBER' | 'BOOLEAN' | 'ENUM'

export type TagOperator = 'EQ' | 'NE' | 'GT' | 'LT' | 'GTE' | 'LTE' | 'IN' | 'NOT_IN' | 'LIKE' | 'IS_NULL' | 'IS_NOT_NULL'

export interface TagCondition {
  field: string
  operator: TagOperator
  value: string | number | boolean | string[] | null
  valueType: TagValueType
}

export interface TagConditionGroup {
  logic: TagLogic
  conditions: TagCondition[]
  children: TagConditionGroup[]
}

export interface TagFieldOption {
  field: string
  label: string
  valueType: TagValueType
  options?: Array<{ label: string; value: string }>
  unit?: string
}

export interface TagOperatorOption {
  value: TagOperator
  label: string
  symbol: string
  applicableTypes: TagValueType[]
  needsValue: boolean
}

export interface MetadataFilter {
  collectTime?: { start: string; end: string }
  sourceTypes?: string[]
  qualityStatus?: string
  standardizationStatus?: string
  artifactTypes?: string[]
  labelingStatus?: boolean
  datasetStatus?: boolean
}

export interface DataSearchParams {
  metadataFilter?: MetadataFilter
  tagFilter?: TagConditionGroup
  page?: { pageNum: number; pageSize: number }
  bucketSpec?: { tagCategory: string }
}

export interface DataSearchResult {
  clipId: string
  vehicle: string
  timeRange: string
  source: string
  processStatus: string
  quality: string
  tags: string[]
  artifacts: string
}
