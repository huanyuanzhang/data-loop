# 02 — 架构（pipeline-platform）

> 路径约定见 [AGENT.md](AGENT.md)。早期总体设计见项目 `docs/architecture.md`（部分 TODO 已落地，现状以 `docs/change-record.md` 与代码为准）。

## 1. DDD 分层架构

```mermaid
flowchart TB
    subgraph Java["Java 后端（单进程，端口 8080）"]
        Boot["boot<br/>启动装配/必需配置校验/门户认证/仿真内部接口"]
        Interfaces["interfaces<br/>REST Controller / Request / OpenAPI"]
        Agent["agent<br/>诊断/配置 Agent（LLM 工具循环/提案确认）"]
        Application["application<br/>ApplicationService / 执行编排 / 触发 / 通知 / Port"]
        Domain["domain<br/>聚合 / 仓储接口 / PipelineConfiguration 校验 / 状态词汇"]
        Infrastructure["infrastructure<br/>MyBatis-Plus / RayJobsApiSubmitter / RocketMQ / BOS / GitLab"]
        Common["common<br/>ApiResponse / 异常 / RequestContext / AuditActor"]
    end
    Boot --> Interfaces
    Boot --> Infrastructure
    Boot --> Agent
    Interfaces --> Application
    Agent --> Application
    Application --> Domain
    Infrastructure --> Application
    Infrastructure --> Domain
    Application --> Common
    Infrastructure --> Common
```

依赖方向（README.md、docs/architecture.md）：`boot → interfaces → application → domain`；`boot → infrastructure → application/domain`。**domain 不依赖 Spring/MyBatis/Ray/HTTP**；application 定义能力端口（`APP/ray/job/RayJobSubmitter.java`、`APP/rocketmq/RocketMqMessagePublisher.java`、`APP/storage/`、`APP/agent/`），infrastructure 实现。

### 各层职责与关键类

| 层 | 职责 | 关键类（锚点） |
|---|---|---|
| interfaces | REST 适配、参数校验、统一响应 | `ITF/rest/pipeline/PipelineController.java`（run 发起）、`PipelineInstanceController.java`（查询/重跑/强制收尾）、`ITF/rest/itemdag/PortalItemDagQueryController.java`（门户免 Token 查询） |
| application | 用例编排、事务边界、后台调度 | `APP/pipeline/execution/PipelineExecutionApplicationService.java`（6007 行：发起/派发/收口/聚合/通知）、`TaskStatusPoller.java`、`RayClusterDispatchScheduler.java`、`APP/rocketmq/NotificationDeliveryService.java`、`APP/trigger/PipelineTriggerApplicationService.java` |
| domain | 领域规则、状态词汇、仓储接口 | `DOM/model/pipeline/PipelineConfiguration.java`（DAG/配置校验）、`PipelineInstanceStates.java`（终态/非终态词汇）、`DOM/model/itemdag/ItemDagGraph.java`（ITEM_DAG 图编译）、`DOM/model/rocketmq/RocketMqPublishTarget.java` |
| infrastructure | 外部适配、持久化 | `INF/ray/RayJobsApiSubmitter.java`（Ray Jobs HTTP）、`INF/rocketmq/RocketMqMessagePublisherAdapter.java`（MQ 生产）、`INF/rocketmq/DynamicRocketMqConsumerManager.java`（触发消费）、`INF/persistence/mybatis/MyBatisPipelineInstanceRepository.java`、`INF/itemdag/ItemDagNotificationRelay.java` |
| boot | 装配、认证、配置校验 | `BOOT/config/security/PortalAuthenticationFilter.java`、`BOOT/config/RequiredEnvironmentConfiguration.java`、`BOOT/config/security/SimulationWorkflowController.java`（仿真回灌内部接口） |
| common | 横切 | `COM/web/GlobalResponseWrapper.java`（统一 envelope）、`COM/web/GlobalExceptionHandler.java`、`COM/web/RequestContextFilter.java` |

## 2. 双执行模式：LEGACY 与 ITEM_DAG

| 维度 | LEGACY（默认） | ITEM_DAG（资源组显式托管） |
|---|---|---|
| 执行单元 | task_instance（DAG 节点）+ fanOut shard（每 shard 一个 Ray Job） | item（单条业务输入）× stage（阶段），Head 常驻控制 Job 推进 |
| 调度 | 平台每资源组周期发现→READY 准入→公平派发→Ray Jobs 提交 | 平台托管控制 Job（executor）；业务阶段只访问集群内邮箱（mailbox），不回调 Java |
| 控制面 | 无独立控制 Job | 每资源组一个 Head 常驻控制 Job，平台自动创建/探活/恢复（`docs/item-dag-managed-controller.md`） |
| 结果 | result.json → item_results → pipeline_task_item_result | pipeline_item_result（outbox 标记 notification_enqueued）→ ItemDagNotificationRelay |
| 通知 | PipelineTaskItemResultApplicationService（收口同事务入队） | `INF/itemdag/ItemDagNotificationRelay.java`（3s 扫描入队，execution_mode=ITEM_DAG） |
| 存储 | pipeline_instance/task/shard 等 | pipeline_item_*（30 表）+ pipeline_managed_controller*（3 表） |
| 判定 | `ItemDagGraph.enabled(definition)`（definition JSON 含 itemDag） | 同左；ITEM_DAG 默认关闭，LEGACY/Batch 不依赖托管控制 Job（README） |

模式路由锚点：`APP/pipeline/execution/PipelineExecutionApplicationService.java` createInstance（itemDag 分支走 `itemDagEngine.initialize`，否则 `createTaskInstances`）。

## 3. Ray / Docker 执行架构（LEGACY 主链路）

```mermaid
flowchart LR
    subgraph Platform["平台后端"]
        API["PipelineController<br/>/runs/parameters"]
        Exec["PipelineExecutionApplicationService<br/>短事务建实例+PENDING任务"]
        Sched["RayClusterDispatchScheduler<br/>每资源组单线程周期(5s)"]
        Ready["RayClusterReadyWork<br/>发现→READY→公平派发"]
        Sub["RayJobsApiSubmitter<br/>POST /api/jobs/"]
        Poll["TaskStatusPoller(10s)<br/>状态查询8并发/收口4并发"]
        Outbox["NotificationDeliveryService<br/>outbox+后台投递(5s)"]
    end
    subgraph Storage["存储"]
        PG["PostgreSQL<br/>定义/实例/任务/通知"]
        BOS["BOS<br/>代码包zip/context.json/result.json/日志"]
    end
    subgraph Ray["KubeRay 集群（资源组）"]
        Head["Head<br/>Ray Jobs API/Dashboard"]
        Worker["Worker（ray-ros2 镜像）<br/>entrypoint: SDK runner→组件进程"]
        Ctrl["ITEM_DAG: Head 常驻控制 Job<br/>(pipeline-ray-executor)"]
    end
    API --> Exec --> PG
    Sched --> Ready --> Sub --> Head --> Worker
    Exec --> BOS
    Worker --> BOS
    Poll --> Head
    Poll --> BOS
    Poll --> PG
    Poll --> Outbox --> MQ["RocketMQ<br/>adc_pipeline_* : clip-tagger-callback"]
```

关键机制（锚点均在 `APP/pipeline/execution/`）：

1. **资源组 = ray_cluster 表一行**（`INF/persistence/mybatis/entity/RayClusterEntity.java`）：jobSubmitUrl、maxConcurrentJobs/maxPendingJobs、maxPlannedTaskCapacity（实例容量）、dispatchPriority 上限、allowedPipelines（jsonb 白名单）、failureThreshold/coolDownSeconds。`RayClusterResolver.resolve(definition)` 按定义 resourceGroupName/rayClusterCode 解析。
2. **每资源组独立派发线程**：`RayClusterDispatchScheduler.synchronizeClusters`（@Scheduled 5s）为每个 enabled 组注册单线程 ScheduledThreadPoolExecutor；`RayClusterReadyWork.run` 三段：实例发现（advancePendingTasks 依赖判断）→ shard 发现（markShardReadyForDispatch）→ dispatchReadyRayWorkForCluster。组间游标独立；VirtualMachineError 停组（fatalStoppedClusters，需 JVM 重启）。
3. **公平派发与准入**：`dispatchCluster` → `rebalanceFairReadyQueue`（公平候选+优先级老化 priority-aging-interval-minutes=1440）→ `rayClusterDispatchLock.withLock` 内 `RayClusterSubmitAdmissionService.evaluateSubmit`（容量检查）→ READY→RUNNING claim（`claimPendingForRaySubmit`）→ 提交。
4. **提交内容**（submitRecoverableRayWork）：entrypoint（SDK 标准入口或自定义命令）、runtime_env.working_dir=组件 zip URL（`workingDirLocation`）、env_vars 注入上下文 URL（RAY_CONTEXT_ENV）、metadata（pipelineInstanceId/taskInstanceId/contextUri/resultUri/shardIndex）。context.json 上传 BOS `task-runtime-contexts/pipeline-{id}/task-{id}/...`，result.json 预签名上传 URL（7 天）指向 `task-results/...`。
5. **Ray Jobs API**：`INF/ray/RayJobsApiSubmitter.java` submit/getStatus/getLogs/getLogsTail/stop/getSession；URL 归一强制 `/api/jobs/` 尾斜杠；TCP/HTTP 超时 `pipeline.execution.ray-connect-timeout-seconds=10`/`ray-submit-request-timeout-seconds=300`。
6. **状态轮询与收口**：`TaskStatusPoller.pollRunningTasks`（10s，游标分页，状态查询 8 并发/每集群 2，收口 4 并发，claim 租约 300s）；RUNNING 无 Ray ID 超 360s 判失败（failStaleUnsubmittedInstances）；`RayStatusReconcileScheduler`（60s，回看 72h）对账 Ray 已成功但平台未收口的任务。
7. **失败恢复**：`LegacyRayRecovery.java`（525 行）登记提交尝试/固定 submission ID/重放快照，响应未知沿原 ID 对账；孤立 Job 补偿停止。
8. **fanOut 分片**：submitFanOutTask 按 splitBy/batchSize 拆 shard；`aggregateFanOutTask`：全部 shard SUCCEEDED→父 SUCCEEDED，任一 FAILED→父 FAILED（aggregateLockedFanOut）。
9. **ITEM_DAG 托管控制**：平台经外部 Ray Jobs 地址启动 executor 控制 Job（--platform-id/--resource-group-id/--generation/--port/--ray-jobs-url），Head 内部地址访问 Ray；后台巡检 10s、租约 90s、失联 60s 尝试停止旧 Job 确认终态后重建（docs/item-dag-managed-controller.md）。executor 为 FastAPI 内部 HTTP（无 Token/TLS，内网/Ingress 保证），16 并发槽、12MB 请求上限（`executor/python/pipeline_ray_executor/app.py`）。

## 4. 组件协议（语言无关）

- 交付：`component.yaml`（entrypoint/inputs/outputs/resources defaults+limits/package includes）+ 代码 + contexts 样例 + run_local.sh（docs/architecture.md 组件包协议）。
- 运行时：平台生成 context.json（inputs/parameters/resources/artifacts/rayAttemptId），注入 `PIPELINE_CONTEXT_PATH`/`PIPELINE_OUTPUT_DIR`/`PIPELINE_TASK_INSTANCE_ID`；组件写 `${PIPELINE_OUTPUT_DIR}/result.json`（success/outputs/error/metrics）。**业务方不能直接更新平台状态**。
- Python SDK 标准入口：`sdk/python/pipeline_sdk/runner.py` run_component（加载 PipelineComponent 子类→resources(ctx)→run(ctx)→write_result；异常写 failure_result 退出码 1）；`secret_env.py` 敏感环境变量解密（公钥环/私钥 Secret 挂载，docs/secret-environment.md）。
- SDK 版本治理：`APP/payload/ExecutionSdkPolicy.java`（批准版本默认 0.5.1，节点级快照 legacyPayloadSdkVersion）；大输入外置 BOS payload（`APP/payload/LegacyPayloadService.java`，legacyPayloadProtocol=1，消息体上限 1MB，REFERENCE 格式）。
- 自定义 entrypoint 含 `{contextUri}/{resultUri}` 视为非标准入口（standardSdkEntry），敏感环境变量要求标准 SDK 入口（rejectSensitiveCustomEntry）。

## 5. Python 层职责

| 包 | 职责 | 锚点 |
|---|---|---|
| pipeline-sdk（sdk/python） | 业务组件运行时：上下文加载、结果写出、重试、payload 流式 JSON、密钥环境、item_dag mailbox/serve/cache/manifest | `sdk/python/pipeline_sdk/{runner,component,context,result,payload,retry,secret_env}.py`、`item_dag/` |
| pipeline-ray-executor（executor/python） | ITEM_DAG Head 常驻控制程序：FastAPI 内部 HTTP、RayAdapter 阶段 Job/Actor 管理、命令过期/租约 | `executor/python/pipeline_ray_executor/{app,worker}.py` |

两者同源码构建 wheel 发布不可变 Nexus 制品（`scripts/item-dag-push-local/build-wheels.sh`，executor/README.md）；业务 Job 只需 pipeline-sdk。

## 6. 前端层

- 本仓库 `frontend/`（冻结）：React 19 + Vite 7 + TS + antd 6；DAG 编辑用 @antv/x6/g6；页面域 `frontend/src/pages/{pipeline,components,ray,trigger,rocketmq,alert,environment,dashboard,agent,reports}`，API 层 `frontend/src/api/*.ts` 与后端 Controller 一一对应。
- 唯一业务前端：独立 `pipline-frontend` 仓库（AGENTS.md、docs/frontend-maintenance-policy.md）；`scripts/frontend_workspace.py resolve` 选择 worktree；独立前端不得运行时导入本仓库源码。
- 后端 `ITF/rest/SpaForwardController.java` 提供 SPA 转发（历史内嵌前端产物）。

## 7. 认证架构

```mermaid
flowchart LR
    FE["前端/调用方"] --> GW["Gateway（真实 Token 验证）"]
    GW -->|"login-user 头（编码身份）"| Filter["PortalAuthenticationFilter"]
    FE -->|"Bearer（兜底）"| Filter
    Filter -->|"OAuth2TokenCommonApi Feign"| Portal["adc-portal"]
    Filter -->|"豁免：2 个 run POST + 3 个 pipeline-queries"| Biz["业务 Controller"]
    Mining["adc-data-mining Feign/HTTP"] --> GW
```

- `BOOT/config/security/PortalAuthenticationFilter.java`：包装 ADC `TokenAuthenticationFilter`（协议适配，非第二套校验器）；优先 Gateway `login-user` 头，缺失时要求单一合法 Bearer；屏蔽伪造 x-user-id 等头。
- 豁免：`LegacyPipelineRunMatcher`（两个 run POST，标记 unverified-run，不建立身份）、`PortalQueryMatcher`（三个门户查询精确路径）；健康检查 GET 豁免。
- 仿真回灌：`SimulationWorkflowController`（/internal/v1/replay/api/v1/**）与 `ReplayServiceController`（/internal/v1/replay/**）走独立 TokenReview 认证链（ReplayWorkloadSecurity，K8s 工作负载令牌，docs/logsim-service-access.md、replay-rollout.md）。
- 审计：管理操作保存身份快照（AuditActor，docs/execution-audit-and-rerun.md）；Agent 操作按真实用户归属。