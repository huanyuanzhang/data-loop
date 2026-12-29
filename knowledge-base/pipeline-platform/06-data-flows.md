# 06 — 数据流（pipeline-platform）

> 路径约定见 [AGENT.md](AGENT.md)。本文覆盖：MQ 出入站、可靠投递 outbox、定时任务全表、BOS 文件去向、外部数据源。

## 1. MQ 出站（三类消息，统一经 RocketMqPublishTarget）

生产适配：`INF/rocketmq/RocketMqMessagePublisherAdapter.java`（实现 `APP/rocketmq/RocketMqMessagePublisher.java` 端口）；目标配置 `rocketmq_publish_target`（nameServer/topic/tag/producerGroup/AK-SK 密文/超时/interruptOnFailure）；发送审计 `rocketmq_publish_message`（`APP/rocketmq/RocketMqPublishMessageApplicationService.java` recordSuccess/recordFailure/recordDeliveryAttempt）。

| 消息 | event_type | 触发点 | 目标类型 | 投递方式 |
|---|---|---|---|---|
| DAG MQ 编排节点 | 自定义 bodyTemplate 渲染 | `PEAS.executeRocketMqPublishTask`（L2963，节点 type=rocketmq-publish） | NORMAL_PUBLISH | **同步直发**（任务内 publish+审计；失败按 interruptOnFailure 决定任务 FAILED/继续） |
| 实例终态通知 | pipeline_instance_finished | 实例终态 CAS 胜出（transitionInstanceToTerminalOutcome L1926）；ITEM_DAG 由 ItemDagNotificationRelay | INSTANCE_FINISH_NOTIFY（自定义 body）/ SYSTEM_INSTANCE_FINISH_NOTIFY（系统 body） | **outbox 可靠投递**（INSTANCE_TERMINAL） |
| Item 结果通知 ★mining 回调 | pipeline_item_finished | item 入库同事务（PipelineTaskItemResultApplicationService.publishItemNotification）；ITEM_DAG 由 Relay 扫 notification_enqueued | **SYSTEM_ITEM_RESULT_NOTIFY** | **outbox 可靠投递**（ITEM） |

- mining 契约：topic=`adc_pipeline_*`（target.topic 按环境配置）、tag=`clip-tagger-callback`（target.tag）；messageKey=`pipeline_{pipelineId去横线}_instance_{id}_task_{taskId}[_shard_{id}]_item_{itemKey}`；body 字段见 04 §1.4。
- 模板渲染：bodyTemplate/tagsTemplate/messageKeyTemplate 三级回退（节点 config → 节点字段 → target 模板 → 默认），上下文 buildRocketMqTemplateContext（上游 outputs/instance/task）；docs/rocketmq-template-context-guide.md。
- 消息体上限 `pipeline.execution.payload.message-max-bytes=1MB`；payload 协议支持 REFERENCE 引用格式（大结果不内联）；渲染拒绝=永久失败（enqueueRejected，不截断重发）。

### 可靠投递 outbox（NotificationDelivery）

```mermaid
flowchart LR
    BIZ["业务收口事务<br/>(item入库/实例终态CAS)"] -->|同事务 enqueue| OB["pipeline_notification_delivery<br/>PENDING+body+deadline(24h)"]
    OB --> SCH["NotificationDeliveryScheduler<br/>@Scheduled 5s, 2 worker×≤20轮"]
    SCH -->|claim token 租约300s| SEND["deliverNext→publisher.publish"]
    SEND -->|SEND_OK| OK["succeed 清正文+审计+事件"]
    SEND -->|失败| BACKOFF["退避10/30/60/300/600s<br/>next_attempt_at"]
    BACKOFF -->|超24h/永久| FAILED["FAILED 保留正文"]
    FAILED -->|API人工 retry| OB
```

锚点：`APP/rocketmq/NotificationDeliveryService.java`（enqueue L51 强制业务事务内、deliverNext L104、fail L156）、`NotificationDeliveryScheduler.java`；查询/重试 API `/api/v1/rocketmq-notification-deliveries`；设计 docs/notification-delivery-api.md、pipeline-task-result-notification-design.md。**至少一次**：成功确认事务不含网络，模糊确认不主动去重（下游幂等键兜底）。

## 2. MQ 入站（STREAM 触发）

- `INF/rocketmq/DynamicRocketMqConsumerManager.java`：ApplicationReadyEvent 启动 enabled 触发源；DefaultMQPushConsumer + AclClientRPCHook（SessionCredentials）；动态 start/stop/refresh；消费 → `RocketMqTriggerInboundMessage` → pipeline_trigger_message 落库 → PipelineTriggerScheduler 3s 派发成 run（05 流 5）。
- 触发源配置：`/api/v1/pipeline-trigger-sources`（nameServer/topic/tag/consumerGroup/ACL/映射）；消息重放 `/messages/{messageId}/replay`；离线验证样例 `/validation-messages`。
- 测试工具：`scripts/send_rocketmq_trigger_messages.py`；消息查询 docs/rocketmq-message-query.md。

## 3. 定时任务全表（22 个 @Scheduled，Spring 调度池 size=4，无 XXL-Job/Quartz）

| 任务 | 周期（缺省） | 职责 | 锚点 |
|---|---|---|---|
| RayClusterDispatchScheduler.synchronizeClusters | 5s（ready-dispatch-interval-ms） | 每资源组注册/回收派发线程 | APP/pipeline/execution/RayClusterDispatchScheduler.java L50 |
| RayClusterReadyWork（组内周期） | settings.intervalMs | 发现→READY→公平派发（05 流2） | APP/pipeline/execution/RayClusterReadyWork.java |
| RayClusterDispatchScheduler.maintainInstances | 10s（status-poll-interval-ms） | 卡死 fanOut + 陈旧实例状态维护 | 同上 L151 |
| TaskStatusPoller.pollRunningTasks | 10s | Ray 状态轮询+终态收口+提交超时兜底 | APP/pipeline/execution/TaskStatusPoller.java L111 |
| RayStatusReconcileScheduler | 60s（ray-reconcile.fixed-delay-ms，回看72h） | Ray 成功对账修复 | APP/pipeline/execution/RayStatusReconcileScheduler.java L25 |
| LegacyForceFinishService | 1s | 强制收尾请求推进 | APP/pipeline/execution/LegacyForceFinishService.java L58 |
| NotificationDeliveryScheduler.dispatch | 5s | outbox 投递（2 worker） | APP/rocketmq/NotificationDeliveryScheduler.java L31 |
| PipelineTriggerScheduler.dispatchReadyMessages | 3s | 触发消息派发成 run | APP/trigger/PipelineTriggerScheduler.java L25 |
| PipelineTriggerScheduler.cleanExpiredMessages | 1h | 过期触发消息清理 | 同上 L37 |
| RayClusterMonitorService | 60s（monitor-sync-interval-ms） | 集群 State API 统计同步（Task 开/Job 关） | APP/ray/monitor/RayClusterMonitorService.java L77 |
| ClusterMonitorNotificationScheduler | 30s（evaluate-interval-ms） | 集群监控告警评估（group RAY_CLUSTER_MONITOR） | APP/ray/monitor/notification/ClusterMonitorNotificationScheduler.java L26 |
| ManagedControllerCoordinator | 10s（controller-scan-delay-ms） | ITEM_DAG 托管控制 Job 巡检/探活/恢复 | APP/itemdag/managed/ManagedControllerCoordinator.java L115 |
| ItemDagCoordinator | 2s（item-dag.scan-delay-ms） | ITEM_DAG item 阶段推进 | APP/itemdag/ItemDagCoordinator.java L121 |
| ItemDagExternalReconciler | 1s（external-scan-delay-ms） | ITEM_DAG 外部执行对账 | APP/itemdag/ItemDagExternalReconciler.java L40 |
| ItemDagInputFiles | 2s（payload.scan-delay-ms） | ITEM_DAG 输入文件扫描 | APP/itemdag/ItemDagInputFiles.java L46 |
| ItemDagNotificationRelay.relay | 3s（notification-delay-ms） | ITEM_DAG 结果/终态通知入队 | INF/itemdag/ItemDagNotificationRelay.java L39 |
| PostgresLegacyFanoutPlanner | 1s（payload.plan-delay-ms） | LEGACY 大输入 fanOut 规划 | INF/payload/PostgresLegacyFanoutPlanner.java L148 |
| PostgresLegacyFanoutAggregator | 1s（payload.aggregate-delay-ms） | fanOut 分片聚合 | INF/payload/PostgresLegacyFanoutAggregator.java L80 |
| PostgresPayloadItemImport | 2s（payload.item-import-delay-ms） | REFERENCE 结果 item 异步导入 | INF/payload/PostgresPayloadItemImport.java L78 |
| PostgresPayloadCleanup | 60s（payload.cleanup-delay-ms） | payload 清理 | INF/payload/PostgresPayloadCleanup.java L48 |
| LegacyPayloadService（临时清理/扫描） | 60s / 2s | payload 临时文件清理与扫描 | APP/payload/LegacyPayloadService.java L221/L263 |
| ExecutionWorker | 2s | Agent/页面执行操作后台领取续租收口 | INF/execution/ExecutionWorker.java L27 |

多节点安全：共享状态靠 DB CAS/行锁/租约（claim token、lease_until），调度池仅触发；同库所有副本须一致版本/主密钥/platform-id/关键执行配置（docs/environment-configuration.md、pipeline-multi-node-safety skill）。

## 4. 文件 / BOS 对象存储去向

配置 `pipeline.storage.bos.*`（endpoint/AK/SK/bucket/base-prefix=pipeline-platform/，预签名 3600s）；适配 `INF/bos/`；端口 `APP/storage/`。

| 对象 | 路径模式 | 写入方 | 读取方 |
|---|---|---|---|
| 组件代码包 zip | component-packages/（本地根 `pipeline.component-package.local-root`，GitLab 下载→BOS） | ComponentCodePackageService/GitLabComponentCodePackageService（INF/gitlab/） | Ray working_dir（预签名下载 URL，expiration 31536000s） |
| 运行时上下文 | task-runtime-contexts/pipeline-{id}/task-{id}[/{shard}]/{attempt}/context.json | PEAS.uploadRuntimeContext | Ray Worker（env_vars 上下文 URL） |
| 执行结果 | task-results/pipeline-{id}/task-{id}[/{shard}]/{attempt}/result.json | 组件 SDK（预签名上传 URL，7 天） | PEAS.collectResultObject（≤20MB） |
| 大输入/输出 payload | legacy payload 引用（legacyPayloadProtocol=1） | LegacyPayloadService.externalizeTrigger | 组件/收口流式读取（StreamingJson） |
| 任务日志归档 | `pipeline.instance-log.bos-uri-prefix` | PEAS 日志归档（archive-concurrency=2/每集群1，≤10MB） | 实例日志页/getTaskLogs |
| 终态产物索引 | pipeline_task_artifact（RESULT/LOG，object_uri+download_url） | recordResultArtifact/recordTerminalArtifact | 前端/审计 |

## 5. 外部数据源与出站调用

| 对端 | 协议 | 用途 | 锚点 |
|---|---|---|---|
| PostgreSQL | JDBC/MyBatis-Plus/JdbcTemplate | 唯一业务库（定义/实例/任务/通知/ITEM_DAG/告警） | INF/persistence/mybatis/、R/application.yml |
| Ray Jobs API | Java HttpClient（/api/jobs/） | submit/getStatus/getLogs/stop/getSession | INF/ray/RayJobsApiSubmitter.java |
| Ray Dashboard/State API | HTTP | 集群监控 Task/Job 统计 | INF/ray/HttpRayClusterMonitorClient.java |
| VictoriaMetrics | HTTP（全局地址，cluster_code 过滤） | 节点 CPU/内存/GPU 指标 | INF/ray/VictoriaMetricsRayNodeMetricsClient.java |
| adc-portal | OpenFeign（OAuth2TokenCommonApi） | Bearer token 校验/身份 | BOOT/config/security/PortalTokenApi.java、PortalClientConfiguration.java |
| GitLab | HTTP | 组件代码包下载 | INF/gitlab/ |
| RocketMQ | 自封装生产/消费客户端（ACL） | 触发入站 + 三类出站 | INF/rocketmq/ |
| LLM（OpenAI 兼容） | HTTP（base-url/api-key/model 可热更新） | Agent 诊断/编排 | AGT/llm/OpenAiCompatibleLlmClient.java |
| 钉钉/飞书/企业微信 webhook | HTTP | 告警通知（alert_group webhook） | APP/alert/notification/ |
| ITEM_DAG 控制 Job | HTTP（Head 内部地址，无 Token） | 阶段命令/探活（平台→executor） | APP/itemdag/managed/、executor/python |

## 6. 数据去向速查（按业务动作）

| 动作 | 落库 | 出站 |
|---|---|---|
| 发起 run | pipeline_instance/task/event；BOS payload | — |
| Ray 提交 | task/shard ray_submission_id；BOS context.json | Ray Jobs API |
| 结果收口 | task/shard result_json、pipeline_task_item_result、artifact、event | item outbox → MQ（mining） |
| 实例终态 | pipeline_instance 终态、notification_delivery、event | 实例终态 outbox → MQ；FAILED→告警 |
| MQ 编排节点 | task result（messageId/bodyHash）、rocketmq_publish_message | 同步直发 MQ |
| 触发入站 | pipeline_trigger_message → pipeline_instance(STREAM) | — |
| 重跑/强制收尾/对账 | 新实例/force_finish 登记/修复 CAS、event | 最佳努力 Ray stop |