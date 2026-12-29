# 04 — 对外接口清单（knn-search）

> 路径约定见 [AGENT.md](AGENT.md)。统一响应信封 `ApiResponse{success,code,message,data,timestamp,requestId}`（`B/mining-common/src/main/java/com/deepway/mining/common/ApiTypes.java`）；分页 `PageResult{records,total,totalPages,page,pageSize}`（pageSize 归一 10/20/50/100）。
> 鉴权：`mining.auth.enabled=true` 时 /api/search/**、/api/media/**、/api/config/** 必须带门户 `Authorization: Bearer <token>`；/api/internal/** 无 Authorization 时按 X-Mining-User-Id 自律头放行（见 02 §4）。

## 1. 检索接口（`REST/SearchController.java`，前缀 /api/search，6 端点）

| 方法+路径 | 入参 | 出参 data | 用途 |
|---|---|---|---|
| POST /api/search/text | TextSearchRequest{indexCode?, strategyCode?, strategyOverride?, queryText*, instruction?, filter?, topK?} | SearchResponse{indexCode,indexName,engineType,embeddingModelCode,storageCode,appliedStrategy,items[FusedResultItem],channelRecallCounts,latency,warnings} | 文搜图（三路混合） |
| POST /api/search/clip | ClipSearchRequest{indexCode?, frameIndexCode?, strategyCode?, strategyOverride?, queryText*, instruction?, filter?, topK?, userId?} | ClipSearchResponse{…,items[ClipSearchItem{…,clip,frames[]}]} | 文搜 Clip（整段驾驶行为），命中补时序帧；身份以 token 头为准，鉴权关闭才允许 body 自声明 userId |
| POST /api/search/image | ImageSearchRequest{indexCode?, imageBase64?, imageUrl?, frameUri?, queryText?, instruction?, filter?, topK?} | SearchResponse | 图搜图（三选一图片来源 + 可选补充文本） |
| POST /api/search/image/upload | multipart：file*（图片）+ indexCode?/queryText?/instruction?/filterJson?/topK? | SearchResponse | 上传图片图搜图（转 data URI 走 searchByImage；≤32MB） |
| POST /api/search/compare | CompareRequest{mode(TEXT_TO_IMAGE/IMAGE_TO_IMAGE), queryText/imageBase64/imageUrl/frameUri, filter?, topK?, variants[2~3]{label,indexCode?,strategyCode?,strategyOverride?,instruction?}} | CompareResponse{variants[{label,response}],overlaps[{leftLabel,rightLabel,overlap{leftCount,rightCount,intersectionCount,overlapRatio,jaccard}}],totalMs} | 模型/策略 A/B 并行对比 |
| GET /api/search/history | page=1, pageSize=20；身份取 X-Mining-User-Id 头 | PageResult\<SearchHistoryRecord\> | 检索历史（门户按用户隔离；本地调试台全员可见） |

关键 DTO（`APP/SearchApplicationService.java` L892-1006）：
- **StrategyOverride**：15 个可空字段逐字段覆盖策略（三通道开关/fulltextFields/matchMode/recallTopK/fusionMethod/rrfK/三权重/rerank 四件套）。
- **ScalarFilter**：18 字段见 03 §2；clipStartTime/clipEndTime 触发分区裁剪。
- **FusedResultItem**：docKey/finalRank/finalScore/fusedScore/rerankScore/rankDelta/document(FrameDocument)/channelScores(每通道 rank/rawScore/normalizedScore/contribution)。
- indexCode 缺省回落 `mining.search.default-frame-index-code` / `default-clip-index-code`（默认 selectdb-front-wide-qwen3 / selectdb-front-wide-clip-qwen3），两边都没给报 INVALID_QUERY（effectiveIndexCode L644）。

## 2. 对内语义接口（`REST/InternalSemanticController.java`，前缀 /api/internal/semantic，3 端点）

面向数据闭环门户/数据挖掘后端内网调用：固定 clip 维度出参、不暴露索引/策略参数、历史按调用方用户隔离。

| 方法+路径 | 入参 | 出参 data | 用途/约束 |
|---|---|---|---|
| POST /api/internal/semantic/recall | RecallRequest{queryText*, imageBase64(预留不生效), imageUrl(预留), clipStartTime*, clipEndTime?, clipId?, topK?}；头 X-Mining-User-Id? | RecallResponse{items[RecallClip{clipId,clipStartTime,clipEndTime,score,frameCount,frames[RecallFrame{frameTs,frameOffsetMs,cameraView,frameUri,score,captionZh}]}],latencyMs,warnings} | 整段行为文本召回。clipStartTime 必填（分区裁剪）；只给图不给文本 400；topK 超上限加 warning；帧级 score 沿用 clip 融合分（warning 明示）；索引固定 mining.internal.clip-index-code/frame-index-code |
| GET /api/internal/semantic/history | page, pageSize, userId?（或 X-Mining-User-Id 头） | PageResult\<SearchHistoryRecord\> | userId 必填（参数优先其次头），缺失 400；≤64 字符 |
| GET /api/internal/semantic/history/{id} | userId?/头 | SearchHistoryRecord | 非本人记录回 HISTORY_NOT_FOUND（与不存在同码防探测） |

时间窗归一化 `REST/ClipTimeWindow.window`：纯日期展开整日（00:00:00.000~23:59:59.999）、起止倒置先对调、东八区字面量口径（Z/+08:00 偏移一律截掉不换算）。

## 3. 媒体接口（`REST/MediaController.java`，1 端点）

| 方法+路径 | 入参 | 出参 | 用途 |
|---|---|---|---|
| GET /api/media/frame | uri*（bos://…data.tar#data/x.jpg / bos://… / oss://… / http(s)://…）、storageCode? 或 indexCode?（二选一解析凭据）、width?（<4096 缩放） | 图片字节流（Content-Type 按扩展名/缩放后 image/jpeg；Cache-Control public max-age=3600） | 帧图预览代理；门户结果页批量 blob 取图通道 |

## 4. 基建配置中心（`REST/ConfigController.java`，前缀 /api/config，29 端点）

六类资源统一模式：GET 列表 / POST 创建 / POST {id}/update / POST {id}/delete / POST {id}/test（连通性/推理验证）。`mining.config-api.enabled=false` 时全部 403（ConfigApiGuard）。

| 资源 | 端点 | 命令 DTO（`APP/ConfigApplicationService.java` L425-464） | 出参视图 |
|---|---|---|---|
| 对象存储 /storages | 5（list/create/update/delete/test） | StorageCommand{code,name,storageType,endpoint,region,defaultBucket,accessKey,secretKey,description,enabled} | StorageView（**hasSecretKey 布尔，不回明文/密文**） |
| 向量数据源 /datasources | 6（+GET {id}/collections 列出表/集合） | DatasourceCommand{code,name,engineType,host,port,databaseName,username,password,extraConfigJson,…} | DatasourceView（hasPassword；含 lastCheckStatus） |
| Embedding /embedding-models | 5（test 可带 {sampleText}，默认样例「夜间雨天高速施工反光锥桶占道」） | EmbeddingModelCommand{code,name,providerType,endpointUrl,modelName,apiKey,modalities,dimension(16~8192),normalize,defaultTextInstruction,defaultImageInstruction,timeoutMs,…} | EmbeddingModelView（hasApiKey） |
| Reranker /reranker-models | 5（test 用固定双候选样例） | RerankerModelCommand{code,name,providerType,endpointUrl,modelName,apiKey,inputMode,timeoutMs,…} | RerankerModelView（hasApiKey） |
| 检索索引 /indexes | 4（list/create/update/delete） | IndexCommand{code,name,datasourceId,collectionOrTable,embeddingVerFilter,imageEmbeddingModelId,textEmbeddingModelId?,storageId?,fieldMappingJson?,…} | RetrievalIndexConfig 原样 |
| 融合策略 /strategies | 4 | StrategyCommand{code,name,三开关,fulltextFields,matchMode,recallTopK,fusionMethod,rrfK,三权重,rerank四件套,isDefault,…} | SearchStrategyConfig 原样 |

test 出参统一 `ConnectionCheckResult{ok,message,latencyMs,details[]}`；数据源 test 结果回写 last_check_status（HEALTHY/UNHEALTHY）。

## 5. 运维/文档端点

- GET /actuator/health（含 liveness/readiness probes）、/actuator/info、/actuator/prometheus（`R/application.yml` management 段）。
- GET /swagger-ui.html（springdoc）。
- SPA 静态托管 /**（classpath:/static/，深链回落 index.html；api/actuator/带扩展名路径除外，`BOOT/SpaWebConfiguration.java`）。

## 6. CLI / 脚本入口（`S/`）

| 命令 | 关键参数 | 用途 |
|---|---|---|
| `python scripts/ingest_front_wide_day.py --date 20261204` | --date、--no-lock | 按天遍历 BOS clips/l4/<date>/ 灌帧（跳过已入库 clip） |
| `python scripts/ingest_clip_csv.py --csv <Clip列表.csv> --workers 6` | --csv、--workers | 按 CSV（Clip 编号/Clip 路径）逐段灌帧+Clip 行为 |
| `python scripts/ingest_annotation_items.py --items bos://…/items.parquet` | --items、--limit、--workers(8) | 按标注数据集清单灌帧 |
| `python scripts/ingest_clip_behavior.py --workers 4` | --camera、--limit、--workers、--resize-width(960)、--clip-id、--rewrite、--only-empty-scene、--no-lock | 由帧表生成 Clip 行为描述+text_vec |
| `python scripts/caption_front_wide.py` | --limit、--batch(8)、--keys <TSV>、--bad-only、--no-lock | 帧描述补写/坏行重刷（同步重算 text_vec） |
| `python scripts/backfill_text_vec.py --limit 5` | --limit、--batch(32)、--apply、--keys <TSV> | 占位 text_vec 回填；**默认 dry-run 只出 SQL+备份**，--apply 才写库 |
| `python scripts/ingest_front_wide_sample.py` | 无（硬编码单 clip） | 样例灌库（只算 image_vec，text_vec 占位） |
| `python scripts/selectdb_ad_poc.py` | 连接读根 .env | SelectDB ANN+BM25 能力验证（512 维 mock） |
| `python scripts/milvus_ad_poc.py` | 无（127.0.0.1:19530） | Milvus 2.6 三模式验证（BM25/图搜图/hybrid RRF） |
| `python scripts/test_mining_pipeline.py` | 无 | 管线契约 unittest |
| `bash mining-platform/scripts/bootstrap_local.sh` | API_BASE、ENV_FILE | REST 一键登记模型/存储/数据源/索引/Milvus |
| `docker compose up -d`（infra/milvus/） | DOCKER_VOLUME_DIRECTORY | 起 Milvus standalone+etcd+minio |

## 7. 函数级入口（二次开发常用）

| 函数 | 位置 | 说明 |
|---|---|---|
| SearchApplicationService.searchByText / searchByImage / searchClips / compare | `APP/SearchApplicationService.java` L91/266/349/525 | 四种检索用例（均有带 userId 重载） |
| FusionEngine.fuse / computeOverlap | `DOM/FusionEngine.java` L43/150 | 融合与重合率纯函数 |
| VectorEnginePort.searchDenseVector / searchFulltext / fetchFramesByClips | `APP/Ports.java` L50/61/72 | 引擎端口（新引擎实现点） |
| EmbeddingClientPort.embed | `APP/Ports.java` L100 | 模型端口 |
| ConfigApplicationService.createIndex / createStrategy | `APP/ConfigApplicationService.java` L301/365 | 索引/策略登记（含校验与默认切换） |
| FrameMediaService.readFrame | `APP/FrameMediaService.java` L24 | 帧图读取（storageCode/indexCode 解析） |
| DefaultSelectDbBootstrap.run(Map) | `BOOT/DefaultSelectDbBootstrap.java` L90 | 受控初始化（可单测注入 env） |
| mining_pipeline.embed_image_one / embed_text_one / call_vlm_structured / parse_caption_payload | `S/mining_pipeline.py` L634/676/721/548 | 灌库侧编码/VLM/解析统一入口 |