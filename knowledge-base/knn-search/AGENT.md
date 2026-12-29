# AGENT.md — knn-search 知识库入口（AI Agent 必读）

> 本文件是其他 AI Agent 理解本项目的**唯一入口**。先读本文件，再按需跳转专题文档。
> 所有结论均基于真实代码勘探，引用路径可跳转验证。

## 1. 项目一句话定位

**knn-search 是自动驾驶数据闭环中的「多模态数据挖掘 / KNN 检索平台」后端**：对智驾路采帧（Frame）与整段驾驶片段（Clip）提供**文搜图、图搜图、文搜 Clip**三种语义检索（多路并行召回 + 加权 RRF / Min-Max 融合 + 可选 Reranker 精排），配套模型/策略 A/B 对比、检索历史、帧图代理预览（BOS data.tar + index.parquet 字节范围读 / OSS / HTTP），以及「向量数据源 / Embedding 与 Reranker 模型 / 检索索引 / 融合策略 / 对象存储」五类基建配置纳管；仓库另含 **Python 灌库脚本**（BOS 抽帧 → VLM 中文描述 → 向量编码 → SelectDB 入库）与 **Milvus 单机 infra**。

- Spring 应用名（= DO 应用名 = Nacos Data ID 前缀）：`knn-search`
- 包根：`com.deepway.mining`；默认端口 `18090`；Swagger `/swagger-ui.html`
- 技术栈：Java 17 / Spring Boot 3.5.0 / Maven 六模块 DDD（Hexagonal Ports）/ MyBatis 3.0.4 + PostgreSQL + Flyway / Spring Cloud Alibaba 2025.0.0.0（仅 nacos-config，无服务注册）/ 百度 BCE SDK（BOS）/ parquet-avro + hadoop-common（index.parquet 解析）/ mysql-connector-j（SelectDB MySQL 协议）
- 向量引擎：**SelectDB（Apache Doris 4.x，ANN + 中文 BM25）** 与 **Milvus 2.6（RESTful v2）** 双适配器可插拔
- 前端已拆分独立仓库 `../knn-search-fe`（React，见 `../knn-search-fe/` 知识库）；本仓只保留后端 + 灌库脚本（根 `README.md`）

## 2. 路径约定（全知识库通用）

项目根：`/Users/deepway/self-test/data-loop/knn-search`

| 缩写 | 展开 |
|---|---|
| `B` | `mining-platform/mining-platform-backend` |
| `APP` | `B/mining-application/src/main/java/com/deepway/mining/application` |
| `DOM` | `B/mining-domain/src/main/java/com/deepway/mining/domain` |
| `INF` | `B/mining-infrastructure/src/main/java/com/deepway/mining/infrastructure` |
| `REST` | `B/mining-interfaces/src/main/java/com/deepway/mining/interfaces/rest` |
| `BOOT` | `B/mining-boot/src/main/java/com/deepway/mining/boot` |
| `R` | `B/mining-boot/src/main/resources` |
| `S` | `scripts` |

例：`APP/SearchApplicationService.java` = 完整绝对路径拼接。行号以勘探时快照为准，可能随代码演进漂移，定位以类名/方法名为准。敏感值（云 NLB/MSE 地址、命名空间 ID、AK/SK）在文档中一律以 `<占位符>` 表示，真实值见对应源码/配置中心。

## 3. 文档导航（按需读取）

| 文档 | 内容 | 什么时候读 |
|---|---|---|
| [01-overview.md](01-overview.md) | 定位、技术栈版本、目录结构、启动/运行/测试方式 | 初次接触项目 |
| [02-architecture.md](02-architecture.md) | DDD 六模块 + 端口适配器、检索漏斗、双引擎、鉴权链、媒体代理 + mermaid | 改代码前理解架构约束 |
| [03-data-model.md](03-data-model.md) | PG 7 张元数据表、领域 record、FieldMapping、SelectDB 帧/Clip 表 schema（1024 维 ANN）、Milvus POC | 涉及 DB/实体/索引字段 |
| [04-api.md](04-api.md) | 39 个 HTTP 端点（search 6 / config 29 / media 1 / internal 3）+ CLI 脚本命令 + 函数入口 | 对接接口/改 Controller |
| [05-business-flows.md](05-business-flows.md) | 6 大核心流函数级调用链 + mermaid 时序图 | 理解/修改业务逻辑 |
| [06-data-flows.md](06-data-flows.md) | BOS 数据来源、灌库管线、embedding 口径契约、与 adc-data-mining/门户的关系 | 排查数据链路/向量一致性 |
| [07-config-deploy.md](07-config-deploy.md) | application.yml 全配置项、.env、Nacos profile、受控初始化、Milvus compose、DO 部署 | 改配置/排障/部署 |
| [08-glossary.md](08-glossary.md) | 领域术语表（clip/RRF/BM25/MRL/docKey/占位向量/门户直连锁…）带代码锚点 | 遇到不懂的黑话 |

## 4. 模块地图（速查）

```
knn-search/
├── README.md                  # 仓库说明：只保留后端与灌库脚本，前端已拆分
├── docs/                      # 2 篇：方案选型 ad_data_mining_solution.md + Qwen3-VL 接口契约
├── infra/milvus/docker-compose.yml   # Milvus v2.6.27 standalone + etcd + minio
├── S/                         # 11 个 Python 脚本 + 3 个 SQL DDL
│   ├── mining_pipeline.py     # 灌库契约单一事实来源（常量/锁/BOS读取/SQL转义/VLM解析/编码）
│   ├── ingest_front_wide_day.py / ingest_clip_csv.py / ingest_annotation_items.py  # 帧灌库三入口
│   ├── ingest_front_wide_sample.py   # 单 clip 样例（text_vec 占位向量的来源）
│   ├── caption_front_wide.py  # 帧描述补写/坏行重刷（DELETE+INSERT 保 image_vec）
│   ├── ingest_clip_behavior.py# Clip 行为描述 + text_vec 灌库
│   ├── backfill_text_vec.py   # 占位 text_vec 回填（默认 dry-run 出 SQL+备份）
│   ├── selectdb_ad_poc.py/.sql# SelectDB 512 维 POC 验证
│   ├── milvus_ad_poc.py       # Milvus 2.6 POC（BM25 Function + hybrid_search RRF）
│   ├── selectdb_ad_mining_frame.sql / selectdb_ad_mining_clip.sql  # 帧/Clip 宽表 DDL 模板
│   └── test_mining_pipeline.py# 管线契约单元测试
└── mining-platform/           # 后端主体（52 个 Java 文件）+ .env.example + scripts/bootstrap_local.sh
    └── B/                     # Maven 聚合 POM（spring-boot-starter-parent 3.5.0）
        ├── mining-common/     # ApiTypes：ApiResponse 信封 + PageResult
        ├── mining-domain/     # MiningDomain（全部领域 record/枚举）+ FusionEngine（纯计算）
        ├── mining-application/# SearchApplicationService(1023行) / ConfigApplicationService /
        │                      # FrameMediaService / Ports(端口定义) / 两个 Registry
        ├── mining-infrastructure/ # SelectDbVectorEngine / MilvusVectorEngine / 两个 QueryBuilder /
        │                      # Qwen3VlEmbeddingClient / OpenAiEmbeddingClient / HttpRerankerClient /
        │                      # UnifiedMediaStorageAdapter / SecretCipher / MyBatisMetadataRepository
        ├── mining-interfaces/ # SearchController / InternalSemanticController / MediaController /
        │                      # ConfigController / PortalTokenAuthFilter 鉴权链 / ApiExceptionHandler
        └── mining-boot/       # MiningPlatformApplication / DefaultSelectDbBootstrap(受控初始化) /
                               # SpaWebConfiguration / R: application.yml + 3 profile + Flyway V1~V3
```

## 5. 十条关键架构事实（改代码前必知）

1. **六边形架构，端口全在 `APP/Ports.java`**：VectorEnginePort / EmbeddingClientPort / RerankerClientPort / MediaStoragePort / MetadataRepository / SecretVault，实现全在 mining-infrastructure；扩展新引擎只需新增 Bean 进 Registry（`APP/VectorEngineRegistry.java`）。
2. **融合在应用层不在引擎层**：`DOM/FusionEngine.fuse` 加权 RRF（`w/(k+rank)`，权重按启用通道归一）或 Min-Max 加权；同 docKey 同通道只计最好名次防重复行刷分；Milvus POC 里的服务端 RRFRanker 只是验证，线上不走。
3. **SelectDB 检索 = JDBC MySQL 协议 + 每数据源独立 Hikari 池**（`INF/vector/SelectDbVectorEngine.poolFor`，池 key 含密码密文 hash，max 6）；ANN 用 `inner_product_approximate`，全文用 `MATCH_ANY/ALL/PHRASE + score()`，低版本无 score() 自动回退常量分（searchFulltext catch）。
4. **SQL 注入防线**：标识符白名单正则 `^[a-zA-Z_][a-zA-Z0-9_]{0,127}$`（SelectDbQueryBuilder.requireIdentifier），标量值全部 PreparedStatement 绑定；向量字面量校验有限浮点。Milvus 侧 MilvusExprBuilder 同样白名单 + 转义。
5. **Clip 检索双表联动**：clip 表（dwd_mining_clip_di）只有 text_vec 没有 image_vec → 对内召回第一阶段只支持文本；命中后按 (clip_id, camera_view) 回查帧表补时序帧（fetchFramesByClips），帧级 score 沿用 clip 融合分。
6. **分区裁剪是硬约束**：clip 表按 clip_start_ts 按天 AUTO PARTITION；对内 recall 强制 clipStartTime 必填，`REST/ClipTimeWindow.window` 纯日期展开整日、东八区字面量口径（与 adc-data-mining DtRangeResolver 一致，不做时区换算）；索引未映射 clip_start_ts 列时直接报错不静默丢条件（requireClipWindowSupport）。
7. **门户直连锁**：`REST/PortalTokenAuthFilter`（Servlet Filter order 0，挂 /api/search|media|internal|config/*）验 adc-portal Bearer token（GET /rpc-api/system/oauth2/token/check），成功覆写 X-Mining-User-Id 头；/api/internal/** 不带 Authorization 时自律头放行，带了就必须有效；核验不可达 503 fail-closed；`mining.auth.enabled=false` 整体不装配。ConfigApiGuard（Interceptor）是 /api/config/** 总闸，Filter 先于 Guard 执行。
8. **凭据全加密落库**：SecretCipher AES-256-GCM（`v1:<iv>:<ct>`，SHA-256 派生主密钥 MINING_SECRET_KEY）；配置 API 出参只回 hasSecretKey/hasPassword/hasApiKey 布尔，明文密文都不回传。
9. **受控初始化 DefaultSelectDbBootstrap**（ApplicationRunner @Order(0)）：按「Spring Environment（Nacos/环境变量/yml）< 上层 .env < 工作区 .env」合并取值，先查后建 selectdb-main / qwen3-vl-emb-8b-1024d / bos-default / 帧索引 / Clip 索引；多副本并发撞唯一键重试 3 趟；线上 require-storage=true 缺 BOS 凭据直接启动失败，不留「能搜无图」半残态。
10. **向量口径契约（灌库侧与查询侧必须逐位一致）**：Qwen3-VL-Embedding-8B 原生 4096 维 MRL 截断 1024 + L2 归一化；**batch=1 单条发送**（批量会改变向量值，实测最大差 0.0024，见 S/backfill_text_vec.py 注释）；instruction 两侧对称（灌库三句在 `S/mining_pipeline.py`；帧图/帧文查询句注册于 `BOOT/DefaultSelectDbBootstrap.java`，Clip 查询句在 `APP/SearchApplicationService.searchClips`）；embedding_ver=qwen3-vl-emb-8b-1024d 作为索引级过滤版本锚。

## 6. 核心领域概念速览（详见 08-glossary.md）

- **clip**：一段连续采集片段，编号 `clip_<车号>_<日期>_<起17位>_<止17位>[_label]`（60/66 字符），可解析出车辆与起止时间。
- **frame**：clip 内某相机某时间戳的一帧；前广 front_wide 按 2 秒抽帧入库。
- **docKey**：融合去重键 `clip_id|camera_view|frame_id`（clip 行退化为 `clip_id|camera_view`）。
- **检索索引（RetrievalIndexConfig）**：数据源 + 物理表 + 字段映射 JSON + 图/文 Embedding 模型 + 对象存储 + embedding_ver 过滤的绑定体；默认两个：`selectdb-front-wide-qwen3`（帧）/ `selectdb-front-wide-clip-qwen3`（Clip）。
- **策略（SearchStrategyConfig）**：三通道开关/权重 + recallTopK + 融合方法 + RRF k + 精排开关；V2 预置 4 套，全局至多一个 is_default。
- **三路通道**：IMAGE_VEC（图向量）/ TEXT_VEC（文向量）/ FULLTEXT_BM25（中文分词）。
- **占位向量**：早期样例脚本写入的 `[1,0,0,...]` 假 text_vec，由 backfill_text_vec.py 清替换。

## 7. 与其他项目的关系（详见 ../CROSS-PROJECT-MAP.md）

- **前端**：`knn-search-fe`（React，独立 DO 应用）消费 `/api/search/**`、`/api/config/**`、`/api/media/frame`；可 wujie 嵌入门户。
- **adc-portal**：OAuth2 token 核验 RPC（`/rpc-api/system/oauth2/token/check`，CommonResult code==0 → data.userId）；门户结果页批量 blob 取图走媒体代理（核验缓存 60s 防打爆门户）。
- **数据挖掘后端（adc-data-mining）**：`REST/InternalSemanticController` 注释声明供其内网调用 `/api/internal/semantic/recall`（固定索引、不暴露策略、按 X-Mining-User-Id 隔离历史）；时间窗口口径与其 DtRangeResolver 对齐。adc-data-mining 当前快照中未见直接调用代码（契约以本仓控制器为准）。
- **上游数据**：BOS `adc-data-process-prod` 的 clip_standardization 标准化产物（采集/管理链路产出）；标注数据集桶 `adc-data-asset-prod` 的 items.parquet。
- **模型服务**：Qwen3-VL-Embedding-8B 与 Qwen4-35B-A3B（vLLM）经阿里云 NLB `<NLB_HOST>:8000` 暴露（公司机器学习平台部署，接口契约见 `docs/qwen3-vl-embedding-8b-api.md`）。
- **数仓**：SelectDB `dwd_mining_clip_frame_di` / `dwd_mining_clip_di` 由本仓脚本灌库（非外部 ETL），与 adc-data-mining 读的数仓视图同库不同表。