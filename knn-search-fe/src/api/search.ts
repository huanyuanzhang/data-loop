import { resolveApiBase } from '../runtime'
import { http } from './http'
import type {
  ClipSearchResponse,
  CompareResponse,
  CompareVariant,
  PageResult,
  ScalarFilter,
  SearchHistoryRecord,
  SearchResponse,
  StrategyOverride,
} from '../types'

export interface TextSearchPayload {
  indexCode: string
  strategyCode?: string
  strategyOverride?: StrategyOverride
  queryText: string
  instruction?: string
  filter?: ScalarFilter
  topK?: number
}

export interface ClipSearchPayload {
  indexCode: string
  frameIndexCode?: string
  strategyCode?: string
  strategyOverride?: StrategyOverride
  queryText: string
  instruction?: string
  filter?: ScalarFilter
  topK?: number
}

export interface ImageSearchPayload {
  indexCode: string
  imageBase64?: string
  imageUrl?: string
  frameUri?: string
  queryText?: string
  instruction?: string
  filter?: ScalarFilter
  topK?: number
}

export interface ComparePayload {
  mode: 'TEXT_TO_IMAGE' | 'IMAGE_TO_IMAGE'
  queryText?: string
  imageBase64?: string
  imageUrl?: string
  frameUri?: string
  filter?: ScalarFilter
  topK?: number
  variants: CompareVariant[]
}

export function buildFrameMediaUrl(params: {
  uri?: string
  storageCode?: string | null
  indexCode?: string
  width?: number
}): string {
  if (!params.uri) return ''
  const q = new URLSearchParams()
  q.set('uri', params.uri)
  if (params.storageCode) q.set('storageCode', params.storageCode)
  else if (params.indexCode) q.set('indexCode', params.indexCode)
  if (params.width) q.set('width', String(params.width))
  return `${resolveApiBase()}/media/frame?${q.toString()}`
}

export const searchApi = {
  searchByText: (payload: TextSearchPayload): Promise<SearchResponse> =>
    http.post<SearchResponse>('/search/text', payload).then((r) => r.data),

  searchClips: (payload: ClipSearchPayload): Promise<ClipSearchResponse> =>
    http.post<ClipSearchResponse>('/search/clip', payload).then((r) => r.data),

  searchByImage: (payload: ImageSearchPayload): Promise<SearchResponse> =>
    http.post<SearchResponse>('/search/image', payload).then((r) => r.data),

  compare: (payload: ComparePayload): Promise<CompareResponse> =>
    http.post<CompareResponse>('/search/compare', payload).then((r) => r.data),

  listHistory: (page = 1, pageSize = 20): Promise<PageResult<SearchHistoryRecord>> =>
    http
      .get<PageResult<SearchHistoryRecord>>('/search/history', { params: { page, pageSize } })
      .then((r) => r.data),
}
