# 08 — 术语表（knn-search）

> 路径约定见 [AGENT.md](AGENT.md)。锚点为类/方法/常量名，行号可能漂移。

## 业务领域

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| clip | 一段连续采集片段（约 30 秒），编号 `clip_<车号>_<日期>_<起17位>_<止17位>[_label]`（60/66 字符） | `S/mining_pipeline.py` CLIP_NAME/parse_clip；`DOM/MiningDomain.java` FrameDocument.clipId |
| frame | clip 内某相机某时间戳的一帧；前广按 2 秒抽帧 | `S/ingest_front_wide_day.py` pick_every_two_seconds/INTERVAL_NS |
| front_wide / camera_view | 前向广角主摄（当前唯一灌库视角）；视角枚举 front_wide/front_tele/rear | mining_pipeline CAMERA_VIEW；selectdb_ad_mining_frame.sql 注释 |
| 整段驾驶行为描述 | VLM 基于时序多帧生成的 clip 级中文描述（五到六句，含 ego_behavior） | `S/ingest_clip_behavior.py` CLIP_PROMPT/describe_clip |
| caption_zh | VLM 生成的中文场景描述（帧级四到六句），BM25 主检索列 | `S/caption_front_wide.py` PROMPT；帧表 idx_caption_zh |
| tags / tags_text | 精确标签数组（ARRAY_CONTAINS 过滤）/ 空格拼接冗余列（细粒度分词） | 帧表 DDL；SelectDbQueryBuilder.appendScalarPredicates |
| scene | VARIANT 可扩展场景 JSON：weather/lighting/road_type（clip 多 ego_behavior） | 帧/Clip 表 DDL；MilvusExprBuilder.sceneField |
| ego_speed / has_takeover / labeled | 自车车速(km/h，DECIMAL 因 Doris FLOAT 不能建倒排) / 接管或急刹 / 已送标 | selectdb_ad_mining_frame.sql 第 3 组列 |
| 鬼探头 / 加塞 / 锥桶水马 / 防撞缓冲车 / 潮汐车道 | 智驾长尾场景黑话（检索目标语料） | milvus_ad_poc.py mock caption；docs/ad_data_mining_solution.md |
| 送标 | 召回样本下发人工标注（挖掘的业务终点） | docs/ad_data_mining_solution.md 漏斗第 5 步 |
| embedding_ver | 向量模型+维度版本锚（qwen3-vl-emb-8b-1024d），索引级过滤防混版本 | mining_pipeline EMBEDDING_VER；RetrievalIndexConfig.embeddingVerFilter；ScalarFilter.withEmbeddingVerIfBlank |

## 检索与算法

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| KNN / ANN | K 近邻 / 近似最近邻检索 | 项目名；帧表 USING ANN 索引 |
| 三路通道 | IMAGE_VEC（图向量）/ TEXT_VEC（文向量）/ FULLTEXT_BM25（中文分词） | MiningDomain.SearchChannel |
| 文搜图 / 图搜图 / 文搜 Clip | 三种检索用例 | SearchApplicationService.searchByText/searchByImage/searchClips |
| recallTopK / topK | 单路召回量（1~2000，默认 100）/ 最终返回量（默认 30 上限 500） | SearchStrategyConfig.validate；clampTopK |
| RRF / 加权 RRF | 倒数排名融合 `Σ w_norm/(k+rank)`，免疫分数量纲差异；k 默认 60 | FusionEngine.fuse；FusionMethod.WEIGHTED_RRF |
| MINMAX_WEIGHTED | 每路 Min-Max 归一到 [0,1] 后线性加权（与 RRF 对照） | FusionEngine.fuse minMaxByChannel |
| BM25 / MATCH_ANY/ALL/PHRASE | 全文相关性打分 / 中文分词匹配模式（任一词/全部词/短语） | SelectDbQueryBuilder.buildFulltextSearch；score() 回退逻辑 |
| Reranker / 精排 / fail-open | 跨模态重排模型（图文/纯文本）；失败降级为融合排序 | HttpRerankerClient；SearchStrategyConfig.rerankFailOpen；applyRerank |
| rankDelta | 精排后名次变化（正=上升） | FusedResultItem.rankDelta |
| docKey | 融合去重键 `clip_id|camera_view|frame_id`（退化链见 03） | SelectDbVectorEngine.buildDocKey |
| Overlap@K / Jaccard | A/B 两组 TopK 重合率（交集/min 数量）与交并比 | FusionEngine.computeOverlap |
| MRL | Matryoshka 表征学习，原生 4096 维可截断 64~4096（本项目截 1024） | docs/qwen3-vl-embedding-8b-api.md dimension 字段 |
| L2 归一化 / inner_product | 写入前归一化 → 内积等价余弦相似度 | mining_pipeline._validate_vector；ANN metric_type=inner_product |
| HNSW / SQ8 / ivf_on_disk / PQ | 图索引 / 8bit 标量量化 / 磁盘索引 / 乘积量化（十亿级备选） | 帧表 ANN PROPERTIES（max_degree=32, ef_construction=100, quantizer=sq8） |
| batch=1 同口径 | 编码必须单条发送（批量会改变向量值，实测差 0.0024），灌库与查询逐位一致 | backfill_text_vec.py embed_texts 注释；Qwen3VlEmbeddingClient List.of(item) |
| instruction / 引导语 | 检索任务指令，入库与查询两侧对称才有区分度 | mining_pipeline 三句常量；DefaultSelectDbBootstrap 注册值 |
| 占位向量 | 早期样例写入的 `[1,0,0,...]` 假 text_vec，待回填 | ingest_front_wide_sample.py；backfill_text_vec.PLACEHOLDER_LIKE |
| ScalarFilter / 标量预过滤 | 18 字段结构化过滤（时间/视角/城市/车速/tags/scene…），ANN 前过滤 | MiningDomain.ScalarFilter；appendScalarPredicates |
| 分区裁剪 | clip 表按 clip_start_ts 按天分区，查询必须带时间窗 | ClipTimeWindow；requireClipWindowSupport；InternalSemanticController clipStartTime 必填 |
| FieldMapping | 物理列名映射（24 字段，引擎默认+索引 JSON 覆盖） | MiningDomain.FieldMapping.defaultsFor；parseFieldMapping |
| 检索索引 / 策略 | 数据源+表+映射+模型+存储绑定体 / 通道权重融合精排参数集 | RetrievalIndexConfig；SearchStrategyConfig；V2 四预置 |

## 引擎与存储

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| SelectDB / Doris 4.x | 云数仓（MySQL 协议），ANN+中文 BM25 一体；要求 26.x/Doris≥4.0 | SelectDbVectorEngine；selectdb_ad_poc.sql 头注释 |
| DUPLICATE KEY | Doris 明细表模型：无唯一约束、**不支持 UPDATE**，改写=DELETE+INSERT | 帧/Clip 表 DDL；caption_front_wide.rewrite_row；backfill_text_vec 头注释 |
| AUTO PARTITION | 按 date_trunc(ts,'day') 自动按天分区 | 帧表 frame_ts / Clip 表 clip_start_ts |
| VARIANT | Doris 半结构化列类型，新键直接写 JSON 不改表 | scene 列；CAST(scene['key'] AS STRING) |
| Milvus 2.6 / RESTful v2 | 向量库；后端走 HTTP v2 零 gRPC 依赖 | MilvusVectorEngine.postJson；infra/milvus/docker-compose.yml |
| BM25 Function / caption_bm25 | Milvus 服务端把 caption_zh 自动转稀疏向量（SPARSE_INVERTED_INDEX） | milvus_ad_poc.py bm25_func；MilvusVectorEngine.searchFulltext |
| woodpecker | Milvus 2.6 内置 MQ（替代 pulsar/kafka） | docker-compose MQ_TYPE |
| BOS / OSS | 百度云 / 阿里云对象存储 | StorageType；UnifiedMediaStorageAdapter |
| data.tar + index.parquet | 帧打包 tar + 帧定位索引（frame_id→payload_offset/length）；Range GET 单帧直读 | readFromBos/parseParquetIndex；mining_pipeline.index_map/read_jpeg |
| clip_standardization | clip 标准化产物目录（多批次取最新数字批次） | ingest_front_wide_day.resolve_camera |
| NLB | 阿里云网络负载均衡，模型服务入口 `<NLB_HOST>:8000` | mining_pipeline.NLB_BASE；DefaultSelectDbBootstrap.DEFAULT_EMBEDDING_ENDPOINT |
| Qwen3-VL-Embedding-8B | 多模态编码模型（文/图/图文混合，4096 维 MRL） | Qwen3VlEmbeddingClient；docs/qwen3-vl-embedding-8b-api.md |
| Qwen4-35B-A3B | 生成中文描述的 VLM（vLLM，MoE 激活 3B） | mining_pipeline.CHAT_MODEL/CHAT_URL |
| json_schema 强约束 | vLLM response_format strict 结构化输出 | mining_pipeline.FRAME_RESPONSE_FORMAT/CLIP_RESPONSE_FORMAT |
| 否定清洗 / 白名单 | 删「无/没有/未发现」否定分句，但免杀「无人机/无保护左转/无云」等业务词 | drop_negative_clauses/has_negation/SAFE_WU_TERMS |
| 落库门禁 | 空 caption/JSON 残留/clip 空 scene 拒写 | validate_caption_output |
| 写库互斥锁 | fcntl.flock /tmp/knn_mining_write.lock 防并发双写 | mining_pipeline.acquire_write_lock |

## 平台与集成

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| DO 平台 | 公司部署平台（应用卡片/环境标识/构建机） | application.yml 注释；profile yaml 注释 |
| MSE / Nacos | 阿里云微服务引擎配置中心；Data ID=knn-search-<profile>.yaml | application-ali-adc-*.yaml |
| 受控初始化 | 启动自动登记数据源/模型/存储/双索引（先查后建+并发重试） | DefaultSelectDbBootstrap |
| 门户直连锁 | /api/search|media|config 强制门户 Bearer token；internal 自律头例外 | PortalTokenAuthFilter/PortalAuthConfiguration |
| X-Mining-User-Id | 用户身份头：token 核验后覆写；internal 无 Authorization 时自律声明 | PortalTokenAuthFilter.USER_ID_HEADER；RequestIdentities |
| 自律头 | 内网服务端调用自声明身份（不带 Authorization 即放行） | PortalTokenAuthFilter 类注释 |
| fail-closed | 核验服务不可达/未配地址 → 503 拒绝，不放行 | HttpPortalTokenVerifier.Unavailable；PortalAuthConfiguration |
| ConfigApiGuard | /api/config/** 总闸（Interceptor，晚于 Filter 执行），关闭回 403 | ConfigApiGuard.DenyAll |
| wujie | 微前端框架，门户嵌入 knn-search-fe | ../knn-search-fe 知识库；SpaWebConfiguration |
| ApiResponse 信封 | {success,code,message,data,timestamp,requestId} 统一响应 | ApiTypes.ApiResponse |
| SecretCipher / v1 密文 | AES-256-GCM，`v1:<iv>:<ct+tag>`，SHA-256 派生主密钥 | SecretCipher.encrypt/decrypt |
| has* 脱敏 | 配置出参只回 hasSecretKey/hasPassword/hasApiKey 布尔 | ConfigController.*View |
| 对内召回 | /api/internal/semantic/recall：固定索引、clip 维度、文本 only（图片字段预留） | InternalSemanticController |
| DtRangeResolver | adc-data-mining 侧时间窗解析器，ClipTimeWindow 与其口径对齐 | ClipTimeWindow.parse 注释 |
| Hexagonal / Ports | 六边形架构：应用层定义端口，基础设施实现 | Ports.java；VectorEngineRegistry/EmbeddingClientRegistry |
| SSOT | 灌库契约单一事实来源（常量/锁/读取/转义/解析/编码收口一处） | mining_pipeline.py 头注释 |