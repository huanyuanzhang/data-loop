# AGENT.md — pipeline-platform 知识库入口（AI Agent 必读）

> 本文件是其他 AI Agent 理解本项目的**唯一入口**。先读本文件，再按需跳转专题文档。
> 所有结论均基于真实代码勘探，引用路径可跳转验证。行号为勘探快照，定位以类名/方法名为准。

## 1. 项目一句话定位

**pipeline-platform 是自动驾驶数据闭环中的「流水线编排执行平台」**：把 Python/C++/Java 业务组件登记为「代码包 + entrypoint」，用 DAG 编排组件，统一负责触发（手动/定时/流式）、资源组（Ray 集群）准入与公平派发、Ray Jobs 提交、状态轮询、结果采集（BOS result.json）、fanOut 分片聚合，以及**可靠 MQ 结果通知**（item 级 `pipeline_item_finished` + 实例级 `pipeline_instance_finished`）。它是 adc-data-mining 自动打标链路的**下游执行引擎**：mining 发起 run，平台执行 clip-tagger 组件后逐 clip 回调 mining 结算。

- 服务名（Nacos）：`pipeline-platform`（`R/application.yml` spring.application.name）
- 包根：`com.deepway.pipelineplatform`
- 技术栈：Java 17 / Spring Boot 3.5.0 / Spring Cloud 2025.0.3 / Spring Cloud Alibaba 2025.0.0.0 / MyBatis-Plus + PostgreSQL（单数据源）/ RocketMQ（ACL 客户端）/ OpenFeign + Nacos / Java HttpClient 调 Ray Jobs API / BOS 对象存储
- HTTP 前缀：`/api/v1/**`（无 context-path；经网关暴露为 `{gw}/pipeline/api/v1/**`），端口 8080
- 双执行模式：**LEGACY**（Ray Jobs + fanOut 分片，默认）与 **ITEM_DAG**（每资源组一个 Head 常驻控制 Job，item 级 DAG，默认关闭需资源组显式托管）

## 2. 路径约定（全知识库通用）

项目根：`/Users/deepway/self-test/data-loop/pipeline-platform`

| 缩写 | 展开 |
|---|---|
| `APP` | `pipeline-platform-application/src/main/java/com/deepway/pipelineplatform/application` |
| `DOM` | `pipeline-platform-domain/src/main/java/com/deepway/pipelineplatform/domain` |
| `INF` | `pipeline-platform-infrastructure/src/main/java/com/deepway/pipelineplatform/infrastructure` |
| `ITF` | `pipeline-platform-interfaces/src/main/java/com/deepway/pipelineplatform/interfaces` |
| `BOOT` | `pipeline-platform-boot/src/main/java/com/deepway/pipelineplatform` |
| `CLI` | `pipeline-platform-client/src/main/java/com/deepway/pipelineplatform/client` |
| `AGT` | `pipeline-platform-agent/src/main/java/com/deepway/pipelineplatform/agent` |
| `COM` | `pipeline-platform-common/src/main/java/com/deepway/pipelineplatform/common` |
| `R` | `pipeline-platform-boot/src/main/resources` |
| `SQL` | `pipeline-platform-domain/src/main/resources/db` |

例：`APP/pipeline/execution/PipelineExecutionApplicationService.java` = 完整绝对路径拼接。

## 3. 文档导航（按需读取）

| 文档 | 内容 | 什么时候读 |
|---|---|---|
| [01-overview.md](01-overview.md) | 定位、技术栈版本、多模块结构、启动方式、前端冻结策略 | 初次接触项目 |
| [02-architecture.md](02-architecture.md) | DDD 分层、LEGACY/ITEM_DAG 双模式、Ray 执行架构、组件协议、认证 | 改代码前理解架构约束 |
| [03-data-model.md](03-data-model.md) | 23 个 MP 实体 + ITEM_DAG 30 表、状态机、ER 关系、SQL 脚本 | 涉及 DB/实体/状态字段 |
| [04-api.md](04-api.md) | REST 全清单、run 发起/查询/回调契约、client Feign 契约、鉴权豁免 | 对接接口/改 Controller |
| [05-business-flows.md](05-business-flows.md) | 6 条核心业务流方法级调用链 + 时序图 + 事务边界 | 理解/修改业务逻辑 |
| [06-data-flows.md](06-data-flows.md) | MQ 出入站、可靠投递 outbox、定时任务全表、BOS 文件去向 | 排查异步链路/数据去向 |
| [07-config-deploy.md](07-config-deploy.md) | 配置加载链、4 profile、docker-ray 镜像族、Ray/SDK 版本、部署形态 | 改配置/排障/部署 |
| [08-glossary.md](08-glossary.md) | 领域术语表（run/shard/fanOut/资源组/outbox/托管控制 Job…） | 遇到不懂的黑话 |

## 4. 模块地图（速查）

```
pipeline-platform/
├── pipeline-platform-common/          # 15 文件：ApiResponse/GlobalResponseWrapper/异常/RequestContext/AuditActor
├── pipeline-platform-client/          # 8 文件：对外 Feign 契约 jar（com.deepway:pipeline-platform-client:0.0.3-SNAPSHOT）
│   └── CLI/pipeline/                  # PipelineRunRemoteClient(2 POST)、ItemDagQueryRemoteClient(3 方法)、DTO
├── pipeline-platform-domain/          # 88 文件：聚合/仓储接口/枚举 + SQL/schema + SQL/migration（ITEM_DAG 安装脚本）
├── pipeline-platform-application/     # 181 文件：用例编排（核心执行服务 6007 行）、触发、通知、Agent 端口
│   └── APP/pipeline/execution/        # PipelineExecutionApplicationService、TaskStatusPoller、RayClusterDispatchScheduler…
├── pipeline-platform-agent/           # 36 文件：诊断/配置 Agent（LLM 工具循环、提案确认、执行预览）
├── pipeline-platform-infrastructure/  # 127 文件：MyBatis-Plus 仓储、RayJobsApiSubmitter、RocketMQ 适配、BOS、GitLab
├── pipeline-platform-interfaces/      # 47 文件：REST Controller + Request 模型 + OpenApiConfig
├── pipeline-platform-boot/            # 启动装配 + 配置 + 门户认证过滤器 + 仿真回灌内部接口；R/ 5 个 yaml
├── executor/                          # Python「pipeline-ray-executor」：ITEM_DAG Head 常驻控制程序（FastAPI）
├── sdk/python/                        # Python「pipeline-sdk」：业务组件 SDK（PipelineComponent/runner/item_dag mailbox）
├── frontend/                          # 【冻结】React 19 + Vite 7 + antd 6 + X6/G6 历史工作台；业务前端在独立 pipline-frontend 仓库
├── docker-ray-1.0.10/                 # ray-ros2 镜像：Ray 2.60.0 + pipeline-sdk 0.5.1
├── docker-ray-1.0.11/                 # + PCL/TBB/glog/Ceres 1.14（离线定位建图 SDK 原生依赖）
├── docker-ray-1.0.11-autolabel-cpu/   # + OpenCV C++/Protobuf/Boost（P2 自动打标 CPU 派生，不动 pip/Ray）
├── docker-clipkit/                    # clipkit 镜像
├── Dockerfile.cpu.x86_64 / Dockerfile.gpu / Dockerfile.sdk-update  # ray-ros2 基础镜像构建（历史）
├── deploy/                            # item-dag-local、replay（仿真回灌 K8s/PKI 模板）
├── docs/                              # 80+ 篇中文设计/变更文档；change-record.md 为最新权威
├── scripts/                           # restart-backend.sh、item-dag-first-install.sh、ray 冒烟/压测脚本
└── examples/python-sdk-components/    # 组件示例
```

## 5. 十条关键架构事实（改代码前必知）

1. **DDD 依赖方向**：`boot → interfaces → application → domain`，`boot → infrastructure → application/domain`；domain 不依赖 Spring/MyBatis/Ray/HTTP（`docs/architecture.md`、根 `pom.xml`）。内存仓储仅单测替身，**不支持 memory profile 启动**（`INF/persistence/memory/`、`BOOT/config/PostgresRequiredInitializer.java`）。
2. **run 发起是短事务**：`POST /api/v1/pipelines/{id}/runs/parameters` 持久化实例+PENDING 任务后立即返回 `instanceCode`，**不等待 Ray 提交**；后台每资源组周期派发（`APP/pipeline/execution/PipelineExecutionApplicationService.java` startGuarded/createInstance）。
3. **instanceCode 生成规则**：`"pipe_run_" + yyyyMMddHHmmssSSS`（系统时区，createInstance 内），即 mining 侧登记的 `pipeline_run_id`；实例数字 id 与编码均可作查询引用。
4. **每资源组一个独立派发线程**：`RayClusterDispatchScheduler` 按 enabled 的 ray_cluster 注册单线程 ScheduledThreadPoolExecutor（`RayClusterReadyWork`：发现→READY 准入→公平派发），组间游标互不约束；致命错误（VirtualMachineError）停组需 JVM 重启。
5. **状态轮询/结果收口/取消/对账不内联派发**：终态收口只写状态+入队通知，下游由后续组周期接续；禁止在轮询中同步全组派发（`docs/architecture.md` Ray 执行链路、`TaskStatusPoller`）。
6. **结果采集三级回退**：BOS `result.json`（≤20MB）→ Ray driver 日志尾部解析（≤10MB）→ TaskResultCollector；**Ray 已 SUCCEEDED 但采集失败不判任务失败**，记 warning（missingRayResult）。
7. **通知是事务性 outbox + 至少一次投递**：item/实例终态通知与业务收口**同事务**写入 `pipeline_notification_delivery`，`NotificationDeliveryScheduler`（5s，2 worker）后台投递，退避 10/30/60/300/600s、24h 窗口、租约 300s；渲染拒绝是永久失败不截断重发（`APP/rocketmq/NotificationDeliveryService.java`）。
8. **回调 mining 的报文是 `pipeline_item_finished`**（不是实例终态消息）：由组件 result.json 的 `outputs.item_results[]` 驱动，逐 clip 一条，含 `instance_code/inputs/outputs`；topic/tag 来自 `rocketmq_publish_target`（SYSTEM_ITEM_RESULT_NOTIFY 类型），tag 即 mining 消费的 `clip-tagger-callback`（`APP/pipeline/PipelineTaskItemResultApplicationService.java` buildItemNotificationBody）。
9. **两个 run POST 入口免平台 Token**：`LegacyPipelineRunMatcher` 精确豁免 `POST /api/v1/pipelines/{id}/runs` 与 `/runs/parameters`（兼容旧 Feign 二方包），安全完全依赖 Gateway 真实 Token 验证与网络边界；其余接口走门户认证（`BOOT/config/security/PortalAuthenticationFilter.java`，复用 ADC TokenAuthenticationFilter + OAuth2TokenCommonApi）。
10. **frontend/ 已冻结**：业务前端唯一维护入口是独立 `pipline-frontend` 仓库（AGENTS.md、`docs/frontend-maintenance-policy.md`）；本仓库只维护后端、Python SDK、executor、设计与运行工具。敏感连接配置由 Nacos/环境变量下发，但 4 个 profile yaml 的 NACOS AK/SK 缺省值含硬编码真实密钥（安全隐患，见 07 文档，知识库一律占位符）。

## 6. 核心领域概念速览（详见 08-glossary.md）

- **pipeline / definition**：流水线 + 版本化 DAG 定义（definition_json，DRAFT/PUBLISHED）；run 绑定定义版本快照。
- **instance（run）**：一次触发 = 一个 pipeline_instance，业务编码 instanceCode（pipe_run_*）。
- **task / shard**：DAG 节点 = task_instance；fanOut 分片把一批输入拆成 N 个 shard（N 个 Ray Job），父 task 聚合。
- **资源组**：ray_cluster 表一行 = 一个 Ray 集群/资源组（容量、优先级上限、allowedPipelines、托管配置）。
- **item**：批量执行中的单条业务输入（如一个 clip）；item_results 逐条入库并逐条 MQ 通知。
- **LEGACY / ITEM_DAG**：两套执行模式；ITEM_DAG 由平台自动托管 Head 常驻控制 Job（executor），item 级阶段推进。
- **outbox（NotificationDelivery）**：通知意图与业务同事务落库，后台至少一次投递。
- **trigger source**：RocketMQ 流式触发源（STREAM），消息落 pipeline_trigger_message 后定时派发成 run。

## 7. 与其他项目的关系（详见 ../CROSS-PROJECT-MAP.md）

- **上游调用方**：adc-data-mining 经 Feign `PipelineRunRemoteClient`（Nacos 服务发现）或 HTTP `POST {gw}/pipeline/api/v1/pipelines/{pipelineId}/runs/parameters` 发起打标 run；`parameters.tasks[]` 携带 clip/tagger 清单。
- **下游回调**：平台经 RocketMQ topic `adc_pipeline_*`（tag `clip-tagger-callback`，target 配置）逐 clip 发送 `pipeline_item_finished`，mining `PipelineCallbackConsumer` 消费结算（幂等键 pipelineRunId+clipNo+taggerId）。
- **门户/认证**：adc-portal 提供 OAuth2 token 校验（OAuth2TokenCommonApi Feign）与 Gateway `login-user` 身份头；`ItemDagQueryRemoteClient`（/api/v1/pipeline-queries）供门户只读查询 ITEM_DAG 进度。
- **known-pipelines 字典**：mining 侧 `tagger.platform.known-pipelines` 是**本地静态配置**（`adc-data-mining/adc-data-mining-server/src/main/resources/application.yml`），平台 `GET /api/v1/pipelines` 是 pipeline_id 权威来源，两者人工保持一致，无运行时同步接口。
- **执行运行时**：KubeRay 集群（ray-ros2 镜像族，Ray 2.60.0）；组件代码包/上下文/结果/日志存 BOS；节点指标走 VictoriaMetrics。