# 07 — 配置与部署（knn-search）

> 路径约定见 [AGENT.md](AGENT.md)。敏感值一律 `<占位符>`，真实值见源码/配置中心。

## 1. 主配置 `R/application.yml`

### 1.1 Spring 基础

| 键 | 默认 | 说明 |
|---|---|---|
| server.port | ${SERVER_PORT:18090} | 服务端口 |
| server.shutdown | graceful | 优雅停机 |
| spring.application.name | **knn-search** | 与 DO 应用名一致；Nacos Data ID 按 `knn-search-<profile>.yaml` 拼，名字错就拉不到配置 |
| spring.cloud.nacos.config.enabled | false | 本地不接配置中心；仅 profile 引导文件开启 |
| spring.cloud.nacos.config.import-check.enabled | false | 关检查，否则引 starter 后本地启动报「No spring.config.import」 |
| spring.datasource.url/username/password | ${POSTGRES_URL:jdbc:postgresql://127.0.0.1:5432/mining_platform} / ${POSTGRES_USERNAME:postgres} / ${POSTGRES_PASSWORD:postgres} | PG 元数据库；Hikari max 10 |
| spring.flyway.enabled | ${MINING_FLYWAY_ENABLED:true} | locations classpath:db/migration；ignore-migration-patterns *:missing/*:future |
| spring.servlet.multipart | max-file-size 32MB / max-request-size 40MB | 图搜图上传 |
| mybatis.mapper-locations | classpath*:/mapper/**/*.xml | map-underscore-to-camel-case=false（Row 显式映射） |
| management.endpoints | health,info,prometheus | health probes enabled |
| springdoc.swagger-ui.path | /swagger-ui.html | |

### 1.2 mining.* 业务配置

| 键 | 环境变量:默认 | 说明 |
|---|---|---|
| mining.security.secret-key | MINING_SECRET_KEY:`mining-platform-dev-secret-change-me` | AES-256-GCM 主密钥（加密数据源密码/模型 API Key/存储 SecretKey）；**生产务必覆盖** |
| mining.search.executor-threads | MINING_SEARCH_EXECUTOR_THREADS:16 | 并行召回与 A/B 线程池（构造时 max(4, n)） |
| mining.search.max-top-k | MINING_SEARCH_MAX_TOP_K:500 | topK 上限（生效值 max(10, n)） |
| mining.search.default-top-k | MINING_SEARCH_DEFAULT_TOP_K:30 | 缺省 topK |
| mining.search.history-enabled | MINING_SEARCH_HISTORY_ENABLED:true | 历史落库开关 |
| mining.search.default-clip-index-code | MINING_SEARCH_DEFAULT_CLIP_INDEX_CODE:${MINING_INTERNAL_CLIP_INDEX_CODE:selectdb-front-wide-clip-qwen3} | 门户直连不传 indexCode 的回落（默认与对内同源，可独立改指向） |
| mining.search.default-frame-index-code | MINING_SEARCH_DEFAULT_FRAME_INDEX_CODE:${MINING_INTERNAL_FRAME_INDEX_CODE:selectdb-front-wide-qwen3} | 同上（帧） |
| mining.auth.enabled | MINING_AUTH_ENABLED:true | 门户直连锁总开关；false 时 Filter 不装配（本地调试台） |
| mining.auth.portal-base-url | MINING_AUTH_PORTAL_BASE_URL:（空） | adc-portal 地址；空且 enabled=true → 需 token 请求一律 503（fail-closed），不影响 internal 自律头 |
| mining.auth.token-check-path | MINING_AUTH_TOKEN_CHECK_PATH:/rpc-api/system/oauth2/token/check | 核验 RPC 路径 |
| mining.auth.verify-cache-seconds | MINING_AUTH_VERIFY_CACHE_SECONDS:60 | 核验结果进程内缓存（防门户结果页批量 blob 取图打爆门户） |
| mining.auth.check-timeout-seconds | MINING_AUTH_CHECK_TIMEOUT_SECONDS:5 | 核验超时 |
| mining.media.parquet-index-cache-size | MINING_MEDIA_PARQUET_CACHE_SIZE:256 | index.parquet LRU 条目数（每 camera 目录约 1 条，生效 max(16,n)） |
| mining.media.default-cache-seconds | MINING_MEDIA_CACHE_SECONDS:3600 | 帧图响应 Cache-Control max-age |
| mining.bootstrap.enabled | MINING_BOOTSTRAP_ENABLED:true | 受控初始化开关 |
| mining.bootstrap.require-storage | MINING_BOOTSTRAP_REQUIRE_STORAGE:false | 库里无可复用存储且缺 BOS 凭据时是否启动失败；**线上置 true** 防「能搜无图」半残上线 |
| mining.internal.clip-index-code | MINING_INTERNAL_CLIP_INDEX_CODE:selectdb-front-wide-clip-qwen3 | 对内召回固定 Clip 索引 |
| mining.internal.frame-index-code | MINING_INTERNAL_FRAME_INDEX_CODE:selectdb-front-wide-qwen3 | 对内召回固定帧索引（补帧） |
| mining.config-api.enabled | MINING_CONFIG_API_ENABLED:true | false → /api/config/** 一律 403（线上门户不需要配置页） |

## 2. 环境变量与 .env

- 模板：`mining-platform/.env.example`（POSTGRES_*、MINING_SECRET_KEY、SERVER_PORT、SELECTDB_*、MILVUS_*、QWEN3_VL_ENDPOINT、BOS_*、各 MINING_* 开关；本地 MINING_AUTH_ENABLED=false）。
- Python 脚本读**项目根** `.env`（dotenv，`S/mining_pipeline.py` L38-39）；后端受控初始化读**工作区及向上 6 层** `.env`（DefaultSelectDbBootstrap.mergedEnv）。仓库不含真实 .env（.gitignore）。
- BOS 凭据兜底：脚本 `load_bos_env` 在环境变量缺失时读 `CREDENTIALS` 指向的本机凭据文件（mining_pipeline L81，路径 `/Users/deepway_1/backup/clipkit/clipkit/demo/bos-credentials.toml`，**仓库外私有路径，换机需改**）。

### 2.1 受控初始化读取的键（`BOOT/DefaultSelectDbBootstrap.CONFIG_KEYS`）

SELECTDB_HOST / SELECTDB_PORT(默认 9030) / SELECTDB_DATABASE(默认 test) / SELECTDB_USER / SELECTDB_PASSWORD / SELECTDB_TABLE(默认 dwd_mining_clip_frame_di) / SELECTDB_CLIP_TABLE(默认 dwd_mining_clip_di) / QWEN3_VL_ENDPOINT / BOS_ENDPOINT / BOS_REGION / BOS_BUCKET / BOS_ACCESS_KEY_ID / BOS_SECRET_ACCESS_KEY / BOS_STORAGE_CODE(默认 bos-default)。

取值优先级：**进程环境变量/Nacos/yml（Spring Environment 合并视图）< 上层目录 .env < 工作区 .env**。线上镜像无 .env，全走 MSE 同名顶层键。

固定登记编码：数据源 selectdb-main、模型 qwen3-vl-emb-8b-1024d（1024 维/normalize/两句 instruction/timeout 60000）、存储 bos-default、帧索引 selectdb-front-wide-qwen3、Clip 索引 selectdb-front-wide-clip-qwen3；embeddingVerFilter=模型 code。

## 3. 多环境 profile（DO 平台 + MSE Nacos）

| profile | 引导文件 | MSE 命名空间 | Data ID |
|---|---|---|---|
| dev | `R/application-dev.yaml` | `<NS_DEV>`（cd8d3aee-…） | knn-search-dev.yaml |
| ali-adc-test | `R/application-ali-adc-test.yaml` | `<NS_TEST>`（96487482-…，沿用数据挖掘后端那套） | knn-search-ali-adc-test.yaml |
| ali-adc-online | `R/application-ali-adc-online.yaml` | `<NS_ONLINE>`（4d36d83d-…，取自 adc-data-mining 同 MSE 实例） | knn-search-ali-adc-online.yaml |

- Nacos server-addr：`<MSE_NACOS_ADDR>`（mse-…-nacos-ans.mse.aliyuncs.com:8848）；group DEFAULT_GROUP；file-extension yaml。
- **import 故意不加 optional:**：拉取异常（地址不可达/凭据错/超时）直接启动失败，不静默回落本地默认值（「起来了但全错」比红着不起来更难查）。
- 已知边界（online 注释）：Data ID 写错/内容为空只会 WARN 后以本地默认启动——**启动成功≠配置生效**，首启按三态日志判读并反验元数据库登记值。
- AK/SK：`${NACOS_ACCESS_KEY:}` / `${NACOS_SECRET_KEY:}` 只从环境变量注入，**绝不写默认值**（注释明确不抄 adc-data-mining 明文默认值进 git 的既有问题）。
- profile 由镜像构建烘进 `-Dspring.profiles.active`，值=DO 环境卡片「环境标识」，须与引导文件名逐字一致。
- 每个 profile 必须有引导文件：缺失则 nacos enabled 仍 false → 静默连 127.0.0.1 PG → CrashLoop 且无「配置没拉到」日志（dev 注释）。

## 4. 部署形态

### 4.1 DO 平台（线上）

- 后端一个 DO 应用（Java 17 镜像），前端 knn-search-fe 独立 DO 应用（nginx 静态托管）；门户 wujie 嵌入前端。
- 前端 dist 亦可由 `.APP_META/build.sh` 拷入后端 classpath:/static/ 一体托管（`BOOT/SpaWebConfiguration` 注释；**本仓快照无 .APP_META 目录**，以 DO 构建配置为准）。
- 线上建议开关：MINING_AUTH_ENABLED=true + MINING_AUTH_PORTAL_BASE_URL=<门户内网地址>；MINING_CONFIG_API_ENABLED=false；MINING_BOOTSTRAP_REQUIRE_STORAGE=true；MSE 显式配 QWEN3_VL_ENDPOINT（否则受控初始化静默用镜像内置公网 NLB 地址，仅 WARN——DefaultSelectDbBootstrap L188-195 注释）。
- 无服务注册发现（不引 nacos-discovery），门户/数据挖掘后端按内网地址直连。
- 本仓无 Dockerfile/k8s yaml（后端镜像由 DO 平台构建）；唯一容器编排在 infra/milvus。

### 4.2 Milvus 本地 infra（`infra/milvus/docker-compose.yml`）

| 服务 | 镜像 | 端口 | 说明 |
|---|---|---|---|
| etcd | quay.io/coreos/etcd:v3.5.25 | 2379（内部） | 元数据；auto-compaction revision/1000，quota 4GB |
| minio | milvusdb/minio:RELEASE.2024-12-18T13-15-44Z | 9000/9001 | 对象存储（minioadmin/minioadmin 本地默认） |
| standalone | milvusdb/milvus:v2.6.27 | 19530/9091 | MQ_TYPE=woodpecker；seccomp unconfined；healthz 9091 |

数据卷 `${DOCKER_VOLUME_DIRECTORY:-.}/volumes/{etcd,minio,milvus}`；网络名 milvus。

### 4.3 本地一键登记

`mining-platform/scripts/bootstrap_local.sh`（API_BASE 默认 http://127.0.0.1:18090/api，ENV_FILE 默认上层 .env）：
1. POST /config/embedding-models 注册 qwen3-vl-emb-8b-1024d（endpoint 硬编码 NLB `<NLB_HOST>:8000/qwen3-vl-embedding-8b`）。
2. 有 BOS_ACCESS_KEY_ID/SECRET → POST /config/storages 注册 bos-prod（bucket adc-data-process-prod，endpoint bj.bcebos.com）。
3. 有 SELECTDB_HOST/USER → POST /config/datasources 注册 selectdb-main。
4. POST /config/indexes 绑定 selectdb-front-wide-qwen3 → dwd_mining_clip_frame_di（embeddingVerFilter=qwen3-vl-emb-8b-1024d，可带 storageId）。
5. POST /config/datasources 注册 milvus-local（127.0.0.1:19530/default，失败忽略）。

> 与受控初始化功能重叠：bootstrap_local.sh 是手工 REST 版（多注册 bos-prod/milvus-local），DefaultSelectDbBootstrap 是启动自动版（多 Clip 索引与补绑存储）。

## 5. 安全注意

1. **主密钥默认占位值**：application.yml 默认 `mining-platform-dev-secret-change-me` 仅供本地；生产不覆盖则所有密文用公开默认密钥加密（SECRET_KEY_UNSET 只在完全留空时抛）。
2. **硬编码公网 NLB 端点**：DefaultSelectDbBootstrap.DEFAULT_EMBEDDING_ENDPOINT 与 bootstrap_local.sh、mining_pipeline.NLB_BASE、backfill_text_vec.BASE、ingest_front_wide_sample.EMBED_URL 均内置 `<NLB_HOST>` 地址；漏配 QWEN3_VL_ENDPOINT 会静默走公网（代码已加 WARN）。
3. **凭据不落日志**：配置 API 出参 has* 布尔脱敏；token 明文仅作进程内缓存 key（CachingPortalTokenVerifier 注释：不落日志不落库）；.env.example 全部空值/本地默认。
4. **SQL/表达式注入防线**：标识符白名单 + 参数绑定（SelectDbQueryBuilder）/转义（MilvusExprBuilder）；Python 侧 sql_quote 完整转义。
5. **写库互斥**：灌库脚本 fcntl 进程锁防 DUPLICATE KEY 并发双写；backfill 默认 dry-run + 备份 + --apply 显式授权。
6. **历史隐私**：对内历史强制 userId 隔离；他人记录同码 HISTORY_NOT_FOUND 防探测；userId ≤64 字符与列宽对齐。