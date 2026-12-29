# 08 — 术语表（pipeline-platform）

> 路径约定见 [AGENT.md](AGENT.md)。每条术语附代码锚点，可跳转验证。

## 核心编排概念

| 术语 | 含义 | 锚点 |
|---|---|---|
| pipeline（流水线） | 一条可编排执行的 DAG 流水线，字符串 UUID 主键（pipeline_id）；status DRAFT/ENABLED/DISABLED | `DOM/model/pipeline/Pipeline.java`、`PipelineStatus.java`、`SQL/schema/pipeline.sql` |
| definition（定义版本） | 流水线的版本化 DAG JSON（nodes/edges/runtime/triggerType/resourceGroupName/rayClusterCode）；DRAFT/PUBLISHED；run 绑定版本快照不受草稿影响 | `DOM/model/pipeline/PipelineDefinition.java`、`ITF/rest/pipeline/request/SavePipelineDefinitionRequest.java` |
| instance / run（实例） | 一次触发产生的执行实例；业务编码 instanceCode；数字 id 与编码均可查询 | `DOM/model/pipeline/PipelineInstance.java`、`INF/persistence/mybatis/entity/PipelineInstanceEntity.java` |
| **instanceCode** | run 业务编码，`pipe_run_` + yyyyMMddHHmmssSSS（系统时区）；= mining 侧 pipeline_run_id = 回调消息 instance_code | `APP/pipeline/execution/PipelineExecutionApplicationService.java` createInstance（L697） |
| task（任务实例） | DAG 一个节点对应一个 task_instance；状态 PENDING/READY/RUNNING/终态 | `DOM/model/pipeline/PipelineTaskInstance.java`、`SQL/schema/pipeline_task_instance.sql` |
| shard（分片） | fanOut 把一批输入拆成 N 个 shard，每 shard 一个 Ray Job；父 task 聚合 | `DOM/model/pipeline/PipelineTaskShardInstance.java`、PEAS submitFanOutTask/aggregateFanOutTask |
| fanOut | 平台分片机制（splitBy=tasks/batchSize）；batchSize=1 时每条输入一个 shard；不创建多个流水线实例 | PEAS submitFanOutTask（L2272）、docs/pipeline-task-result-notification-design.md |
| item（任务项） | 批量执行中的单条业务输入（如一个 clip）；item_results 逐条入库+逐条 MQ 通知 | `DOM/model/pipeline/PipelineTaskItemResult.java`、`APP/pipeline/PipelineTaskItemResultApplicationService.java` |
| itemKey | item 业务键（如 clip_no）；UK(instance,task,shard,itemKey) 幂等 | PipelineTaskItemResultApplicationService.saveAndNotify（L217） |
| messageKey | MQ 消息键：`pipeline_{pipelineId去横线}_instance_{id}_task_{taskId}[_shard_{id}]_item_{itemKey}` | 同上 buildMessageKey（L207） |
| triggerType | MANUAL（手动/API）/ SCHEDULE（定时）/ STREAM（流式 MQ）；统一创建 PipelineInstance | PEAS startManual/startTriggered、docs/architecture.md 触发模型 |
| triggerContext | run 触发上下文 jsonb（source/targetNodeId/inputs/SDK 快照/payload 协议/rerun 标记） | `INF/persistence/mybatis/entity/PipelineInstanceEntity.java` triggerContextJson |
| 入口业务节点 | 拓扑序首个无上游业务依赖的节点（忽略 control/rocketmq-publish）；parameters 默认绑定于此 | PEAS resolveEntryBusinessNodeId（L415） |
| nodeParameters | 按 nodeId 覆盖/补充节点入参（多业务节点场景） | PEAS buildParameterTriggerInputs（L442）、`CLI/pipeline/StartPipelineRunByParametersRemoteRequest.java` |

## 执行与资源

| 术语 | 含义 | 锚点 |
|---|---|---|
| **资源组** | ray_cluster 表一行 = 一个 Ray 集群/资源组（容量/优先级上限/白名单/托管配置）；每资源组独立派发线程 | `INF/persistence/mybatis/entity/RayClusterEntity.java`、`APP/pipeline/execution/RayClusterDispatchScheduler.java` |
| LEGACY | 默认执行模式：Ray Jobs + fanOut 分片 + 平台周期派发 | PEAS createInstance LEGACY 分支、docs/legacy-dispatch-sync.md |
| ITEM_DAG | item 级 DAG 执行模式：每资源组一个 Head 常驻控制 Job，阶段推进/邮箱/缓存预算；默认关闭需显式托管 | `DOM/model/itemdag/ItemDagGraph.java`、`APP/itemdag/`、docs/item-dag-managed-controller.md |
| 托管控制 Job | 平台经 Ray Jobs 自动创建/探活/恢复的 executor 控制程序（--platform-id/--resource-group-id/--generation/--port/--ray-jobs-url） | `APP/itemdag/managed/ManagedControllerCoordinator.java`、`executor/python/pipeline_ray_executor/app.py` |
| mailbox（邮箱） | ITEM_DAG 业务阶段在集群内访问的通信机制，不回调 Java | `sdk/python/pipeline_sdk/item_dag/mailbox.py`、executor/README.md |
| READY 准入 | PENDING→READY（依赖满足）→容量检查+claim→RUNNING；公平候选+优先级老化 | `APP/pipeline/execution/RayClusterReadyWork.java`、PEAS dispatchCluster/rebalanceFairReadyQueue |
| plannedTaskCapacity | 实例计划任务容量（缺省 40，创建后 NEVER 更新）；dispatchPriority 缺省 3≤10 | PipelineInstanceEntity、PEAS createInstance（L700-701） |
| claim | 条件 CAS 认领（READY→RUNNING、收口租约、outbox token），多节点互斥核心 | taskInstanceRepository.claimPendingForRaySubmit、NotificationDeliveryService.deliverNext |
| entrypoint | 组件启动命令（语言无关）；SDK 标准入口 vs 自定义命令（含 {contextUri}/{resultUri}） | `DOM/model/component/PipelineComponentVersion.java`、PEAS resolveEntrypoint/standardSdkEntry |
| context.json | 平台生成的运行上下文（inputs/parameters/resources/artifacts/rayAttemptId），经 BOS URL 注入 env_vars | PEAS buildContext/uploadRuntimeContext、docs/architecture.md 运行时上下文 |
| result.json | 组件写出的结果（success/outputs/error/metrics）；平台采集判定任务结果 | `sdk/python/pipeline_sdk/result.py`、PEAS collectRayTaskResult（L4559） |
| working_dir | Ray runtime_env 组件代码包 zip URL（BOS 预签名下载） | PEAS workingDirLocation、`INF/ray/RayJobsApiSubmitter.java` |
| submission_id | Ray Jobs 提交 ID（raysubmit_*）；条件回写 task/shard | RayJobsApiSubmitter.submit、PipelineTaskInstanceEntity.raySubmissionId |
| fanOut 聚合 | 全 shard SUCCEEDED→父 SUCCEEDED；任一 FAILED→父 FAILED | PEAS aggregateLockedFanOut（L4481） |
| 结果采集三级回退 | BOS result.json（≤20MB）→ Ray 日志尾部解析（≤10MB）→ TaskResultCollector；Ray 已成功采集失败不判失败 | PEAS collectRayTaskResult/missingRayResult（L4690） |
| Ray 对账 | Ray 实际 SUCCEEDED 而平台未收口/FAILED→条件修复（不内联派发） | `APP/pipeline/execution/RayStatusReconcileService.java`、PEAS markTaskSucceededByRayReconcile |
| 强制收尾（force-finish） | Ray 侧无法证明终态时人工授权平台收口；租约+守卫贯穿 | `APP/pipeline/execution/LegacyForceFinishService.java`、`DOM/model/pipeline/ForceFinishStore.java` |
| LegacyRayRecovery | 提交尝试登记/固定 submission ID/重放快照/孤立 Job 补偿 | `APP/pipeline/execution/LegacyRayRecovery.java` |
| 提交超时兜底 | RUNNING 无 Ray ID 超 submission-timeout-seconds（360s）→FAILED | TaskStatusPoller.failStaleUnsubmittedInstances（L140） |

## 组件与 SDK

| 术语 | 含义 | 锚点 |
|---|---|---|
| component / version | 业务组件及不可变版本（entrypoint/zip_url/image_url/资源默认上限/manifest） | `DOM/model/component/`、`SQL/schema/pipeline_component_version.sql`、docs/component-execution-contract.md |
| component.yaml | 组件元数据清单（runtime.entrypoint/inputs/outputs/resources/package） | docs/architecture.md 组件包协议、`APP/component/packaging/` |
| pipeline-sdk | Python 业务组件 SDK（PipelineComponent/runner/context/result/payload/secret_env/retry） | `sdk/python/pipeline_sdk/`、pyproject.toml |
| PipelineComponent | 组件基类：resources(ctx)/run(ctx)→outputs dict | `sdk/python/pipeline_sdk/component.py`、runner.py run_component |
| pipeline-ray-executor | ITEM_DAG Head 控制程序（FastAPI 内部 HTTP，RayAdapter 阶段管理） | `executor/python/pipeline_ray_executor/` |
| ExecutionSdkPolicy | 批准 SDK 版本治理（缺省 0.5.1）+节点级版本快照 | `APP/payload/ExecutionSdkPolicy.java` |
| payload 协议 | 大输入/输出外置 BOS（legacyPayloadProtocol=1），DB/消息只存引用；REFERENCE 格式 | `APP/payload/LegacyPayloadService.java`、PayloadReference |
| 密钥环境 | 敏感环境变量公钥环加密/私钥 Secret 挂载/运行时解密；要求标准 SDK 入口 | `APP/crypto/`、`sdk/python/pipeline_sdk/secret_env.py`、docs/secret-environment.md |
| clipkit | 数据处理工具包（镜像预置） | `docker-clipkit/`、Dockerfile.sdk-update |

## 通知与触发

| 术语 | 含义 | 锚点 |
|---|---|---|
| RocketMqPublishTarget | MQ 出站目标（nameServer/topic/tag/producerGroup/AK-SK 密文/模板/超时/interruptOnFailure） | `DOM/model/rocketmq/RocketMqPublishTarget.java`、`APP/rocketmq/RocketMqPublishTargetApplicationService.java` |
| targetType | NORMAL_PUBLISH / INSTANCE_FINISH_NOTIFY / SYSTEM_INSTANCE_FINISH_NOTIFY / **SYSTEM_ITEM_RESULT_NOTIFY** | RocketMqPublishTargetApplicationService（L25-28） |
| **pipeline_item_finished** | item 级结果消息（mining 回调契约）：instance_code/inputs/outputs（clip_no/results[]） | PipelineTaskItemResultApplicationService.buildItemNotificationBody（L340） |
| pipeline_instance_finished | 实例终态消息（result_outputs/failed_tasks/summary）；mining 不消费写表 | PEAS buildFinishNotificationBody（L2077）、docs/pipeline-task-result-notification-design.md |
| **outbox（NotificationDelivery）** | 通知意图与业务同事务落库，后台至少一次投递（24h 退避重试/租约/人工重试） | `APP/rocketmq/NotificationDeliveryService.java`、`SQL/schema/pipeline_notification_delivery.sql` |
| itemPolicy.notification | DAG 节点 item 通知开关（enabled/notifyOnSuccess/notifyOnFailure/targetId/payloadFormat） | PipelineTaskItemResultApplicationService.publishItemNotification（L276） |
| finishNotifications | 定义 runtime 实例终态通知目标列表 | PEAS prepareFinishNotifications（L1985） |
| **clip-tagger-callback** | mining 消费的 MQ tag（target.tag 配置）；topic adc_pipeline_* | 04 §1.4、`adc-data-mining/adc-data-mining-server/src/main/java/com/deepway/adc/datamini/mq/consumer/PipelineCallbackConsumer.java` |
| trigger source（触发源） | RocketMQ STREAM 触发源（topic/tag/consumerGroup/ACL/映射） | `DOM/model/trigger/PipelineTriggerSource.java`、`INF/rocketmq/DynamicRocketMqConsumerManager.java` |
| trigger message | 入站触发消息（落库→3s 派发成 run→可重放） | `SQL/schema/pipeline_trigger_message.sql`、`APP/trigger/PipelineTriggerScheduler.java` |
| rocketmq-publish 节点 | DAG 内 MQ 编排节点（模板渲染 body/tags，同步直发，entrypoint=platform:rocketmq-publish） | PEAS executeRocketMqPublishTask（L2963）、docs/rocketmq-template-context-guide.md |

## 认证 / Agent / 运维

| 术语 | 含义 | 锚点 |
|---|---|---|
| 门户认证 | Gateway login-user 头优先/Bearer 兜底，复用 ADC TokenAuthenticationFilter+OAuth2TokenCommonApi | `BOOT/config/security/PortalAuthenticationFilter.java`、docs/portal-authentication-legacy-feign.md |
| unverified-run | 两个 run POST 免平台 Token 的请求标记（不建立身份，安全靠 Gateway+网络边界） | `BOOT/config/security/LegacyPipelineRunMatcher.java` |
| 门户只读查询 | /api/v1/pipeline-queries/{ref}/progress、business-items、business-trace（免 Token，内网） | `ITF/rest/itemdag/PortalItemDagQueryController.java`、`CLI/pipeline/ItemDagQueryRemoteClient.java` |
| instanceRef | 门户查询引用：数字 id 或 pipe_run_ 编码 | `INF/itemdag/PostgresPortalItemDagQuery.java`（L60 正则） |
| Agent 提案（proposal） | Agent 组件新版本/流水线 DRAFT 草案，服务端预览+摘要确认（90s 租约/条件领取/UNKNOWN 不重放） | `AGT/proposal/AgentProposalService.java`、docs/agent-diagnosis-configuration.md |
| 执行预览/确认 | 页面与 Agent 共用的批量执行 preview→confirm→后台领取（ExecutionWorker） | `AGT/interfaces/rest/ExecutionController.java`、`INF/execution/ExecutionService.java`、docs/execution-audit-and-rerun.md |
| AuditActor | 管理操作身份快照（真实用户归属） | `COM/web/AuditActor.java` |
| 仿真回灌（replay/logsim） | 内部 /internal/v1/replay/**，K8s 工作负载 TokenReview 认证+受控停止 | `BOOT/config/security/ReplayServiceController.java`、SimulationWorkflowController、docs/replay-rollout.md |
| known-pipelines | mining 侧本地静态流水线字典（tagger.platform.known-pipelines），与平台 GET /api/v1/pipelines 人工同步 | `adc-data-mining/adc-data-mining-server/src/main/resources/application.yml`（L272）、`ITF/rest/pipeline/PipelineController.java` list |
| ray-ros2 镜像族 | Ray worker 镜像（1.0.10 Ray2.60.0+sdk0.5.1；1.0.11 +Ceres/PCL；autolabel-cpu +OpenCV/Protobuf/Boost） | `docker-ray-1.0.10/`、`docker-ray-1.0.11/`、`docker-ray-1.0.11-autolabel-cpu/` |
| 干净构建 | 生产 mvn clean package（避免增量残留已删迁移/类） | README.md、docs/item-dag-managed-repair.md |
| 排空（drain） | SDK 版本/托管配置变更前停止新准入、等在途完成；PAUSED/UNKNOWN/未清理阻止排空 | docs/item-dag-managed-controller.md、always-on-execution-cleanup.md |