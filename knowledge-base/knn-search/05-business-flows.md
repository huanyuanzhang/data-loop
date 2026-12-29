# 05 — 核心业务流（knn-search）

> 路径约定见 [AGENT.md](AGENT.md)。每条流给出：入口 → 逐步调用链（方法级）→ 数据去向。
> 行号为勘探快照，定位以类名/方法名为准。

## 流 1：文搜图（三路并行召回 + 融合 + 可选精排）

### 时序图

```mermaid
sequenceDiagram
    participant FE as 前端/门户
    participant AF as PortalTokenAuthFilter
    participant SC as SearchController
    participant SS as SearchApplicationService
    participant EC as Qwen3VlEmbeddingClient
    participant EN as SelectDbVectorEngine
    participant FU as FusionEngine
    participant RK as HttpRerankerClient
    participant PG as PG mining_search_history
    FE->>AF: POST /api/search/text (Bearer)
    AF->>AF: verify token → 覆写 X-Mining-User-Id
    AF->>SC: 放行
    SC->>SS: searchByText(req, userId)
    SS->>SS: resolveIndex(effectiveIndexCode) + resolveStrategy + validate
    SS->>EC: embed(queryText, instruction) [图/文同模型只推理一次 shareVec]
    EC-->>SS: 1024维 L2 归一化向量
    par IMAGE_VEC
        SS->>EN: searchDenseVector(image_vec, recallTopK)
    and TEXT_VEC
        SS->>EN: searchDenseVector(text_vec, recallTopK)
    and FULLTEXT_BM25
        SS->>EN: searchFulltext(caption_zh MATCH_ANY, recallTopK)
    end
    EN-->>SS: 三路 ChannelHit（executor 16 线程并行）
    SS->>FU: fuse(channelMap, FusionParams)
    FU-->>SS: FusedResultItem[]（fusionLimit）
    opt rerankEnabled
        SS->>RK: rerank(query, candidates[caption+512px图])
        RK-->>SS: scores → 重排 rankDelta（失败 fail-open 降级）
    end
    SS->>PG: recordHistory(TEXT_TO_IMAGE, userId)
    SS-->>FE: SearchResponse(items, channelCounts, latency, warnings)
```

### 逐步调用链（`APP/SearchApplicationService.java`）

1. **入口** `REST/SearchController.searchByText`(L31)：取 X-Mining-User-Id 头经 `RequestIdentities.validatedUserId` → `searchByText(req, userId)`(L98)。
2. queryText 空 → INVALID_QUERY；`effectiveIndexCode`(L644) 缺省回落 defaultFrameIndexCode → `resolveIndex`(L654)：findIndexByCode（不存在 INDEX_NOT_FOUND / 停用 INDEX_DISABLED）→ findDatasourceById → findEmbeddingModelById（图模型必存，文模型缺省复用图模型）→ findStorageById（可空）→ `parseFieldMapping`(L677) 合并 JSON 与引擎默认。
3. `resolveStrategy`(L715)：strategyCode 指定 → findStrategyByCode；否则 findDefaultStrategy；再否则内联默认（三路全开 0.5/0.3/0.2 RRF k=60 recall100）；strategyOverride 逐字段覆盖 → `strategy.validate()`（MiningDomain L261）。
4. `clampTopK`(L827)（默认 30 上限 500）；recallTopK=max(topK, strategy.recallTopK)；`effectiveFilter`(L822) 用索引 embeddingVerFilter 兜底 embeddingVer。
5. **查询向量**：needImageVec/needTextVec 需策略开关 ∧ 映射列非空（缺列加 warning 跳过通道）；instruction 缺省用模型 defaultTextInstruction；图/文同模型 id → shareVec 只推理一次（L133-147）；`embeddingClients.require(providerType).embed` → `INF/model/Qwen3VlEmbeddingClient.embed`(L53)：resolveEndpoint（纯文本 /embed）→ POST {inputs:[{text,instruction}],normalize,dimension} → 503 冷启动退避重试 4 次 → 维度校验 EMBEDDING_DIM_MISMATCH。
6. **并行召回**（L166-189）：三路 CompletableFuture.supplyAsync(executor)；`SelectDbVectorEngine.searchDenseVector`(L92) → `SelectDbQueryBuilder.buildDenseSearch`(L53)：标识符白名单 + 向量字面量 + appendScalarPredicates（参数绑定）→ `SELECT …, inner_product_approximate(vec,'[...]') AS _score … ORDER BY _score DESC LIMIT ?`；searchFulltext(L109) → buildFulltextSearch(L82) `MATCH_ANY ? + score()`，异常含 "score" 回退常量分。executeQuery(L188) mapRow → ChannelHit(rank 自增, _score)。unwrap(L867) 任一通道异常整体抛 SEARCH_EXECUTION_ERROR。
7. **融合**（L192-208）：`DOM/FusionEngine.fuse`(L43)——启用且有结果的通道权重归一；RRF `1/(rrfK+rank)` 或 MinMax；同 docKey 同通道只计首次；fusionLimit = rerankEnabled ? max(topK, rerankTopK) : topK。
8. **精排**（L212-231）：`applyRerank`(L586)——IMAGE_TEXT 模式经 mediaStorage.readFrame(512px) 取缩略图（失败仅 debug 日志）；rerankerClient.rerank → 按分重排 + rankDelta；未绑模型加 warning 返回粗排；失败 rerankFailOpen=true 降级 warning，否则抛 RERANKER_API_ERROR。
9. 截断 topK → 组装 SearchLatencyBreakdown/channelCounts → `recordHistory`(L840)（historyEnabled 开关；写失败仅 log.warn 不影响返回）→ SearchResponse。

**数据去向**：SelectDB ANN/倒排扫描 → 内存融合 → PG 历史。**无写事务**（历史单条 insert，失败静默降级）。

## 流 2：图搜图（上传 / URL / 已有帧）

### 时序图

```mermaid
sequenceDiagram
    participant FE as 前端
    participant SC as SearchController
    participant SS as SearchApplicationService
    participant MS as UnifiedMediaStorageAdapter
    participant EC as Qwen3VlEmbeddingClient
    participant EN as 向量引擎
    FE->>SC: POST /api/search/image (或 /image/upload multipart)
    SC->>SS: searchByImage(req, userId)
    alt frameUri（已有帧）
        SS->>MS: readFrame(storage, frameUri, 1024px)
        MS-->>SS: JPEG bytes → data:image/jpeg;base64,…
    else imageUrl / imageBase64
        SS->>SS: 直接使用
    end
    SS->>EC: embed(text?, image, instruction=defaultImageInstruction)
    EC-->>SS: 图向量（/embed/base64 或 /embed/url）
    SS->>EN: searchDenseVector(IMAGE_VEC, image_vec, topK)
    EN-->>SS: ChannelHit[]
    SS->>SS: fusion 单路 → 原始相似度回填为展示主分值
    SS-->>FE: SearchResponse（strategy=null）
```

### 逐步调用链

1. 上传入口 `REST/SearchController.searchByUploadedImage`(L59)：file 空 → INVALID_QUERY；contentType 非 image/* 兜底 image/jpeg；转 data URI；filterJson 反序列化 ScalarFilter → searchByImage。
2. `searchByImage`(L270)：resolveIndex（同流 1）；图片来源三选一（L280-291）：frameUri → `mediaStorage.readFrame(storage, uri, 1024)` 转 base64（imageHint=frameUri）；imageUrl 直传；imageBase64（imageHint="[uploaded-image]"）；都没有 → INVALID_QUERY。
3. instruction 缺省模型 defaultImageInstruction；`embed`(EmbeddingRequest{text=req.queryText, imageBase64/imageUrl, …})——Qwen3VlEmbeddingClient.resolveEndpoint(L154)：base64 → /embed/base64，URL → /embed/url；图文可混合编码。
4. 单路 `engine.searchDenseVector(IMAGE_VEC, mapping.imageVecField, vec, filter, topK)`（同步 timed，不走 executor）。
5. FusionEngine.fuse 单路 WEIGHTED_RRF（k=60 权重 1.0）后，把 channelScores.IMAGE_VEC.rawScore 回填为 finalScore/fusedScore（L316-325：单路直接展示原始相似度更符合直觉）。
6. recordHistory("IMAGE_TO_IMAGE", strategy=null, imageHint) → SearchResponse。

**数据去向**：BOS/OSS 帧字节（仅 frameUri 分支）→ Embedding 服务 → 向量引擎 → PG 历史。

## 流 3：文搜 Clip（整段驾驶行为 + 时序帧补齐）

### 时序图

```mermaid
sequenceDiagram
    participant FE as 前端/门户
    participant SS as SearchApplicationService
    participant EC as EmbeddingClient
    participant CE as 引擎(clip索引)
    participant FE2 as 引擎(帧索引)
    participant FU as FusionEngine
    FE->>SS: searchClips(req)
    SS->>SS: resolveIndex(clip索引) + resolveFrameIndexForClips(帧索引)
    SS->>SS: resolveClipStrategy（图向量强制关，双路默认 0.6/0.4）
    SS->>EC: embed(queryText, "Retrieve driving clips matching…")
    par TEXT_VEC
        SS->>CE: searchDenseVector(text_vec, recallTopK)
    and FULLTEXT_BM25
        SS->>CE: searchFulltext(caption_zh,tags_text)
    end
    SS->>FU: fuse → 可选 rerank
    SS->>FE2: fetchFramesByClips(clip_id IN, camera_view IN)
    FE2-->>SS: Map<clip|camera, FrameDocument[]>（失败仅 warning）
    SS->>SS: 组装 ClipSearchItem（clip + frames）
    SS-->>FE: ClipSearchResponse
```

### 逐步调用链

1. `searchClips`(L349)：queryText 空 → INVALID_QUERY；clip 索引缺省 defaultClipIndexCode；`resolveFrameIndexForClips`(L804)：显式 frameIndexCode → 否则优选 `selectdb-front-wide-qwen3`（启用且不同于 clip 索引）→ 否则同数据源不同表的首个启用索引 → 都没有则 null（不补帧）。
2. `resolveClipStrategy`(L752)：默认内联「Clip 行为默认双路」（enableImageVec=false，text/fulltext 开，fulltextFields=caption_zh,tags_text，权重 0.6/0.4，rerankEnabled=false、rerankFailOpen=true）；双路都关且非显式 → 强制双开；最终 enableImageVec 恒 false。
3. 通道可用性：needTextVec 需 clip 索引映射 text_vec；两路都不可用 → INVALID_STRATEGY「至少启用一路」。
4. instruction 缺省硬编码 "Retrieve driving clips matching this behavior and scene description."（与灌库侧 CLIP_TEXT_INSTRUCTION 成对，见 06）。
5. 双路并行召回 + 融合 + 可选精排（同流 1 步骤 6-8，精排存储用 effectiveStorage=clip 索引存储 ?: 帧索引存储）。
6. **补帧**（L456-476）：fused 非空且帧索引存在 → 收集 ClipCameraKey(clipId, cameraView) → `frameEngine.fetchFramesByClips` → `SelectDbVectorEngine.fetchFramesByClips`(L138)：buildFetchFramesByClips(L137) `clip_id IN (…) AND camera_view IN (…) ORDER BY clip_id, frame_ts, frame_offset_ms` → 内存按 compositeKey 分组、wantedPairs 过滤；异常仅 warning「部分 Clip 时序帧补齐失败，仅展示封面帧」。
7. 组装 ClipSearchItem（frames 挂到每个 clip）→ recordHistory("TEXT_TO_CLIP", userId=req.userId) → ClipSearchResponse。

**数据去向**：SelectDB clip 表（分区裁剪靠 filter.clipStartTime）→ 帧表批量回查 → PG 历史。

## 流 4：对内语义召回（门户/数据挖掘后端集成）

### 时序图

```mermaid
sequenceDiagram
    participant MB as 数据挖掘后端(内网)
    participant AF as PortalTokenAuthFilter
    participant IC as InternalSemanticController
    participant TW as ClipTimeWindow
    participant SS as SearchApplicationService
    MB->>AF: POST /api/internal/semantic/recall（无 Authorization，X-Mining-User-Id 自律头）
    AF->>IC: 原样放行（带了 Authorization 则必须有效并覆写身份）
    IC->>IC: clipStartTime 必填校验；只给图 → 400
    IC->>TW: window(clipStartTime, clipEndTime)
    TW-->>IC: [yyyy-MM-dd 00:00:00.000, yyyy-MM-dd 23:59:59.999]
    IC->>SS: searchClips(固定 clipIndexCode, frameIndexCode, filter{clipId?, clipStart/End}, topK, caller)
    SS-->>IC: ClipSearchResponse
    IC->>IC: toRecallClip 映射 + warnings（topK 超限/忽略图片/帧分沿用 clip 分）
    IC-->>MB: RecallResponse{items[RecallClip], latencyMs, warnings}
```

### 逐步调用链（`REST/InternalSemanticController.java`）

1. `recall`(L58)：req null → INVALID_ARGUMENT；**clipStartTime 必填**（L66，分区裁剪硬约束）；hasText 校验——只传 imageBase64/imageUrl → 400「第一阶段只支持文本查询，图片字段为预留」（clip 表无 image_vec，类注释）。
2. `ClipTimeWindow.window`(L22)：parse 截掉 Z/+hh:mm 偏移（东八区日历日口径，与 adc-data-mining DtRangeResolver 一致）；纯日期下界 LocalTime.MIN 上界 LocalTime.MAX；起止倒置先对调原始串再展开；格式非法 → INVALID_ARGUMENT。
3. 构造 ScalarFilter（仅 clipId + clipStartTime/clipEndTime，其余 null）；caller = validatedUserId(头) ?: "anonymous"。
4. `search.searchClips(new ClipSearchRequest(clipIndexCode, frameIndexCode, null, null, queryText, null, filter, topK, caller))`——索引编码来自 `mining.internal.*`（不对外暴露），策略走 Clip 默认双路。
5. warnings 追加：topK > max(10, maxTopK) 提示实际上限（与 clampTopK 同口径）；hasImage 提示已忽略；items 非空提示「帧级 score 沿用 clip 融合分（物理表无帧级召回得分）」。
6. `toRecallClip`(L156)：clipStartTs 缺省回退 frameTs；frames 映射 RecallFrame（score=item.finalScore）。
7. 历史端点：`history`(L108)/`historyDetail`(L118) → `requireUserId`(L134)（参数优先其次头，缺失 400，>64 字符 400）；详情非本人 → HISTORY_NOT_FOUND（防探测）。

**数据去向**：同流 3；历史 user_id=调用方声明身份（anonymous 兜底）。

## 流 5：A/B 多模型/多策略对比

### 调用链（`APP/SearchApplicationService.compare` L529）

1. variants 数量 2~3 校验（INVALID_ARGUMENT）。
2. mode=IMAGE_TO_IMAGE → 每 variant 调 searchByImage；否则 searchByText（variant 的 indexCode/strategyCode/strategyOverride/instruction 各自独立，共享 queryText/filter/topK）——`CompletableFuture.supplyAsync(executor)` 并行，unwrap 汇聚。
3. 两两组合 `DOM/FusionEngine.computeOverlap`(L150)：docKey 集合交集/并集 → overlapRatio=交集/min(两侧数量)、jaccard=交集/并集。
4. CompareResponse{variants, overlaps, totalMs}。**每个 variant 内部各自落一条历史**（复用流 1/2 的 recordHistory）。

```mermaid
graph LR
    C[compare 2~3 variants] --> P1[variant A searchByText/Image]
    C --> P2[variant B …]
    C --> P3[variant C …]
    P1 & P2 & P3 --> O[两两 computeOverlap<br/>Overlap@K + Jaccard]
    O --> R[CompareResponse]
```

## 流 6：帧图代理读取（BOS tar 字节范围读）

### 时序图

```mermaid
sequenceDiagram
    participant FE as 门户结果页(blob 批量)
    participant AF as PortalTokenAuthFilter(核验缓存60s)
    participant MC as MediaController
    participant FM as FrameMediaService
    participant UA as UnifiedMediaStorageAdapter
    participant BOS as BOS adc-data-process-prod
    FE->>AF: GET /api/media/frame?uri=bos://…/data.tar#data/x.jpg&indexCode=…
    AF->>MC: 放行（token 核验命中进程内缓存）
    MC->>FM: readFrame(storageCode?, indexCode?, uri, width?)
    FM->>FM: storageCode 优先 → 否则索引绑定 storageId
    FM->>UA: readFrame(storage, uri, width)
    UA->>UA: URI_SCHEME 解析 bos/oss；http(s) 直读
    UA->>UA: parquetIndexCache 命中?（LRU 256）
    alt 未命中
        UA->>BOS: getObject(index.parquet)
        UA->>UA: parseParquetIndex → frame_id→(offset,length)
    end
    UA->>BOS: Range GET data.tar [offset, offset+length-1]
    BOS-->>UA: 单帧 JPEG
    UA->>UA: width? → ImageIO 缩放转 JPEG
    UA-->>FE: bytes + Cache-Control public 3600
```

### 逐步调用链

1. `REST/MediaController.readFrame`(L33) → `APP/FrameMediaService.readFrame`(L24)：storageCode → findStorageByCode（STORAGE_NOT_FOUND）；否则 indexCode → findIndexByCode → storageId → findStorageById；都无 → storage=null（http uri 仍可直读，bos/oss 抛 STORAGE_NOT_BOUND）。
2. `INF/media/UnifiedMediaStorageAdapter.readFrame`(L93)：http(s) → fetchHttp；`^(bos|oss)://([^/]+)/(.+)$` 解析；storage null → STORAGE_NOT_BOUND。
3. BOS 分支 `readFromBos`(L172)：objectPath 含 `#` → tarKey + entryPath；extractFrameId 正则取文件名去扩展名；同目录 indexKey=dirPrefix+"index.parquet"；cacheKey=storageId:bucket:indexKey；LRU（synchronized LinkedHashMap accessOrder，removeEldestEntry > max(16, cacheSize)）。
4. `parseParquetIndex`(L212)：AvroParquetReader + ByteArrayInputFile（全内存，自实现 SeekableInputStream）；frame_id 缺省取 sample_id；payload_offset/payload_length → TarSlice。
5. `readBosBytes`(L236) Range GET（GetObjectRequest.setRange）；帧不在索引 → MEDIA_NOT_FOUND。
6. OSS 分支 `readFromOss`(L258)：buildOssUrl（bucket.endpoint 虚拟主机式）+ signOssRequest(L280) OSS V1 HMAC-SHA1（StringToSign=METHOD\n\n\nDate\n/bucket/key）。
7. width ∈ (0,4096) → resizeImage(L326) 双三次插值 → image/jpeg；失败回退原图。
8. testConnection(L131)：BOS doesBucketExist/listBuckets；OSS 对 defaultBucket HEAD 签名校验。

**复用点**：图搜图已有帧（1024px）、精排缩略图（512px）走同一 readFrame。

## 附录：启动受控初始化流（`BOOT/DefaultSelectDbBootstrap.java`）

1. `run(ApplicationArguments)`(L86) → `mergedEnv`(L359)：Spring Environment（Nacos/环境变量/yml 合并视图）为底，向上最多 6 层目录找 `.env` 叠加（工作区那份最终生效）。
2. enabled=false 跳过；SELECTDB_HOST/USER 缺失 → WARN 跳过（需手工登记）。
3. `ensureCatalogWithRetry`(L119)：最多 3 趟，接住两类并发冲突——DomainException(*_CODE_EXISTS) 与 DataIntegrityViolationException（多副本先查后建撞唯一键），退避 100ms×attempt；耗尽抛 BOOTSTRAP_FAILED（不静默降级）。
4. `ensureCatalog`(L150) 五件套：ensureDatasource(selectdb-main，端口默认 9030 库默认 test) → ensureEmbeddingModel(qwen3-vl-emb-8b-1024d，1024 维，QWEN3_VL_ENDPOINT 缺省用镜像内置 NLB 地址并 WARN) → ensureStorage(code 精确命中 → 复用库里任意 BOS 并 WARN → 凭据齐全新建 bos-default；缺凭据 require-storage=true 抛 BOOTSTRAP_STORAGE_REQUIRED，false 仅 WARN) → ensureIndex(selectdb-front-wide-qwen3 → dwd_mining_clip_frame_di，embeddingVerFilter=模型 code) → ensureClipIndex(selectdb-front-wide-clip-qwen3 → dwd_mining_clip_di，CLIP_FIELD_MAPPING_JSON)。
5. 已存在索引未绑存储 → bindStorage 补绑（可重复执行）。