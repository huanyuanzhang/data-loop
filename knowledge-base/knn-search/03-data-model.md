# 03 — 数据模型（knn-search）

> 路径约定见 [AGENT.md](AGENT.md)。

## 1. PostgreSQL 元数据库（Flyway，库默认 mining_platform）

迁移文件：`R/db/migration/V1__init_mining_schema.sql`（7 表）、`V2__seed_default_strategies.sql`（4 策略）、`V3__add_search_history_user_id.sql`（历史按用户隔离）。

### 1.1 表清单

| 表 | 粒度 | 关键列 | 领域 record（`DOM/MiningDomain.java`） |
|---|---|---|---|
| mining_object_storage | 一个对象存储凭据 | code UK、storage_type(BOS/OSS)、endpoint、region、default_bucket、access_key、**secret_key_cipher**、enabled | ObjectStorageConfig |
| mining_vector_datasource | 一个向量引擎连接 | code UK、engine_type(SELECTDB/MILVUS)、host、port、database_name、username、**password_cipher**、extra_config_json、last_check_status/message/checked_at | VectorDatasourceConfig |
| mining_embedding_model | 一个 Embedding 模型 | code UK、provider_type(QWEN3_VL_HTTP/OPENAI_COMPAT)、endpoint_url、model_name、**api_key_cipher**、modalities(TEXT/IMAGE/MULTIMODAL)、**dimension 默认 1024**、normalize 默认 true、default_text_instruction、default_image_instruction、timeout_ms 默认 60000 | EmbeddingModelConfig |
| mining_reranker_model | 一个精排模型 | code UK、provider_type(QWEN3_VL_RERANKER/COHERE_COMPAT/CUSTOM_HTTP)、input_mode(IMAGE_TEXT/TEXT_ONLY)、endpoint_url、api_key_cipher、timeout_ms | RerankerModelConfig |
| mining_retrieval_index | 一个检索索引绑定 | code UK、datasource_id FK、collection_or_table（物理表/集合名）、**embedding_ver_filter**、image_embedding_model_id FK、text_embedding_model_id FK（可空=复用图模型）、storage_id FK（可空=无帧图）、**field_mapping_json** | RetrievalIndexConfig |
| mining_search_strategy | 一套融合策略 | code UK、三通道开关、fulltext_fields 默认 caption_zh、fulltext_match_mode、recall_top_k 默认 100、fusion_method、rrf_k 默认 60、weight_image_vec/text_vec/fulltext 默认 0.5/0.3/0.2、rerank_enabled/reranker_model_id/rerank_top_k 默认 30/rerank_fail_open 默认 true、**is_default** | SearchStrategyConfig（validate()：至少一路、recallTopK 1~2000、rrfK 1~1000、启用通道权重和>0） |
| mining_search_history | 一次检索 | search_type(TEXT_TO_IMAGE/IMAGE_TO_IMAGE/TEXT_TO_CLIP)、index_codes、strategy_code、strategy_snapshot_json、query_text、query_image_hint、filter_json、result_count、total_latency_ms、latency_breakdown_json、**user_id VARCHAR(64) 默认 anonymous（V3）**；索引 (created_at DESC)、(user_id, created_at DESC) | SearchHistoryRecord |

ER 关系：retrieval_index → datasource / embedding_model×2 / object_storage；search_strategy → reranker_model。所有 code 唯一（2~64 位字母数字下划线短横线，ConfigApplicationService.requireCode）。

### 1.2 V2 预置策略

| code | 通道 | 融合 | 权重(图/文/全文) | is_default |
|---|---|---|---|---|
| hybrid-rrf-default | 三路全开 | WEIGHTED_RRF k=60 | 0.5/0.3/0.2 | ✅ |
| image-vec-only | 仅 IMAGE_VEC | WEIGHTED_RRF | 1/0/0 | |
| dual-vec-minmax | 图+文 | MINMAX_WEIGHTED | 0.6/0.4/0 | |
| fulltext-bm25-only | 仅全文（caption_zh,tags_text） | WEIGHTED_RRF | 0/0/1 | |

`ON CONFLICT (code) DO NOTHING` 幂等。设置新默认时 `clearDefaultStrategy()` 先清旧默认（@Transactional，ConfigApplicationService.createStrategy/updateStrategy）。

## 2. 领域模型核心（`DOM/MiningDomain.java`，零框架依赖）

- **枚举**：EngineType{SELECTDB,MILVUS}、StorageType{BOS,OSS}、EmbeddingProviderType{QWEN3_VL_HTTP,OPENAI_COMPAT}、RerankerProviderType×3、RerankerInputMode{IMAGE_TEXT,TEXT_ONLY}、FusionMethod{WEIGHTED_RRF,MINMAX_WEIGHTED}、FulltextMatchMode{MATCH_ANY,MATCH_ALL,MATCH_PHRASE}、SearchChannel{IMAGE_VEC,TEXT_VEC,FULLTEXT_BM25}。
- **DomainException(code,message,details)**：全局错误码载体（HTTP 映射见 02 §4）。
- **FrameDocument**：统一检索命中文档（帧或 Clip 行共用）——docKey/frameTs/clipId/cameraView/frameId/frameOffsetMs/storageType/frameUri/vehicleId/city/clipUri/egoSpeed/hasTakeover/labeled/embeddingVer/tags/captionZh/scene(Map)/clipStartTs/clipEndTs。
- **ChannelHit**(channel,rank,rawScore,document) → **FusedResultItem**(docKey,finalRank,finalScore,fusedScore,rerankScore,rankDelta,document,channelScores) → **ChannelScoreDetail**(rank,rawScore,normalizedScore,contribution)。
- **SearchLatencyBreakdown**：imageEmbedMs/textEmbedMs/三路 recallMs/fusionMs/rerankMs/totalMs 八段延迟分解。
- **ScalarFilter**（18 字段）：startTime/endTime（帧 frame_ts）、clipId、cameraViews[]、cities[]、vehicleId、minSpeed/maxSpeed、hasTakeover、labeled、embeddingVer、tags[]、weather/lighting/roadType/extraScene(Map)、**clipStartTime/clipEndTime（clip_start_ts，分区裁剪，与帧时间语义不同不可合并）**；`withEmbeddingVerIfBlank` 用索引级 embedding_ver_filter 兜底。
- **FieldMapping**（24 字段）：物理列名映射，`defaultsFor(engineType)` 两套默认：

| 字段 | SELECTDB 默认 | MILVUS 默认 |
|---|---|---|
| idField | ""（无） | id |
| frameTsField | frame_ts | ""（无） |
| clipIdField / cameraViewField / frameIdField | clip_id / camera_view / frame_id | 同 |
| frameOffsetMsField / storageTypeField | frame_offset_ms / storage_type | "" |
| frameUriField | frame_uri | frame_uri |
| vehicleIdField / cityField / clipUriField | vehicle_id / city / clip_uri | vehicle_id / city / "" |
| egoSpeedField / hasTakeoverField / labeledField / embeddingVerField | ego_speed / has_takeover / labeled / embedding_ver | 同 |
| tagsField / tagsTextField | tags / tags_text | "" |
| captionZhField / sceneField | caption_zh / scene | caption_zh / "" |
| imageVecField / textVecField | image_vec / text_vec | image_vec / text_vec |
| bm25Field | caption_zh（全文直接打描述列） | caption_bm25（稀疏列） |
| clipStartTsField / clipEndTsField | clip_start_ts / clip_end_ts | "" |

索引级覆盖：`SearchApplicationService.parseFieldMapping`（L677）逐字段 orDefault 合并 JSON 与默认；Clip 索引覆盖 JSON 硬编码在 `BOOT/DefaultSelectDbBootstrap.CLIP_FIELD_MAPPING_JSON`：frameTsField=clip_start_ts、frameIdField=""、frameOffsetMsField=""、frameUriField=cover_frame_uri、imageVecField=""、textVecField=text_vec、captionZhField=caption_zh、tagsTextField=tags_text。

- **docKey 生成**（SelectDbVectorEngine.buildDocKey L250）：`clip_id|camera_view|frame_id` → 缺 frame_id 退化为 `clip_id|camera_view` → 缺 clip 退化为 id → frame_uri。融合去重与 A/B 重合率都以 docKey 为键。

## 3. SelectDB 向量宽表（检索数据面）

> 要求 SelectDB 26.x / Apache Doris 4.0+（ANN 索引 + BM25 score()）。DDL 模板：`S/selectdb_ad_mining_frame.sql`（表名 ad_mining_frame）、`S/selectdb_ad_mining_clip.sql`（表名 dwd_mining_clip_di）。**生产实际表名**：帧 `dwd_mining_clip_frame_di`、Clip `dwd_mining_clip_di`（`S/mining_pipeline.py` FRAME_TABLE/CLIP_TABLE 常量与受控初始化默认值）；帧表 DDL 模板与生产表结构同构（FieldMapping 注释「默认对齐 selectdb_ad_mining_frame.sql / dwd_mining_clip_frame_di」）。

### 3.1 帧表 dwd_mining_clip_frame_di（一行 = 一 clip 一相机一时间戳的一帧）

| 列组 | 列 | 类型/说明 |
|---|---|---|
| 主键排序 | frame_ts | DATETIME(3)，**按天 AUTO PARTITION 列** |
| | clip_id / camera_view / frame_id | VARCHAR(128/32/64)，DUPLICATE KEY(frame_ts, clip_id, camera_view, frame_id) |
| 帧定位 | frame_offset_ms | INT，相对 clip_start_ts 毫秒偏移（前端视频定位） |
| | storage_type / frame_uri | VARCHAR(8/1024)，`bos://bucket/.../data.tar#data/<frame_id>.jpg` 或 oss:// |
| Clip 冗余 | vehicle_id / clip_start_ts / clip_end_ts / city / clip_uri | 每帧冗余，避免检索大表 JOIN |
| 车端信号 | ego_speed | **DECIMAL(6,2)**（Doris FLOAT 不支持倒排索引） |
| | has_takeover / labeled | BOOLEAN（接管/急刹、已送标） |
| 版本 | embedding_ver | VARCHAR(32)，如 qwen3-vl-emb-8b-1024d |
| 文本 | tags | ARRAY\<STRING\> 精确标签（ARRAY_CONTAINS 过滤） |
| | tags_text | STRING，tags 空格拼接冗余列（中文细粒度分词） |
| | caption_zh | STRING，VLM 中文场景描述（BM25 主列） |
| | scene | VARIANT\<weather,lighting,road_type:STRING\>，新键直接写 JSON 不改表 |
| 向量 | image_vec / text_vec | **ARRAY\<FLOAT\> NOT NULL，1024 维**（Qwen3-VL-Embedding-8B 原生 4096 MRL 截断），写入前 L2 归一化，长度严格等于 ANN dim |

索引：
- 标量 INVERTED：frame_ts/clip_id/camera_view/vehicle_id/city/storage_type/ego_speed/has_takeover/labeled/embedding_ver/tags/scene（norms=false）——保证 ANN 前过滤不退化暴力扫描。
- 中文分词 INVERTED：tags_text（parser=chinese, parser_mode=fine_grained，搜「锥桶」命中「反光锥桶」）；caption_zh（parser=chinese, support_phrase=true）。
- ANN：image_vec/text_vec 各一，`index_type=hnsw, metric_type=inner_product, dim=1024, max_degree=32, ef_construction=100, quantizer=sq8`（内积+L2 归一化≡余弦；十亿级可切 ivf_on_disk+pq）。
- 分布：DISTRIBUTED BY HASH(clip_id) BUCKETS 16；replication_num 测试 1 / 生产 3。
- **DUPLICATE KEY 模型不支持 UPDATE**：一切改写都是 DELETE+INSERT（灌库脚本核心约束，见 06）。

### 3.2 Clip 表 dwd_mining_clip_di（一行 = 一 clip 一相机的整段行为）

- DUPLICATE KEY(clip_start_ts, clip_id, camera_view)；**AUTO PARTITION BY RANGE(date_trunc(clip_start_ts,'day'))**——对内召回 clipStartTime 必填就是为了分区裁剪。
- 特有列：duration_ms、frame_count（参与描述的时序帧数，约 15）、cover_frame_uri（中间帧封面）、caption_model（生成行为描述的 VLM，如 Qwen4-35B-A3B）、scene 多一个 ego_behavior 键。
- **只有 text_vec（1024 维 ANN，同参数），没有 image_vec** → 以图搜 Clip 物理走不通（InternalSemanticController 类注释）。
- tags_text/caption_zh 中文分词倒排（lower_case=true, support_phrase=true）。
- 命中后回查帧表补时序帧（fetchFramesByClips）。

### 3.3 POC 表 ad_mining_poc（`S/selectdb_ad_poc.sql`）

512 维验证表：id/clip_id/frame_id/camera_view/city/weather/lighting/road_type/ego_speed(FLOAT)/has_takeover/labeled/caption_zh/image_vec/text_vec；DUPLICATE KEY(id)，HASH(id) 8 桶；ANN dim=512。仅用于 `S/selectdb_ad_poc.py` 能力验证，非生产数据面。

## 4. Milvus POC 集合（`S/milvus_ad_poc.py`）

集合 ad_mining_poc（512 维，本地 19530）：
- 标量字段 INT64 id 主键 + VARCHAR clip_id/frame_id/camera_view/city/weather/lighting/road_type + FLOAT ego_speed + BOOL has_takeover/labeled（INVERTED 索引）。
- caption_zh VARCHAR(2048) enable_analyzer + analyzer_params={"type":"chinese"}；**BM25 Function**（caption_zh → caption_bm25 SPARSE_FLOAT_VECTOR，服务端自动稀疏化）。
- image_vec/text_vec FLOAT_VECTOR dim=512，HNSW metric=IP M=16 efConstruction=128。
- caption_bm25 SPARSE_INVERTED_INDEX metric=BM25（k1=1.2, b=0.75）。
- enable_dynamic_field=True；hybrid_search + RRFRanker(k=60) 三路融合验证。

后端 MilvusVectorEngine 对该 schema 的适配：bm25Field 默认 caption_bm25；weather/lighting/road_type 按顶层 dynamic 字段请求（outputFields L216）。

## 5. 灌库侧数据结构（Python）

- **index.parquet**（BOS 相机目录）：frame_id（或 sample_id）/ payload_offset / payload_length / parse_ok / effective_timestamp_ns —— tar 内帧定位索引，Java/Python 两侧都全内存解析（`INF/media/UnifiedMediaStorageAdapter.parseParquetIndex` L212、`S/mining_pipeline.index_map` L236）。
- **clip 编号解析**（`S/mining_pipeline.parse_clip` L184）：正则 `^clip_(.+)_(\d{8})_(\d{17})_(\d{17})(?:_label)?$` → (vehicle, start, end)，17 位时间戳前 14 位 yyyyMMddHHmmss + 后 3 位毫秒，东八区。
- **VLM 结构化输出**：帧级 {caption_zh, tags}（FRAME_RESPONSE_FORMAT json_schema strict）；Clip 级 {caption_zh, tags, scene{weather,lighting,road_type,ego_behavior}}（CLIP_RESPONSE_FORMAT）。
- **标注清单 items.parquet**（`S/ingest_annotation_items.py`）：storage_uri 列指向 clip 目录。
- **CSV 清单**（`S/ingest_clip_csv.py`）：列「Clip 编号」「Clip 路径」。