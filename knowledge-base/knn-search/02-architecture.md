# 02 — 架构（knn-search）

> 路径约定见 [AGENT.md](AGENT.md)。

## 1. 总体架构：DDD 六模块 + 六边形端口适配器

参照公司 machine-learning-platform 后端分层（`mining-platform/README.md`）。依赖方向：boot → interfaces → application → domain ← infrastructure（infrastructure 实现 application 定义的端口）。

```mermaid
graph TB
    subgraph interfaces[mining-interfaces REST 层]
        SC[SearchController<br/>/api/search]
        IC[InternalSemanticController<br/>/api/internal/semantic]
        MC[MediaController<br/>/api/media]
        CC[ConfigController<br/>/api/config]
        AF[PortalTokenAuthFilter<br/>+ ConfigApiGuard]
        EH[ApiExceptionHandler]
    end
    subgraph application[mining-application 用例层]
        SAS[SearchApplicationService<br/>检索编排]
        CAS[ConfigApplicationService<br/>基建配置]
        FMS[FrameMediaService]
        VR[VectorEngineRegistry]
        ER[EmbeddingClientRegistry]
        P[Ports.java<br/>6 个端口接口]
    end
    subgraph domain[mining-domain 纯领域]
        MD[MiningDomain<br/>record/枚举/DomainException]
        FE[FusionEngine<br/>RRF/MinMax/Overlap]
    end
    subgraph infrastructure[mining-infrastructure 适配器]
        SDE[SelectDbVectorEngine<br/>JDBC+Hikari池]
        MVE[MilvusVectorEngine<br/>RESTful v2]
        QEC[Qwen3VlEmbeddingClient]
        OEC[OpenAiEmbeddingClient]
        HRC[HttpRerankerClient]
        UMS[UnifiedMediaStorageAdapter<br/>BOS/OSS/HTTP]
        SCph[SecretCipher<br/>AES-256-GCM]
        MMR[MyBatisMetadataRepository]
    end
    subgraph boot[mining-boot]
        APP[MiningPlatformApplication]
        DSB[DefaultSelectDbBootstrap<br/>受控初始化]
        SPA[SpaWebConfiguration]
        FW[Flyway V1~V3]
    end
    SC --> SAS
    IC --> SAS
    MC --> FMS
    CC --> CAS
    AF -.先于.-> CC
    SAS --> VR & ER & FE & P
    CAS --> P
    FMS --> P
    VR --> SDE & MVE
    ER --> QEC & OEC
    P -.实现.-> SDE & MVE & QEC & OEC & HRC & UMS & SCph & MMR
    MMR --> PG[(PostgreSQL<br/>mining_* 7表)]
    SDE --> SD[(SelectDB/Doris<br/>dwd_mining_*)]
    MVE --> MV[(Milvus 2.6)]
    QEC --> EMB[Qwen3-VL-Embedding-8B<br/>NLB HTTP]
    HRC --> RRK[Reranker 服务]
    UMS --> BOS[(BOS/OSS 帧图)]
    DSB --> CAS
```

| 模块 | 职责 | 关键文件 |
|---|---|---|
| mining-common | 统一响应信封 `ApiResponse<T>`（success/code/message/data/timestamp/requestId）+ `PageResult`（pageSize 归一到 10/20/50/100） | `B/mining-common/src/main/java/com/deepway/mining/common/ApiTypes.java` |
| mining-domain | 零框架依赖领域模型 + 融合算法 | `DOM/MiningDomain.java`、`DOM/FusionEngine.java` |
| mining-application | 用例编排 + 端口定义 + 引擎/模型注册表 | `APP/SearchApplicationService.java`、`APP/ConfigApplicationService.java`、`APP/Ports.java`、`APP/FrameMediaService.java` |
| mining-infrastructure | 全部外部系统适配器 | `INF/vector/`、`INF/model/`、`INF/media/`、`INF/crypto/`、`INF/persistence/` |
| mining-interfaces | REST + 鉴权 + 全局异常 | `REST/` 13 类 |
| mining-boot | 启动、配置、Flyway、受控初始化、SPA 托管 | `BOOT/`、`R/` |

## 2. 检索漏斗（在线查询侧）

```mermaid
graph LR
    Q[查询: 文本/图片/帧URI] --> E[Embedding 推理<br/>Qwen3-VL / OpenAI兼容]
    E --> R1[IMAGE_VEC 通道<br/>image_vec ANN]
    E --> R2[TEXT_VEC 通道<br/>text_vec ANN]
    Q --> R3[FULLTEXT_BM25 通道<br/>中文分词 MATCH_*]
    F[ScalarFilter 标量预过滤<br/>时间/视角/城市/车速/tags/scene] --> R1 & R2 & R3
    R1 & R2 & R3 --> FU[FusionEngine.fuse<br/>加权RRF / MinMax加权]
    FU --> RK{rerankEnabled?}
    RK -- 是 --> RR[Reranker 精排<br/>图文/纯文本, fail-open可降级]
    RK -- 否 --> OUT[TopK 结果 + 通道分明细 + 延迟分解]
    RR --> OUT
    OUT --> H[(mining_search_history<br/>按 userId 隔离)]
```

- **并行召回**：`APP/SearchApplicationService` 构造 `Executors.newFixedThreadPool(max(4, mining.search.executor-threads))`（默认 16），三路 `CompletableFuture.supplyAsync` 并行；`unwrap` 把 CompletionException 还原为 DomainException（任一通道失败整体报错，不做降级查库）。
- **召回量**：`recallTopK = max(topK, strategy.recallTopK())`；topK 经 `clampTopK` 收敛到 [1, max-top-k=500]，默认 30。
- **融合**：`DOM/FusionEngine.fuse`（L43）——权重按「实际有结果的启用通道」归一；RRF 贡献 `w_norm × 1/(rrfK+rank)`；MinMax 贡献 `w_norm × (raw-min)/(max-min)`；同 docKey 同通道只保留首次（最好名次）；排序 fusedScore desc → bestRank asc → docKey。
- **精排**：`applyRerank`（L586）——IMAGE_TEXT 模式经媒体代理取 512px 缩略图转 base64；按 rerank 分重排，记录 rankDelta（正=名次上升）；失败且 `rerankFailOpen=true` 降级为融合排序并加 warning，否则抛 RERANKER_API_ERROR。
- **图搜图单路**：`searchByImage` 只走 IMAGE_VEC，融合后把原始相似度回填为展示主分值（L316-325 注释：更符合直觉）。
- **文搜 Clip**：`searchClips`（L349）双路（TEXT_VEC + FULLTEXT，图向量强制关闭），命中后 `fetchFramesByClips` 补时序帧；补帧失败仅 warning「仅展示封面帧」。

## 3. 双向量引擎适配器

| | SelectDB（`INF/vector/SelectDbVectorEngine.java`） | Milvus（`INF/vector/MilvusVectorEngine.java`） |
|---|---|---|
| 协议 | MySQL JDBC（mysql-connector-j），每数据源独立 Hikari 池（poolFor L310，max 6/min 1，key 含密码密文 hash） | RESTful API v2（java.net.http.HttpClient，零 gRPC 冲突），`/v2/vectordb/entities/search`、`/v2/vectordb/collections/list` |
| 稠密检索 | `inner_product_approximate(vec, '[...]') AS _score ORDER BY _score DESC LIMIT ?`（SelectDbQueryBuilder.buildDenseSearch L53） | annsField=image_vec/text_vec，data=[queryVector]，filter=MilvusExprBuilder 表达式 |
| 全文检索 | `MATCH_ANY/MATCH_ALL/MATCH_PHRASE ?` + `score()` BM25；异常消息含 "score" 时回退 `1.0 AS _score`（searchFulltext L109 catch） | annsField=caption_bm25（BM25 Function 服务端稀疏化），data=[queryText] |
| 标量过滤 | PreparedStatement 参数绑定；ARRAY_CONTAINS(tags)；VARIANT `CAST(scene['key'] AS STRING)=?`；clip_start_ts 闭区间分区裁剪 | 布尔表达式 `field == "value"` / `in [...]`，字符串转义；scene 支持顶层字段或 JSON 下标 |
| 补帧 | fetchFramesByClips（L138）：clip_id IN + camera_view IN，ORDER BY clip_id/frame_ts/frame_offset_ms，内存按 compositeKey 分组过滤 | 未实现（Port default 返回空 Map） |
| 鉴权 | username + SecretVault.decrypt(passwordCipher) | Authorization: Bearer `user:password`（buildAuthToken L243） |
| 超时 | ps.setQueryTimeout(30)，socketTimeout=30000 | HttpRequest.timeout 30s，connect 10s |
| 行映射 | mapRow（L219）读 `_` 前缀别名 → FrameDocument；docKey=clip|camera|frame 退化链（buildDocKey L250） | parseHits（L170）distance→rawScore，dynamic field 兼容 weather/lighting/road_type |

**可插拔**：`APP/VectorEngineRegistry` / `APP/EmbeddingClientRegistry` 收集所有 Port Bean 按枚举分发；新增 Qdrant/OpenSearch/LanceDB 只需新增 Bean（Registry 注释）。Embedding 双协议：QWEN3_VL_HTTP（`INF/model/Qwen3VlEmbeddingClient.java`，503 冷启动退避重试 4 次、维度校验、endpoint 路由 resolveEndpoint L154：纯文本必须 /embed）与 OPENAI_COMPAT（`INF/model/OpenAiEmbeddingClient.java`，/v1/embeddings，instruction 拼 `Instruct:...\nQuery:...`，客户端 L2 归一化）。Reranker 三协议统一在 `INF/model/HttpRerankerClient.java`（QWEN3_VL_RERANKER documents / COHERE_COMPAT 字符串 documents / CUSTOM_HTTP candidates；解析 results[].relevance_score|score 或 scores[]）。

## 4. 鉴权与接口闸（执行顺序）

```mermaid
graph LR
    REQ[请求] --> F[PortalTokenAuthFilter<br/>Servlet Filter order=0<br/>挂 /api/search|media|internal|config/*]
    F -- mining.auth.enabled=false --> SKIP[不装配, 裸接口]
    F -- internal 且无 Authorization --> PASS[自律头 X-Mining-User-Id 原样放行]
    F -- 有 Bearer --> V[CachingPortalTokenVerifier<br/>TTL 60s, max 10000]
    V --> HV[HttpPortalTokenVerifier<br/>GET portal/rpc-api/system/oauth2/token/check]
    HV -- code==0 --> OV[覆写 X-Mining-User-Id=userId 放行]
    HV -- 非200/IO异常 --> U503[503 AUTH_SERVICE_UNAVAILABLE]
    HV -- code!=0 --> U401[401 UNAUTHORIZED]
    F -- 无 token 非 internal --> U401
    OV --> G[ConfigApiGuard Interceptor<br/>mining.config-api.enabled=false → /api/config/** 403]
    PASS --> G
    G --> C[Controller]
```

- 装配：`REST/PortalAuthConfiguration`（@ConditionalOnProperty mining.auth.enabled，matchIfMissing=true）；portal-base-url 为空时 verifier 恒抛 Unavailable（fail-closed 503），不停服——保对内召回可用。
- 身份口径：`REST/RequestIdentities.validatedUserId` 空白→null、>64 字符→400（与 mining_search_history.user_id VARCHAR(64) 对齐，防历史静默丢失）。
- 对内历史一律按人隔离（requireUserId：参数优先其次请求头，缺失 400）；他人记录详情回 HISTORY_NOT_FOUND（与不存在同码，防探测）。
- 全局异常：`REST/ApiExceptionHandler` 按 DomainException.code 映射 HTTP（*_NOT_FOUND→404；EMBEDDING_MODEL_LOADING/SECRET_KEY_UNSET→503；VECTOR_ENGINE_ERROR/EMBEDDING_API_ERROR/RERANKER_API_ERROR/MEDIA_READ_ERROR→502；INVALID_*/CODE_EXISTS/DISABLED→400；其余→409）。

## 5. 媒体代理（帧图预览）

`REST/MediaController` GET /api/media/frame → `APP/FrameMediaService.readFrame`（storageCode 优先，其次 indexCode→索引绑定存储）→ `INF/media/UnifiedMediaStorageAdapter.readFrame`（L93）四路：

1. **BOS tar 偏移直读**：`bos://<bucket>/<prefix>/data.tar#data/<frame_id>.jpg` → 同目录 index.parquet（AvroParquetReader 内存解析 frame_id→payload_offset/length，LRU 缓存默认 256 条）→ BOS Range GET 单帧 JPEG。
2. **BOS 独立对象**：bce-java-sdk BosClient.getObject。
3. **OSS 独立对象**：自实现 OSS V1 HMAC-SHA1 签名（signOssRequest L280，零 SDK 依赖冲突）。
4. **HTTP(S) 直读**。

可选 width 缩放（ImageIO 双三次插值 → JPEG，resizeImage L326）；响应 Cache-Control public max-age=3600。图搜图取已有帧（1024px）与精排缩略图（512px）复用同一适配器。

## 6. 元数据与凭据

- PG 7 表（Flyway V1~V3，见 03）；`INF/persistence/MyBatisMetadataRepository` 实现 MetadataRepository 端口，Row↔领域 record 双向映射；SQL 在 `B/mining-infrastructure/src/main/resources/mapper/MiningSqlMapper.xml`。
- `INF/crypto/SecretCipher`：AES-256-GCM，密文 `v1:<base64url(iv)>:<base64url(ct+tag)>`，主密钥 SHA-256(MINING_SECRET_KEY)；未配置抛 SECRET_KEY_UNSET。
- 配置 API 出参脱敏：StorageView/DatasourceView/EmbeddingModelView/RerankerModelView 只回 has* 布尔（`REST/ConfigController` L195-263）。

## 7. 启动期架构

- `BOOT/MiningPlatformApplication`：@SpringBootApplication(scanBasePackages="com.deepway.mining") + @MapperScan("com.deepway.mining.infrastructure.persistence")。
- `BOOT/DefaultSelectDbBootstrap`（ApplicationRunner @Order(0)）：受控初始化五件套 + 并发登记重试（详见 05 流附录/07）。
- `BOOT/SpaWebConfiguration`：classpath:/static/ 托管前端 dist（DO 构建时 .APP_META/build.sh 拷入，本仓快照无该脚本）；非 api/actuator、无扩展名路径回落 index.html。
- 优雅停机：server.shutdown=graceful；SearchApplicationService/SelectDbVectorEngine 实现 DisposableBean 关线程池/连接池。