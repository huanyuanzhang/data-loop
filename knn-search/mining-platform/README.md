# 多模态数据挖掘平台（后端仓库）

参照 `machine-learning-platform` 后端 DDD 六模块分层（Java 17 + Spring Boot 3.5 + MyBatis + PostgreSQL/Flyway）搭建，提供多向量数据源纳管、可配置 Embedding/Reranker 模型策略、文搜图多路混合检索（加权 RRF / Min-Max 归一化加权 + 可选 Reranker）、图搜图、A/B 对比评估及 BOS（含 `data.tar` + `index.parquet` 字节范围读）/ OSS 帧图预览代理。

## 模块结构

- `mining-platform-backend/mining-common`：统一响应信封 `ApiResponse<T>` 与分页模型
- `mining-platform-backend/mining-domain`：核心领域模型与 `FusionEngine`（加权 RRF / Min-Max 融合 / 重合率统计）
- `mining-platform-backend/mining-application`：用例服务与端口接口（`VectorEnginePort`、`EmbeddingClientPort`、`RerankerClientPort`、`MediaStoragePort`）
- `mining-platform-backend/mining-infrastructure`：MyBatis 持久化、`SecretCipher`、`SelectDbVectorEngine`、`MilvusVectorEngine`、`Qwen3VlEmbeddingClient`、`OpenAiEmbeddingClient`、`HttpRerankerClient`、`UnifiedMediaStorageAdapter`
- `mining-platform-backend/mining-interfaces`：REST Controller 与全局异常处理
- `mining-platform-backend/mining-boot`：启动入口、`application.yml` 与 Flyway SQL 迁移（`V1`、`V2`）

## 本地构建与测试

需使用 **JDK 17**：

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home
cd mining-platform-backend
mvn test
```

## 启动服务

准备 PostgreSQL 数据库（默认 `jdbc:postgresql://127.0.0.1:5432/mining_platform`），启动后 Flyway 会自动建表并初始化 4 套默认融合策略：

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home
export POSTGRES_URL=jdbc:postgresql://127.0.0.1:5432/mining_platform
export POSTGRES_USERNAME=postgres
export POSTGRES_PASSWORD=postgres
export MINING_SECRET_KEY=replace-with-your-master-key

cd mining-platform-backend
mvn -pl mining-boot spring-boot:run
```

默认监听端口：`18090`，OpenAPI 文档：`http://127.0.0.1:18090/swagger-ui.html`。

## 快速导入已有 SelectDB / Milvus / Qwen3-VL / BOS 配置

后端启动后，可执行 `scripts/bootstrap_local.sh`（自动读取上层 `.env` 中的 `SELECTDB_*`、`BOS_*` 凭据，通过 REST API 一键登记数据源、模型、存储与索引绑定）。
