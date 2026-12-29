# 03 — 数据模型（knn-search-fe）

> 路径约定见 [AGENT.md](AGENT.md)。前端无数据库，「数据模型」= 后端契约 TS 类型 + 页面状态结构。
> 唯一类型源：`S/types.ts`（314 行）；请求 Payload 类型在 `A/search.ts`；行号为勘探快照。

## 1. 通用契约

| 类型 | 锚点 | 结构 |
|---|---|---|
| `ApiEnvelope<T>` | `S/types.ts` L1-8 | `{success:boolean, code:string, message:string, data:T, timestamp:string, requestId:string}`——后端统一信封，拦截器解包后业务只见 data |
| `PageResult<T>` | L10-16 | `{records:T[], total, totalPages, page, pageSize}`——仅历史列表用 |
| `ConnectionCheckResult` | L27-32 | `{ok:boolean, message:string, latencyMs:number, details:string[]}`——所有探活/试跑返回 |

## 2. 枚举（字符串联合类型，L18-25）

| 类型 | 取值 | 语义 |
|---|---|---|
| `EngineType` | `SELECTDB` \| `MILVUS` | 向量引擎（SelectDB/Doris MySQL JDBC；Milvus REST v2） |
| `StorageType` | `BOS` \| `OSS` | 对象存储（百度云/阿里云） |
| `EmbeddingProviderType` | `QWEN3_VL_HTTP` \| `OPENAI_COMPAT` | Embedding 协议（/embed/base64；/v1/embeddings） |
| `RerankerProviderType` | `QWEN3_VL_RERANKER` \| `COHERE_COMPAT` \| `CUSTOM_HTTP` | 精排协议 |
| `RerankerInputMode` | `IMAGE_TEXT` \| `TEXT_ONLY` | 精排输入模态（缩略图+描述 / 仅文本） |
| `FusionMethod` | `WEIGHTED_RRF` \| `MINMAX_WEIGHTED` | 融合算法 |
| `FulltextMatchMode` | `MATCH_ANY` \| `MATCH_ALL` \| `MATCH_PHRASE` | 中文分词匹配模式 |
| `SearchChannel` | `IMAGE_VEC` \| `TEXT_VEC` \| `FULLTEXT_BM25` | 三路召回通道 |
| `FrameSortKey`（前端自有） | `image` \| `text` \| `bm25` \| `fusion` \| `rerank` \| `time` | `C/frameSort.ts` L3 |

## 3. 配置域视图（后端 View → 前端只读契约）

| 类型 | 锚点 | 关键字段 |
|---|---|---|
| `ObjectStorageView` | L34-48 | id/code/name/storageType/endpoint/region/defaultBucket/**accessKey**/**hasSecretKey**/enabled |
| `VectorDatasourceView` | L50-68 | engineType/host/port/databaseName/username/**hasPassword**/extraConfigJson/lastCheckStatus(`HEALTHY`/`UNHEALTHY`)/lastCheckMessage/lastCheckedAt |
| `EmbeddingModelView` | L70-89 | providerType/endpointUrl/modelName/**hasApiKey**/modalities(`MULTIMODAL`/`IMAGE`/`TEXT`)/dimension/normalize/defaultTextInstruction/defaultImageInstruction/timeoutMs |
| `RerankerModelView` | L91-106 | providerType/inputMode/endpointUrl/**hasApiKey**/timeoutMs |
| `RetrievalIndexConfig` | L108-123 | datasourceId/collectionOrTable/**embeddingVerFilter**/imageEmbeddingModelId/textEmbeddingModelId?(null=复用图侧)/storageId?/fieldMappingJson(`{}`=默认映射) |
| `SearchStrategyConfig` | L125-148 | enableImageVec/enableTextVec/enableFulltext/fulltextFields/fulltextMatchMode/recallTopK/fusionMethod/rrfK/weightImageVec/weightTextVec/weightFulltext/rerankEnabled/rerankerModelId?/rerankTopK/**rerankFailOpen**/**isDefault** |

**密钥约定**：password/apiKey/secretKey 一律不回传，视图只给 `has*` 布尔；编辑表单打开时置空（如 `P/config/ModelsPage.tsx` `setFieldsValue({...r, apiKey:''})`），「留空不变」。创建/更新 Payload 为 `Record<string,unknown>`（`A/config.ts`），即表单原值直传。

## 4. 检索域模型

### 4.1 请求侧

| 类型 | 锚点 | 说明 |
|---|---|---|
| `StrategyOverride` | `S/types.ts` L150-166 | SearchStrategyConfig 的可覆盖子集全 optional——搜索页会话级调参，随请求下发不落库 |
| `ScalarFilter` | L168-185 | startTime/endTime/clipId/cameraViews[]/cities[]/vehicleId/minSpeed/maxSpeed/hasTakeover/labeled/embeddingVer/tags[]/weather/lighting/roadType/extraScene |
| `TextSearchPayload` | `A/search.ts` L14-22 | indexCode + strategyCode? + strategyOverride? + queryText + instruction? + filter? + topK? |
| `ClipSearchPayload` | L24-33 | 同上 + **frameIndexCode?**（Clip 命中后回查帧索引） |
| `ImageSearchPayload` | L35-44 | imageBase64? / imageUrl? / frameUri? 三选一 + queryText?（图+文组合） |
| `ComparePayload` | L46-55 | mode:`TEXT_TO_IMAGE`\|`IMAGE_TO_IMAGE` + 统一 query/filter/topK + variants[] |
| `CompareVariant` | `S/types.ts` L276-282 | label/indexCode/strategyCode?/strategyOverride?/instruction? |

### 4.2 响应侧

| 类型 | 锚点 | 说明 |
|---|---|---|
| `FrameDocument` | L187-206 | 帧/Clip 文档：docKey/frameTs/clipId/cameraView/frameId/frameOffsetMs/storageType/**frameUri**(`bos://...tar#path`)/vehicleId/city/clipUri/egoSpeed/hasTakeover/labeled/embeddingVer/tags[]/captionZh/scene |
| `ChannelScoreDetail` | L208-214 | channel/rank/rawScore/normalizedScore/contribution——单路得分拆解 |
| `FusedResultItem` | L216-225 | docKey/finalRank/**finalScore**(当前排序分)/**fusedScore**(融合分)/rerankScore?/rankDelta?/document/channelScores(Partial Record) |
| `SearchLatencyBreakdown` | L227-236 | imageEmbedMs/textEmbedMs/imageVecRecallMs/textVecRecallMs/fulltextRecallMs/fusionMs/rerankMs/totalMs |
| `SearchResponse` | L238-249 | indexCode/indexName/engineType/embeddingModelCode/storageCode?/appliedStrategy?/items[]/channelRecallCounts/latency/warnings[] |
| `ClipSearchItem` | L251-261 | 同 FusedResultItem 但 document 拆为 **clip**(整段文档) + **frames[]**(段内帧) |
| `ClipSearchResponse` | L263-274 | items:ClipSearchItem[]，其余同 SearchResponse |
| `CompareResponse` | L284-299 | mode/variants[{label,response}]/overlaps[{leftLabel,rightLabel,overlap{leftCount,rightCount,intersectionCount,overlapRatio,jaccard}}]/totalMs |
| `SearchHistoryRecord` | L301-314 | searchType(`TEXT_TO_IMAGE`/`TEXT_TO_CLIP`/`IMAGE_TO_IMAGE`)/indexCodes(逗号串)/strategyCode/strategySnapshotJson/queryText/queryImageHint/filterJson/resultCount/totalLatencyMs/latencyBreakdownJson/createdAt |

## 5. 前端自有结构

| 类型 | 锚点 | 说明 |
|---|---|---|
| `ClipGroup` | `C/ClipResultCard.tsx` L19-26 | `{key:'clipId::cameraView', clipId, cameraView, frames:FusedResultItem[], best, clipBehavior?}`——结果聚合单元 |
| `ClipBehaviorMeta` | L11-17 | captionZh/tags/scene/scoreItem(整段分)/coverIndex——CLIP 模式整段行为元信息 |
| `SearchReplayState` | `P/HistoryPage.tsx` L10-20 | navigate state：`{replay:{mode,queryText?,indexCodes?,strategyCode?,filterJson?,imageHint?,historyId?}}` |
| `WujieProps` | `S/runtime.ts` L6-14 | 宿主契约（见 02 文档 §6） |
| `CacheEntry` | `A/frameImage.ts` L15-18 | `{sourceUrl, objectUrl}`——blob 缓存条目 |

## 6. SearchPage 状态结构（`P/SearchPage.tsx` L85-147）

```
模式与配置源
  mode: 'TEXT'|'CLIP'|'IMAGE'          indexes/strategies/rerankers（挂载时 Promise.all 拉取，仅 enabled）
  indexCode（帧索引）  clipIndexCode（Clip 索引）  strategyCode
  override: StrategyOverride           TEXT/IMAGE 模式调参（默认仅图向量，权重 .5/.3/.2，RRF k=60）
  clipOverride: StrategyOverride       CLIP 模式调参（默认文向量+分词，权重 0/.6/.4，分词列 caption_zh,tags_text）
查询输入
  queryText / imageBase64 / imageUrl / frameUri（三者互斥，后填清前）
  topK=30  filter=DEFAULT_SCALAR_FILTER  minCosine?（undefined=不限）
结果与交互
  searching / response: SearchResponse|null / clipResponse: ClipSearchResponse|null
  selectedItem（帧详情抽屉） / clipViewer:{group,frameIndex,order}|null（堆叠抽屉）
  resultView:'clip'|'frame'  frameSort:FrameSortKey
派生（useMemo）
  frameIndexes/clipIndexes ← isClipIndex 启发式分流（L56-58、L172-179）
  visibleItems ← passesCosine 过滤 → sortedFrames / clipGroups
  visibleClipItems → behaviorClipGroups / behaviorRankSort
历史重现
  replayRef ← location.state 一次性消费（L149-170），守卫异步默认值不覆盖重放
```

**双 override 隔离**是核心约定：CLIP 重放策略只写 clipOverride，不污染 TEXT 的 override（L237-254 注释）；`activeOverride/updateActiveOverride`（L284-288）按 mode 路由读写。

## 7. 实体关系（前端视角）

```mermaid
graph LR
    DS[VectorDatasourceView] -->|datasourceId| IDX[RetrievalIndexConfig]
    EMB[EmbeddingModelView] -->|imageEmbeddingModelId / textEmbeddingModelId?| IDX
    ST[ObjectStorageView] -->|storageId?| IDX
    IDX -->|indexCode| SEARCH[SearchResponse / ClipSearchResponse]
    STRAT[SearchStrategyConfig] -->|strategyCode + StrategyOverride| SEARCH
    RR[RerankerModelView] -->|rerankerModelId| STRAT
    RR -->|rerankerModelId| OVR[StrategyOverride]
    SEARCH -->|items.document| DOC[FrameDocument]
    DOC -->|frameUri + storageCode/indexCode| MEDIA[GET /media/frame]
    SEARCH -->|落库| HIST[SearchHistoryRecord]
    HIST -->|SearchReplayState| SEARCH
```