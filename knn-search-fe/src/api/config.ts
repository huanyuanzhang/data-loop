import { http } from './http'
import type {
  ConnectionCheckResult,
  EmbeddingModelView,
  ObjectStorageView,
  RerankerModelView,
  RetrievalIndexConfig,
  SearchStrategyConfig,
  VectorDatasourceView,
} from '../types'

export const configApi = {
  // Storages
  listStorages: (): Promise<ObjectStorageView[]> =>
    http.get<ObjectStorageView[]>('/config/storages').then((r) => r.data),
  createStorage: (payload: Record<string, unknown>): Promise<ObjectStorageView> =>
    http.post<ObjectStorageView>('/config/storages', payload).then((r) => r.data),
  updateStorage: (id: number, payload: Record<string, unknown>): Promise<ObjectStorageView> =>
    http.post<ObjectStorageView>(`/config/storages/${id}/update`, payload).then((r) => r.data),
  deleteStorage: (id: number) => http.post(`/config/storages/${id}/delete`),
  testStorage: (id: number): Promise<ConnectionCheckResult> =>
    http.post<ConnectionCheckResult>(`/config/storages/${id}/test`).then((r) => r.data),

  // Datasources
  listDatasources: (): Promise<VectorDatasourceView[]> =>
    http.get<VectorDatasourceView[]>('/config/datasources').then((r) => r.data),
  createDatasource: (payload: Record<string, unknown>): Promise<VectorDatasourceView> =>
    http.post<VectorDatasourceView>('/config/datasources', payload).then((r) => r.data),
  updateDatasource: (id: number, payload: Record<string, unknown>): Promise<VectorDatasourceView> =>
    http.post<VectorDatasourceView>(`/config/datasources/${id}/update`, payload).then((r) => r.data),
  deleteDatasource: (id: number) => http.post(`/config/datasources/${id}/delete`),
  testDatasource: (id: number): Promise<ConnectionCheckResult> =>
    http.post<ConnectionCheckResult>(`/config/datasources/${id}/test`).then((r) => r.data),
  listCollections: (id: number): Promise<string[]> =>
    http.get<string[]>(`/config/datasources/${id}/collections`).then((r) => r.data),

  // Embedding Models
  listEmbeddingModels: (): Promise<EmbeddingModelView[]> =>
    http.get<EmbeddingModelView[]>('/config/embedding-models').then((r) => r.data),
  createEmbeddingModel: (payload: Record<string, unknown>): Promise<EmbeddingModelView> =>
    http.post<EmbeddingModelView>('/config/embedding-models', payload).then((r) => r.data),
  updateEmbeddingModel: (id: number, payload: Record<string, unknown>): Promise<EmbeddingModelView> =>
    http.post<EmbeddingModelView>(`/config/embedding-models/${id}/update`, payload).then((r) => r.data),
  deleteEmbeddingModel: (id: number) => http.post(`/config/embedding-models/${id}/delete`),
  testEmbeddingModel: (id: number, sampleText?: string): Promise<ConnectionCheckResult> =>
    http
      .post<ConnectionCheckResult>(`/config/embedding-models/${id}/test`, sampleText ? { sampleText } : {})
      .then((r) => r.data),

  // Reranker Models
  listRerankerModels: (): Promise<RerankerModelView[]> =>
    http.get<RerankerModelView[]>('/config/reranker-models').then((r) => r.data),
  createRerankerModel: (payload: Record<string, unknown>): Promise<RerankerModelView> =>
    http.post<RerankerModelView>('/config/reranker-models', payload).then((r) => r.data),
  updateRerankerModel: (id: number, payload: Record<string, unknown>): Promise<RerankerModelView> =>
    http.post<RerankerModelView>(`/config/reranker-models/${id}/update`, payload).then((r) => r.data),
  deleteRerankerModel: (id: number) => http.post(`/config/reranker-models/${id}/delete`),
  testRerankerModel: (id: number): Promise<ConnectionCheckResult> =>
    http.post<ConnectionCheckResult>(`/config/reranker-models/${id}/test`).then((r) => r.data),

  // Retrieval Indexes
  listIndexes: (): Promise<RetrievalIndexConfig[]> =>
    http.get<RetrievalIndexConfig[]>('/config/indexes').then((r) => r.data),
  createIndex: (payload: Record<string, unknown>): Promise<RetrievalIndexConfig> =>
    http.post<RetrievalIndexConfig>('/config/indexes', payload).then((r) => r.data),
  updateIndex: (id: number, payload: Record<string, unknown>): Promise<RetrievalIndexConfig> =>
    http.post<RetrievalIndexConfig>(`/config/indexes/${id}/update`, payload).then((r) => r.data),
  deleteIndex: (id: number) => http.post(`/config/indexes/${id}/delete`),

  // Search Strategies
  listStrategies: (): Promise<SearchStrategyConfig[]> =>
    http.get<SearchStrategyConfig[]>('/config/strategies').then((r) => r.data),
  createStrategy: (payload: Record<string, unknown>): Promise<SearchStrategyConfig> =>
    http.post<SearchStrategyConfig>('/config/strategies', payload).then((r) => r.data),
  updateStrategy: (id: number, payload: Record<string, unknown>): Promise<SearchStrategyConfig> =>
    http.post<SearchStrategyConfig>(`/config/strategies/${id}/update`, payload).then((r) => r.data),
  deleteStrategy: (id: number) => http.post(`/config/strategies/${id}/delete`),
}
