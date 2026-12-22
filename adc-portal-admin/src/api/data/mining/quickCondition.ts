import request from '@/config/axios'
import { joinUrl } from '@/utils/url'
import type {
  ClipConditionGroup,
  ClipItemStatus,
  ClipMetadataFilter,
  ClipTimeRange
} from '@/api/data/slice'

export type QuickConditionVisibility = 'USER' | 'SHARED'

export interface QuickConditionSnapshot {
  collectTime: ClipTimeRange & { days?: number }
  dataset?: {
    datasetId?: number
    versionId?: number
    onlyVersionIncrement?: boolean
    versionReleaseTime?: string
    /** 条目送标状态（AVAILABLE=可送标，UNAVAILABLE=不可送标） */
    itemStatus?: ClipItemStatus
    clipPreheatStatusList?: string[]
    gtPreheatStatusList?: Array<{ labelType: string; statuses: string[] }>
  }
  metadataFilter?: ClipMetadataFilter
  tagFilter?: ClipConditionGroup[]
  resultSources?: string[]
}

export interface QuickConditionVO {
  id: number
  name: string
  conditionSnapshot: QuickConditionSnapshot
  visibility: QuickConditionVisibility
  userId: number
  updaterUserId?: number
  createTime?: string
  updateTime?: string
}

export interface QuickConditionSaveReqVO {
  name: string
  conditionSnapshot: QuickConditionSnapshot
  visibility: QuickConditionVisibility
}

const PREFIX = joinUrl(import.meta.env.VITE_BASE_URL, '/admin-api/mining/quick/conditions')

const parseSnapshot = (value: unknown): QuickConditionSnapshot => {
  let parsed = value
  // JsonNode 在不同网关版本中可能被序列化为字符串；兼容双重 JSON 编码。
  for (let i = 0; i < 2 && typeof parsed === 'string'; i += 1) {
    try {
      parsed = JSON.parse(parsed)
    } catch {
      return { collectTime: {} }
    }
  }
  return parsed && typeof parsed === 'object'
    ? (parsed as QuickConditionSnapshot)
    : { collectTime: {} }
}

export const getQuickConditionList = async () => {
  const list = await request.get<Array<Omit<QuickConditionVO, 'conditionSnapshot'> & { conditionSnapshot: unknown }>>({
    url: `${PREFIX}/getList`
  })
  return (list || []).map((item) => ({
    ...item,
    conditionSnapshot: parseSnapshot(item.conditionSnapshot)
  }))
}

export const createQuickCondition = (data: QuickConditionSaveReqVO) =>
  request.post<number>({ url: `${PREFIX}/save`, data })

export const deleteQuickCondition = (id: number) =>
  request.delete<boolean>({ url: `${PREFIX}/delete/${id}` })
