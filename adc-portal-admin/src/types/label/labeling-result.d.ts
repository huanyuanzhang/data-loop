export type ValueType = 'ENUM' | 'NUMBER' | 'STRING'
export type EntityType = '场景' | '目标' | '自车'

export interface LabelingResultVO {
  id: number
  entityType: EntityType
  entityId: string
  targetId?: string
  tagName: string
  tagCode: string
  tagValue: string
  valueType: ValueType
  resultSource: string
  source?: string
  sourceId?: string
  confidence: number
  createTime: number
  tagTreeVersion?: string
}

// 游标分页查询入参（/mining/tag-result/page）
export interface LabelingResultPageParams {
  pageSize: number
  /** 游标，第一页不传 */
  cursor?: string
  /** 翻页方向：NEXT 下一页 / PREV 上一页 */
  direction: 'NEXT' | 'PREV'
  categoryCode?: string
  tagCode?: string
  /** 标签值（ENUM 多选时逗号分隔） */
  tagValue?: string
  /** 标签值比较符：eq、gt、lt */
  tagValueOperator?: string
  entityType?: string
  entityId?: string
  source?: string
  /** 创建起始时间，格式 YYYY-MM-DD HH:mm:ss（必填） */
  createTimeStart: string
  /** 创建结束时间，格式 YYYY-MM-DD HH:mm:ss（必填） */
  createTimeEnd: string
}

export interface LabelingResultPageResult {
  records: LabelingResultVO[]
  hasNext: boolean
  nextCursor?: string
  prevCursor?: string
}
