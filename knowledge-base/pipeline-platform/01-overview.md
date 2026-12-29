# 01 — 项目总览（pipeline-platform）

> 路径约定见 [AGENT.md](AGENT.md)。

## 1. 定位

pipeline-platform 是数据闭环的**流水线编排执行平台**（README.md：「基于 Spring Boot 3 和 JDK 17 的服务脚手架，采用 DDD 多模块组织代码」，现已演进为完整执行平台）：

- 业务方交付**组件代码包**（Python/C++/Java/Shell），平台登记组件与版本（entrypoint + 资源默认/上限）。
- 前端 DAG 设计器编排组件成流水线定义（版本化 JSON）。
- 触发方式（MANUAL 手动 / SCHEDULE 定时 / STREAM 流式 MQ）统一创建 `PipelineInstance`。
- 平台负责资源组准入、Ray Jobs 提交、状态轮询、结果采集、fanOut 分片聚合、重试/重跑/强制收尾、告警与可靠 MQ 通知。
- 对 adc-data-mining：接收打标 run 发起（`/runs/parameters`），执行 clip-tagger 组件，逐 clip 回调 `pipeline_item_finished`。

## 2. 技术栈与版本（根 `pom.xml`、各模块 pom、`R/application.yml`）

| 项 | 版本/说明 | 锚点 |
|---|---|---|
| Java | 17 | 根 `pom.xml` java.version |
| Spring Boot | 3.5.0（spring-boot-starter-parent + spring-boot-dependencies 双基线） | 根 `pom.xml` |
| Spring Cloud | 2025.0.3 | 根 `pom.xml` |
| Spring Cloud Alibaba | 2025.0.0.0（Nacos config/discovery） | 根 `pom.xml`、`pipeline-platform-boot/pom.xml` |
| 公司 BOM | com.deepway.adc:adc-dependencies:2026.06-SNAPSHOT（平台基线优先于 ADC BOM） | 根 `pom.xml` dependencyManagement |
| ORM | MyBatis-Plus（map-underscore-to-camel-case，JSONB TypeHandler） | `R/application.yml`、`INF/persistence/mybatis/typehandler/PostgresJsonbTypeHandler.java` |
| 数据库 | PostgreSQL（单数据源，Hikari 由 Boot 默认；连接串全部环境变量/Nacos 下发） | `R/application.yml` spring.datasource |
| MQ | RocketMQ（DefaultMQPushConsumer + AclClientRPCHook；生产端自封装适配器） | `INF/rocketmq/DynamicRocketMqConsumerManager.java`、`INF/rocketmq/RocketMqMessagePublisherAdapter.java` |
| RPC | OpenFeign + LoadBalancer（门户 token 校验、对外 client jar） | `BOOT/config/security/PortalTokenApi.java`、`CLI/` |
| Ray 调用 | Java 17 HttpClient 直连 Ray Jobs API（`/api/jobs/` 尾斜杠归一） | `INF/ray/RayJobsApiSubmitter.java` |
| 对象存储 | BOS（S3 兼容，预签名上传/下载 URL） | `INF/bos/`、`R/application.yml` pipeline.storage.bos |
| 节点指标 | VictoriaMetrics（全局一套地址，按 cluster_code 过滤） | `INF/ray/VictoriaMetricsRayNodeMetricsClient.java` |
| 认证 | adc-spring-boot-starter-security（ADC TokenAuthenticationFilter 协议适配） | `pipeline-platform-boot/pom.xml`、`BOOT/config/security/PortalAuthenticationFilter.java` |
| API 文档 | springdoc OpenAPI + Knife4j | `ITF/config/OpenApiConfig.java`、`BOOT/config/security/PortalApiDocumentationConfiguration.java` |
| Python SDK | pipeline-sdk（源码 `sdk/python/pyproject.toml` version 0.5.2；平台批准执行版本默认 0.5.1，`pipeline.execution.sdk-version`） | `sdk/python/pyproject.toml`、`R/application.yml` |
| Python 控制程序 | pipeline-ray-executor 0.5.2（FastAPI + uvicorn，依赖 pipeline-sdk==0.5.2） | `executor/python/pyproject.toml` |
| 前端（冻结） | React 19.2 / Vite 7.2 / TypeScript 5.9 / antd 6 / @antv/x6 3.1 + g6 5.0（DAG 编辑）/ react-router-dom 7 / axios | `frontend/package.json` |
| Ray 集群镜像 | ray-ros2 族：Ray 2.60.0 + pipeline-sdk 0.5.1（1.0.10 起）；根 Dockerfile 默认 ARG ray 2.55.1（历史基础构建） | `docker-ray-1.0.10/Dockerfile`、`Dockerfile.cpu.x86_64` |

## 3. 多模块结构

Maven 聚合（根 `pom.xml` modules，8 个）：

| 模块 | 源码量 | 职责 |
|---|---|---|
| pipeline-platform-common | 15 Java | 统一响应 `ApiResponse`/`GlobalResponseWrapper`、`PageResult`、全局异常、`RequestContext(Filter)`、`AuditActor`、业务异常、组件诊断日志 |
| pipeline-platform-client | 8 Java | **对外 Feign 契约 jar**（com.deepway:pipeline-platform-client:0.0.3-SNAPSHOT，独立 version）：`PipelineRunRemoteClient`、`ItemDagQueryRemoteClient`、请求/响应 record、`@EnablePipelinePlatformClients` |
| pipeline-platform-domain | 88 Java | 领域模型（pipeline/component/ray/rocketmq/trigger/alert/environment/itemdag）、仓储接口、`PipelineConfiguration` 校验、状态词汇；资源含 `SQL/schema/`（40+ 建表/索引脚本）与 `SQL/migration/`（14 个 V2026* 增量） |
| pipeline-platform-application | 181 Java | 用例编排：`PipelineApplicationService`、`PipelineExecutionApplicationService`（6007 行核心）、`TaskStatusPoller`、`RayClusterDispatchScheduler`、触发、通知投递、组件打包、payload 外置、Agent 端口 |
| pipeline-platform-agent | 36 Java | 诊断/配置 Agent：LLM 客户端（OpenAI 兼容）、工具注册/白名单、证据会话、提案确认（90s 租约）、执行预览/确认 REST |
| pipeline-platform-infrastructure | 127 Java | MyBatis-Plus 仓储实现（23 实体）、`RayJobsApiSubmitter`（842 行）、RocketMQ 生产/消费适配、BOS、GitLab 代码包、ITEM_DAG 存储/通知中继、Agent 查询、执行预览存储 |
| pipeline-platform-interfaces | 47 Java | REST Controller（pipeline/component/ray/rocketmq/trigger/alert/environment/dashboard/itemdag/health）、Request record、`SpaForwardController` |
| pipeline-platform-boot | 启动+配置（含测试 163 文件） | `PipelinePlatformApplication`、必需配置校验、Ray HTTP 超时、门户认证过滤器、仿真回灌内部接口、`R/` 配置 |

非 Maven 目录：

- `executor/`：Python 控制程序（ITEM_DAG Head 常驻控制 Job），`executor/python/pipeline_ray_executor/{app,worker}.py`；`executor/deploy/` K8s Ingress/Nacos 示例。
- `sdk/python/`：业务组件 SDK `pipeline_sdk/`（component/context/result/runner/payload/secret_env/retry/cli + item_dag mailbox/serve/cache）。
- `frontend/`：**冻结历史**（AGENTS.md：只允许维护冻结说明）；业务前端在独立 `pipline-frontend` 仓库，`PIPELINE_FRONTEND_DIR` 选择 worktree（`scripts/frontend_workspace.py`）。
- `docker-ray-1.0.10/`、`docker-ray-1.0.11/`、`docker-ray-1.0.11-autolabel-cpu/`、`docker-clipkit/`、根 `Dockerfile.cpu.x86_64`/`Dockerfile.gpu`/`Dockerfile.sdk-update`：Ray worker 镜像族（见 07）。
- `deploy/`：item-dag-local（本地阶段脚本）、item-dag-node-agent（历史节点代理说明）、replay（仿真回灌 K8s 身份/PKI 模板）。
- `docs/`：80+ 篇中文设计/修复/运行文档（顶层 84 篇）；**`docs/change-record.md` 是最新权威**（逐次变更记录），`docs/architecture.md` 为早期总体设计（部分 TODO 已实现，阅读时以 change-record 与代码为准）。
- `scripts/`：restart-backend/frontend/services.sh、item-dag-first-install.sh（DB 首次安装）、ray_submit_smoke_test.py、send_rocketmq_trigger_messages.py、test-suites/tests。
- `examples/python-sdk-components/`：组件示例。

## 4. 启动方式

```bash
# 本地自定义 profile（不自动加载 Nacos；需显式提供 PG/BOS/主密钥等必需配置）
SPRING_PROFILES_ACTIVE=local mvn -pl pipeline-platform-boot -am spring-boot:run

# 本地脚本（默认 profile ali-adc-test，端口 8080；先 mvn -DskipTests install）
./scripts/restart-backend.sh
SPRING_PROFILES_ACTIVE=default ./scripts/restart-backend.sh   # 纯本地库

# 合规线上
SPRING_PROFILES_ACTIVE=ali-wlcb-adc-online java -jar pipeline-platform-boot/target/*.jar

# 健康检查
curl http://localhost:8080/actuator/health
# Ray 冒烟
RAY_CLUSTER_KEYWORD=baidu python3 scripts/ray_submit_smoke_test.py
```

- 启动类：`BOOT/PipelinePlatformApplication.java`；打包用 boot 模块 spring-boot-maven-plugin，**生产要求干净构建 `mvn clean package`**（README：避免增量输出残留已删除迁移/类）。
- 启动前置校验：`BOOT/config/RequiredEnvironmentConfiguration.java` + `PostgresRequiredInitializer.java`（显式 profile、PG JDBC、32 字节主密钥、BOS 四件套、日志 bos-uri-prefix；错误只打印配置键不打印值）。详见 `docs/environment-configuration.md`。
- 测试：`mvn test`；运行全量测试前须核对隔离配置，避免无边界上下文加载远程服务（AGENTS.md）。
- 前端（独立仓库）：Vite 端口 5174（`docs/service-runbook.md`）；本仓库 `frontend/` 不再修改业务源码。

## 5. 工程约定（AGENTS.md）

- 重要变更用中文更新设计/接口/运行说明与 `docs/change-record.md`。
- 功能默认随部署生效；仅兼容性/分批放量/运维回退需求才加上线开关。
- 不自动提交、推送、部署或执行生产 DDL；DB 操作由用户在备份与预检后通过 `scripts/item-dag-first-install.sh` 执行。
- 共享状态/后台/外部副作用遵循 `pipeline-multi-node-safety`；SQL 与 Mapper 分页扫描遵循 `sql-lightweight-queries`（.codex/skills）。