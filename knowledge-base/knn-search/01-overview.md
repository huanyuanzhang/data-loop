# 01 — 项目总览（knn-search）

> 路径约定见 [AGENT.md](AGENT.md)。

## 1. 定位

knn-search 是数据闭环的「多模态数据挖掘 / KNN 检索」项目，由三部分组成：

1. **后端服务**（`mining-platform/mining-platform-backend`，Spring Boot 3 + Maven 六模块）：文搜图 / 图搜图 / 文搜 Clip、A/B 对比、检索历史、帧图代理、基建配置中心、对内语义召回。
2. **灌库脚本**（`S/`，Python 3）：从 BOS 路采标准化产物抽帧 → VLM 生成中文描述/标签/场景 → Qwen3-VL-Embedding 编码 → 写 SelectDB 帧表与 Clip 表；含描述补写、占位向量回填、POC 验证。
3. **基础设施**（`infra/milvus/docker-compose.yml`）：Milvus 2.6 Standalone 本地验证环境。

根 `README.md` 明确：前端已拆分为独立仓库、DO 平台独立部署（`data-closed-loop/frontend/knn_search_fe`，本机同级 `../knn-search-fe`），本仓只保留后端与灌库脚本。

## 2. 技术栈与版本（`B/pom.xml`）

| 组件 | 版本 | 说明 |
|---|---|---|
| Java | 17 | `java.version=17`，本地需 JDK 17 |
| Spring Boot | 3.5.0 | spring-boot-starter-parent |
| Spring Cloud Alibaba | 2025.0.0.0 | 仅 nacos-config（`B/mining-boot/pom.xml` 注释：不引 nacos-discovery，门户按内网地址直连） |
| MyBatis | 3.0.4 | mybatis-spring-boot-starter，PG 元数据持久化 |
| PostgreSQL + Flyway | Boot 管理 | flyway-core + flyway-database-postgresql，V1~V3 迁移 |
| mysql-connector-j | 9.2.0 | SelectDB/Doris MySQL 协议 JDBC |
| HikariCP | Boot 管理 | 每 SelectDB 数据源独立连接池 |
| bce-java-sdk | 0.10.424 | 百度云 BOS（排除 hbase/log4j 等冲突依赖） |
| parquet-avro | 1.13.1 | index.parquet 解析（排除 hadoop 传递依赖后显式引 hadoop-common） |
| hadoop-common | 3.3.6 | Parquet 读取所需（大量 exclusion 防 jetty/jersey/log4j 冲突） |
| springdoc-openapi | 2.8.9 | Swagger UI `/swagger-ui.html` |
| Milvus | v2.6.27（infra） | 后端走 RESTful API v2（java.net.http.HttpClient），**零 gRPC/pymilvus 依赖** |
| Python 脚本 | 3（无 requirements.txt） | pymysql / requests / pyarrow / baidubce-python-sdk / python-dotenv / numpy（POC）；pymilvus（仅 Milvus POC） |

## 3. 目录结构

```
knn-search/
├── README.md
├── docs/
│   ├── ad_data_mining_solution.md      # 方案选型：检索漏斗/模型选型/向量库对比/避坑点
│   └── qwen3-vl-embedding-8b-api.md    # Embedding 在线服务接口契约（/embed /embed/base64 /embed/url）
├── infra/milvus/docker-compose.yml     # etcd v3.5.25 + minio + milvus v2.6.27（woodpecker MQ）
├── scripts/                            # 见 06-data-flows.md 逐脚本说明
│   ├── mining_pipeline.py              # 契约 SSOT（770 行）
│   ├── ingest_front_wide_day.py        # 按天灌帧（288 行）
│   ├── ingest_clip_csv.py              # 按 CSV 清单灌帧+Clip（165 行）
│   ├── ingest_annotation_items.py      # 按标注数据集 items.parquet 灌帧（190 行）
│   ├── ingest_front_wide_sample.py     # 单 clip 样例（192 行，占位 text_vec 来源）
│   ├── caption_front_wide.py           # 帧描述补写/重刷（382 行）
│   ├── ingest_clip_behavior.py         # Clip 行为描述灌库（384 行）
│   ├── backfill_text_vec.py            # 占位向量回填（397 行，默认 dry-run）
│   ├── selectdb_ad_poc.py / selectdb_ad_poc.sql       # SelectDB 512 维 POC
│   ├── milvus_ad_poc.py                # Milvus 2.6 POC（303 行）
│   ├── selectdb_ad_mining_frame.sql    # 帧宽表 DDL 模板（ad_mining_frame，113 行）
│   ├── selectdb_ad_mining_clip.sql     # Clip 宽表 DDL（dwd_mining_clip_di，86 行）
│   └── test_mining_pipeline.py         # 管线契约单元测试（130 行）
└── mining-platform/
    ├── README.md                       # 后端构建/启动/一键导入说明
    ├── .env.example                    # 本地环境变量模板（49 行）
    ├── .gitignore
    ├── scripts/bootstrap_local.sh      # REST 一键登记数据源/模型/存储/索引（98 行）
    └── mining-platform-backend/        # 52 个 Java 文件（main 37 + test 15）
        ├── pom.xml                     # 聚合 POM
        ├── mining-common/              # ApiTypes（ApiResponse/PageResult）
        ├── mining-domain/              # MiningDomain（400 行）+ FusionEngine（182 行）
        ├── mining-application/         # SearchApplicationService（1023 行）/ ConfigApplicationService（501 行）
        │                               # / FrameMediaService / Ports / VectorEngineRegistry / EmbeddingClientRegistry
        ├── mining-infrastructure/      # vector/（SelectDb、Milvus 引擎+构造器）model/（Embedding×2、Reranker）
        │                               # media/（UnifiedMediaStorageAdapter 403 行）crypto/（SecretCipher）
        │                               # persistence/（MyBatisMetadataRepository 478 行 + MiningSqlMapper + MiningRows）
        │                               # resources/mapper/MiningSqlMapper.xml
        ├── mining-interfaces/          # rest/ 13 个类：4 Controller + 鉴权链 6 + 异常/身份/时间窗 3
        └── mining-boot/                # MiningPlatformApplication / DefaultSelectDbBootstrap（438 行）
                                        # / SpaWebConfiguration；resources: application.yml + 3 profile
                                        # + db/migration/V1__init / V2__seed / V3__history_user_id
```

## 4. 启动 / 运行方式

### 4.1 后端本地启动（`mining-platform/README.md`）

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home
# 准备 PostgreSQL（默认 jdbc:postgresql://127.0.0.1:5432/mining_platform）
export POSTGRES_URL=jdbc:postgresql://127.0.0.1:5432/mining_platform
export POSTGRES_USERNAME=postgres
export POSTGRES_PASSWORD=postgres
export MINING_SECRET_KEY=<主密钥占位符>
cd mining-platform/mining-platform-backend
mvn -pl mining-boot spring-boot:run
```

- 启动后 Flyway 自动建 7 张表并预置 4 套融合策略（V2）。
- 默认端口 `18090`；Swagger `http://127.0.0.1:18090/swagger-ui.html`；actuator 暴露 health/info/prometheus。
- `DefaultSelectDbBootstrap` 受控初始化：读到 SELECTDB_HOST/USER（环境变量或工作区 `.env`）即自动登记数据源/模型/存储/两个索引，检索页开箱可搜（详见 07）。
- 本地调试台裸调 `/api/search/**` 需 `MINING_AUTH_ENABLED=false`（`mining-platform/.env.example` 默认即 false）。

### 4.2 测试

```bash
cd mining-platform/mining-platform-backend && mvn test     # JDK 17
python3 scripts/test_mining_pipeline.py                    # 灌库契约单测（unittest）
```

Java 测试覆盖：SearchApplicationServiceTest、FusionEngineTest、SelectDbQueryBuilderTest、MilvusExprBuilderTest、UnifiedMediaStorageAdapterTest、SecretCipherTest、MyBatisMetadataRepositoryHistoryTest、DefaultSelectDbBootstrapTest、SearchControllerTest、InternalSemanticControllerTest、PortalTokenAuthFilterTest、HttpPortalTokenVerifierTest、CachingPortalTokenVerifierTest、ConfigApiGuardTest、ClipTimeWindowTest。

### 4.3 一键导入已有基建配置

后端启动后执行 `mining-platform/scripts/bootstrap_local.sh`：读上层 `.env` 的 SELECTDB_*/BOS_* 凭据，经 REST 依次登记 Embedding 模型（qwen3-vl-emb-8b-1024d）→ BOS 存储（bos-prod）→ SelectDB 数据源（selectdb-main）→ 帧索引（selectdb-front-wide-qwen3）→ 本地 Milvus 数据源（milvus-local）。

### 4.4 Milvus 本地 infra

```bash
cd infra/milvus && docker compose up -d   # 19530(gRPC/REST) 9091(health) 9000/9001(minio)
python3 scripts/milvus_ad_poc.py          # 建 ad_mining_poc 集合并验证三种检索模式
```

### 4.5 灌库脚本（详见 06）

```bash
python scripts/ingest_front_wide_day.py --date 20261204          # 按天灌帧
python scripts/ingest_clip_behavior.py --workers 4               # Clip 行为描述
python scripts/caption_front_wide.py --bad-only                  # 坏描述重刷
python scripts/backfill_text_vec.py --limit 5                    # 占位向量回填（dry-run）
```

脚本从项目根 `.env`（dotenv）读 SELECTDB_*/BOS_*；BOS 凭据也可从环境变量注入。写库脚本默认持 `/tmp/knn_mining_write.lock` 进程互斥锁（`--no-lock` 可跳过）。

## 5. 运行形态

- **本地调试台**：后端 + 独立前端（knn-search-fe，vite 代理 /api → 18090），鉴权/配置闸可关。
- **DO 平台线上**：profile=dev / ali-adc-test / ali-adc-online，业务配置全在 MSE Nacos（Data ID `knn-search-<profile>.yaml`）；门户（adc-portal）wujie 嵌入前端页面，直连锁强制 token；对内召回供数据挖掘后端内网调用；`MINING_CONFIG_API_ENABLED=false` 关配置接口、`MINING_BOOTSTRAP_REQUIRE_STORAGE=true` 保证帧图可用（详见 07）。