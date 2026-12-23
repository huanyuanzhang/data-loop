export interface ApiEnvelope<T> {
  success: boolean
  code: string
  message: string
  data: T
  timestamp: string
  requestId: string
}

export interface PageResult<T> {
  records: T[]
  total: number
  totalPages: number
  page: number
  pageSize: number
}

export type EngineType = 'SELECTDB' | 'MILVUS'
export type StorageType = 'BOS' | 'OSS'
export type EmbeddingProviderType = 'QWEN3_VL_HTTP' | 'OPENAI_COMPAT'
export type RerankerProviderType = 'QWEN3_VL_RERANKER' | 'COHERE_COMPAT' | 'CUSTOM_HTTP'
export type RerankerInputMode = 'IMAGE_TEXT' | 'TEXT_ONLY'
export type FusionMethod = 'WEIGHTED_RRF' | 'MINMAX_WEIGHTED'
export type FulltextMatchMode = 'MATCH_ANY' | 'MATCH_ALL' | 'MATCH_PHRASE'
export type SearchChannel = 'IMAGE_VEC' | 'TEXT_VEC' | 'FULLTEXT_BM25'

export interface ConnectionCheckResult {
  ok: boolean
  message: string
  latencyMs: number
  details: string[]
}

export interface ObjectStorageView {
  id: number
  code: string
  name: string
  storageType: StorageType
  endpoint: string
  region: string
  defaultBucket: string
  accessKey: string
  hasSecretKey: boolean
  description: string
  enabled: boolean
  createdAt?: string
  updatedAt?: string
}

export interface VectorDatasourceView {
  id: number
  code: string
  name: string
  engineType: EngineType
  host: string
  port: number
  databaseName: string
  username: string
  hasPassword: boolean
  extraConfigJson: string
  description: string
  enabled: boolean
  lastCheckStatus: string
  lastCheckMessage: string
  lastCheckedAt?: string
  createdAt?: string
  updatedAt?: string
}

export interface EmbeddingModelView {
  id: number
  code: string
  name: string
  providerType: EmbeddingProviderType
  endpointUrl: string
  modelName: string
  hasApiKey: boolean
  modalities: string
  dimension: number
  normalize: boolean
  defaultTextInstruction: string
  defaultImageInstruction: string
  timeoutMs: number
  extraConfigJson: string
  description: string
  enabled: boolean
  createdAt?: string
  updatedAt?: string
}

export interface RerankerModelView {
  id: number
  code: string
  name: string
  providerType: RerankerProviderType
  endpointUrl: string
  modelName: string
  hasApiKey: boolean
  inputMode: RerankerInputMode
  timeoutMs: number
  extraConfigJson: string
  description: string
  enabled: boolean
  createdAt?: string
  updatedAt?: string
}

export interface RetrievalIndexConfig {
  id: number
  code: string
  name: string
  datasourceId: number
  collectionOrTable: string
  embeddingVerFilter: string
  imageEmbeddingModelId: number
  textEmbeddingModelId?: number | null
  storageId?: number | null
  fieldMappingJson: string
  description: string
  enabled: boolean
  createdAt?: string
  updatedAt?: string
}

export interface SearchStrategyConfig {
  id: number
  code: string
  name: string
  enableImageVec: boolean
  enableTextVec: boolean
  enableFulltext: boolean
  fulltextFields: string
  fulltextMatchMode: FulltextMatchMode
  recallTopK: number
  fusionMethod: FusionMethod
  rrfK: number
  weightImageVec: number
  weightTextVec: number
  weightFulltext: number
  rerankEnabled: boolean
  rerankerModelId?: number | null
  rerankTopK: number
  rerankFailOpen: boolean
  isDefault: boolean
  description: string
  createdAt?: string
  updatedAt?: string
}

export interface StrategyOverride {
  enableImageVec?: boolean
  enableTextVec?: boolean
  enableFulltext?: boolean
  fulltextFields?: string
  fulltextMatchMode?: FulltextMatchMode
  recallTopK?: number
  fusionMethod?: FusionMethod
  rrfK?: number
  weightImageVec?: number
  weightTextVec?: number
  weightFulltext?: number
  rerankEnabled?: boolean
  rerankerModelId?: number | null
  rerankTopK?: number
  rerankFailOpen?: boolean
}

export interface ScalarFilter {
  startTime?: string
  endTime?: string
  clipId?: string
  cameraViews?: string[]
  cities?: string[]
  vehicleId?: string
  minSpeed?: number
  maxSpeed?: number
  hasTakeover?: boolean
  labeled?: boolean
  embeddingVer?: string
  tags?: string[]
  weather?: string
  lighting?: string
  roadType?: string
  extraScene?: Record<string, string>
}

export interface FrameDocument {
  docKey: string
  frameTs?: string
  clipId?: string
  cameraView?: string
  frameId?: string
  frameOffsetMs?: number
  storageType?: string
  frameUri?: string
  vehicleId?: string
  city?: string
  clipUri?: string
  egoSpeed?: number
  hasTakeover?: boolean
  labeled?: boolean
  embeddingVer?: string
  tags?: string[]
  captionZh?: string
  scene?: Record<string, unknown>
}

export interface ChannelScoreDetail {
  channel: SearchChannel
  rank: number
  rawScore: number
  normalizedScore: number
  contribution: number
}

export interface FusedResultItem {
  docKey: string
  finalRank: number
  finalScore: number
  fusedScore: number
  rerankScore?: number | null
  rankDelta?: number | null
  document: FrameDocument
  channelScores: Partial<Record<SearchChannel, ChannelScoreDetail>>
}

export interface SearchLatencyBreakdown {
  imageEmbedMs: number
  textEmbedMs: number
  imageVecRecallMs: number
  textVecRecallMs: number
  fulltextRecallMs: number
  fusionMs: number
  rerankMs: number
  totalMs: number
}

export interface SearchResponse {
  indexCode: string
  indexName: string
  engineType: string
  embeddingModelCode: string
  storageCode?: string | null
  appliedStrategy?: SearchStrategyConfig | null
  items: FusedResultItem[]
  channelRecallCounts: Partial<Record<SearchChannel, number>>
  latency: SearchLatencyBreakdown
  warnings: string[]
}

export interface ClipSearchItem {
  docKey: string
  finalRank: number
  finalScore: number
  fusedScore: number
  rerankScore?: number | null
  rankDelta?: number | null
  clip: FrameDocument
  channelScores: Partial<Record<SearchChannel, ChannelScoreDetail>>
  frames: FrameDocument[]
}

export interface ClipSearchResponse {
  indexCode: string
  indexName: string
  engineType: string
  embeddingModelCode: string
  storageCode?: string | null
  appliedStrategy?: SearchStrategyConfig | null
  items: ClipSearchItem[]
  channelRecallCounts: Partial<Record<SearchChannel, number>>
  latency: SearchLatencyBreakdown
  warnings: string[]
}

export interface CompareVariant {
  label: string
  indexCode: string
  strategyCode?: string
  strategyOverride?: StrategyOverride
  instruction?: string
}

export interface CompareResponse {
  mode: string
  variants: Array<{ label: string; response: SearchResponse }>
  overlaps: Array<{
    leftLabel: string
    rightLabel: string
    overlap: {
      leftCount: number
      rightCount: number
      intersectionCount: number
      overlapRatio: number
      jaccard: number
    }
  }>
  totalMs: number
}

export interface SearchHistoryRecord {
  id: number
  searchType: string
  indexCodes: string
  strategyCode: string
  strategySnapshotJson: string
  queryText: string
  queryImageHint: string
  filterJson: string
  resultCount: number
  totalLatencyMs: number
  latencyBreakdownJson: string
  createdAt: string
}
