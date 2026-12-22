import request from '@/config/axios'
import type {
  LabelingResultVO,
  LabelingResultPageParams,
  LabelingResultPageResult
} from '@/types/label/labeling-result'

/**
 * 根据目录 code 查询该目录下的标签列表（用于打标结果页的标签下拉）
 * POST /mining/tag-tree/tags/page
 */
export async function getTagsByCategoryCode(categoryCode: string): Promise<
  Array<{ tagCode: string; tagName: string; valueType?: string; valueConfig?: string[]; valueUnit?: string }>
> {
  const res = await request.post<{ total: number; list: Array<Record<string, any>> }>({
    url: '/mining/tag-tree/tags/page',
    data: {
      pageNo: 1,
      pageSize: 200,
      scope: 'ACTIVE',
      categoryCode,
      status: 1
    }
  })
  return (res?.list || []).map((item) => ({
    tagCode: item.tagCode,
    tagName: item.tagName,
    valueType: item.valueType,
    valueConfig: item.valueConfig,
    valueUnit: item.valueUnit
  }))
}

/**
 * 游标分页查询打标结果
 * POST /mining/tag-result/page
 * 不传的字段表示不过滤
 */
export async function getLabelingResultPage(
  params: LabelingResultPageParams
): Promise<LabelingResultPageResult> {
  const data: Record<string, any> = {
    pageSize: params.pageSize,
    direction: params.direction,
    createTimeStart: params.createTimeStart,
    createTimeEnd: params.createTimeEnd
  }
  if (params.cursor) data.cursor = params.cursor
  if (params.tagCode) data.tagCode = params.tagCode
  if (params.categoryCode) data.categoryCode = params.categoryCode
  if (params.entityType) data.entityType = params.entityType
  if (params.entityId) data.entityId = params.entityId
  if (params.source) data.resultSource = params.source
  if (params.tagValue) data.tagValue = params.tagValue
  if (params.tagValueOperator) data.tagValueOperator = params.tagValueOperator

  const res = await request.post<{
    list: LabelingResultVO[]
    hasNext: boolean
    nextCursor?: string
    prevCursor?: string
  }>({
    url: '/mining/tag-result/page',
    data
  })
  return {
    records: res?.list || [],
    hasNext: !!res?.hasNext,
    nextCursor: res?.nextCursor,
    prevCursor: res?.prevCursor
  }
}

/**
 * 查询结果来源列表（打标结果页「来源」下拉）
 * GET /mining/tag-result/result-source/list
 */
export async function getResultSourceList(): Promise<Array<{ code: string; name: string }>> {
  return request.get<Array<{ code: string; name: string }>>({
    url: '/mining/tag-result/result-source/list'
  })
}
