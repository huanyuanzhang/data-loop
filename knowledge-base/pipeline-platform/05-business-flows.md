# 05 — 核心业务流（pipeline-platform）

> 路径约定见 [AGENT.md](AGENT.md)。每条流给出：入口 → 逐步调用链（方法级）→ 事务边界 → 数据去向。
> 行号为勘探快照，定位以类名/方法名为准。核心执行服务简称 `PEAS` = `APP/pipeline/execution/PipelineExecutionApplicationService.java`（6007 行）。

## 流 1：参数化 run 发起（mining → 平台，instanceCode 生成）

### 时序图

```mermaid
sequenceDiagram
    participant MG as adc-data-mining<br/>HttpPipelinePlatformClient
    participant GW as Gateway
    participant PC as PipelineController
    participant PE as PEAS
    participant DR as PipelineDefinitionRepository
    participant TX as instanceCreationTransaction
    participant PG as PostgreSQL
    MG->>GW: Feign startPipelineRunByParameters<br/>或 POST {gw}/pipeline/api/v1/pipelines/{id}/runs/parameters
    GW->>PC: POST /api/v1/pipelines/{id}/runs/parameters（免平台Token）
    PC->>PE: startManualWithParameters(id,parameters,operator,source,nodeParameters)
    PE->>PE: startGuarded → findLatestByPipelineId
    PE->>DR: 最新定义（不存在→ResourceNotFound）
    PE->>PE: resolveEntryBusinessNodeId（拓扑序首个无上游业务依赖节点）
    PE->>PE: buildParameterTriggerInputs（parameters→入口节点inputs；nodeParameters按nodeId覆盖）
    PE->>PE: start：PipelineConfiguration.validate + componentBindings.resolve
    PE->>PE: prepareLegacyPayloadTrigger（SDK快照+密钥策略+大输入外置BOS）
    PE->>TX: execute(guard.create(createInstance))
    TX->>PE: createInstance
    PE->>PE: validateDag / ItemDagGraph.compile
    PE->>PE: rayClusterResolver.resolve（资源组）
    PE->>PG: save PipelineInstance（instanceCode=pipe_run_+yyyyMMddHHmmssSSS，RUNNING，容量40/优先级3）
    PE->>PG: recordEvent INSTANCE_STARTED
    PE->>PG: createTaskInstances（逐DAG节点 PENDING）
    TX-->>PC: 提交后返回 PipelineInstanceDto
    PC-->>MG: 201 data.instanceCode（=mining pipeline_run_id）
    Note over PE,PG: 不等待 Ray 提交；后台组周期派发（流2）
```

### 逐步调用链

1. 入口 `ITF/rest/pipeline/PipelineController.java` startManualRunByParameters（L157-174）→ `PEAS.startManualWithParameters`（L379）→ **startGuarded**（L394）。
2. startGuarded：`definitionRepository.findLatestByPipelineId`（L396）→ **resolveEntryBusinessNodeId**（L415：过滤 control/rocketmq-publish 节点，拓扑序找首个无上游业务依赖者；无业务节点抛错）→ **buildParameterTriggerInputs**（L442：parameters 全量进入口节点 inputs；nodeParameters 引用非业务节点报错，入口节点合并覆盖，其余节点独立 inputs）→ triggerContext{source 缺省 `remote-parameters`、targetNodeId、inputs}。
3. **start**（L555）：selectRunDefinition → `PipelineConfiguration.validate`（有 ERROR 即抛）→ ITEM_DAG 时 validateInput → componentBindings.resolve → 非信任快照剥离客户端伪造的 legacyPayloadProtocol/SDK 快照键（L565）→ **prepareLegacyPayloadTrigger**（L590：逐业务节点 ExecutionSdkPolicy.chooseForNewExecution 选 SDK 版本、rejectSensitiveCustomEntry、SecretEnvironmentService.policy 密钥策略；capable 时 rejectClientReferences + externalizeTrigger 大输入外置 BOS + protocol=1）。
4. `instanceCreationTransaction.execute(guard.create(() -> createInstance(...)))`（L578/580）——**CreationGuard 把 requestKey 幂等守卫放进创建事务**（mining 幂等键经此防重复 run）。
5. **createInstance**（L683）：validateDag（LEGACY）/ItemDagGraph.compile（ITEM_DAG）→ rayClusterResolver.resolve → **instanceCode = `"pipe_run_" + DateTimeFormatter.ofPattern("yyyyMMddHHmmssSSS").withZone(systemDefault).format(now)`**（L697）→ save（status=RUNNING、plannedTaskCapacity=runtime.dispatch.plannedTaskCapacity 缺省 40、dispatchPriority=min(10, 缺省 3)）→ recordEvent INSTANCE_STARTED → legacyPayloads.registerExecution → ITEM_DAG 走 itemDagEngine.initialize 返回 PENDING 快照；LEGACY 走 **createTaskInstances**（L2236，逐节点 PENDING，含 fanOut 规划）。
6. 返回 PipelineInstanceDto（instanceCode/status/tasks）。mining 取 `data.instanceCode` 登记 run_ref（mining 侧 `HttpPipelinePlatformClient.httpDispatch/feignDispatch`，响应 success+instanceCode 非空才 ACCEPTED）。

**事务边界**：实例+任务+事件+幂等守卫**单短事务**；BOS payload 外置在事务前准备；**Ray 提交不在事务内**。
**数据去向**：PG pipeline_instance/pipeline_task_instance/pipeline_instance_event；BOS 大输入 payload；mining 侧 run_ref（settleStatus=PENDING）。
**鉴权**：两个 run POST 免平台 Token（LegacyPipelineRunMatcher），安全依赖 Gateway+网络边界。

## 流 2：资源组编排派发 → Ray 提交（LEGACY）

### 时序图

```mermaid
sequenceDiagram
    participant SCH as RayClusterDispatchScheduler<br/>(@Scheduled 5s)
    participant RW as RayClusterReadyWork<br/>(每资源组单线程)
    participant PE as PEAS
    participant ADM as RayClusterSubmitAdmissionService
    participant SUB as RayJobsApiSubmitter
    participant BOS as BOS
    participant RAY as Ray Jobs API
    participant PG as PostgreSQL
    SCH->>RW: 每 enabled 资源组注册周期任务
    RW->>PG: findInstancesAwaitingReadiness（游标分页）
    RW->>PE: advancePendingTasks(instanceId,clusterId)
    PE->>PG: 依赖判断 PENDING→READY（ready_at）
    RW->>PG: findPendingReadyToSubmit（shard）
    RW->>PE: markShardReadyForDispatch
    RW->>PE: dispatchReadyRayWorkForCluster
    PE->>PE: dispatchCluster→rebalanceFairReadyQueue（公平+优先级老化）
    PE->>PE: submitReadyTask/submitReadyShard→submitRecoverableRayWork
    PE->>BOS: 上传 context.json（task-runtime-contexts/...）
    PE->>PE: 生成 result.json 预签名上传URL（task-results/...，7天）
    PE->>ADM: rayClusterDispatchLock.withLock 内 evaluateSubmit（容量准入）
    PE->>PG: claimPendingForRaySubmit（READY→RUNNING）
    PE->>SUB: submit(entrypoint,working_dir=zipURL,env_vars,metadata)
    SUB->>RAY: POST {jobSubmitUrl}/api/jobs/
    RAY-->>SUB: submission_id
    SUB->>PG: 条件回写 ray_submission_id（失败补偿孤立Job）
    Note over RAY: Worker 执行 entrypoint→SDK runner→组件进程→写 result.json 上传 BOS
```

### 逐步调用链

1. **注册**：`APP/pipeline/execution/RayClusterDispatchScheduler.java` synchronizeClusters（L51，@Scheduled fixedDelay=`pipeline.execution.ready-dispatch-interval-ms:5000`）：遍历 enabled ray_cluster，每组一个单线程 ScheduledThreadPoolExecutor（线程名 pipeline-ray-dispatch-{id}）；Future 异常结束→下周期重建，VirtualMachineError→fatalStoppedClusters 停组（JVM 重启恢复）；禁用组 retire。
2. **周期**：`RayClusterReadyWork.run`（L38）三段：①实例发现 findInstancesAwaitingReadiness（游标+上界快照）→ `PEAS.advancePendingTasks`（L1786：上游成功判定、PENDING→READY、rocketmq-publish 节点直接执行）；②shard 发现 findPendingReadyToSubmit → markShardReadyForDispatch（L2660）；③`dispatchReadyRayWorkForCluster`（L2740）。
3. **公平派发**：dispatchCluster（L2745）→ rebalanceFairReadyQueue（L2770，公平候选+优先级老化 priority-aging-interval-minutes）→ ensureCandidateReady → 逐候选 submitReadyTask（L2677）/submitReadyShard（L2569）；DEFERRED_* 容量不足退避，blocksResourceGroup 停本组本轮。
4. **提交准备**：submitRecoverableRayWork（L3317）：buildContext/buildShardContext（inputs/parameters/resources/artifacts）→ workingDirLocation（组件 zip URL）→ resolveEntrypoint（SDK 标准入口/自定义命令）→ freezeSubmission 冻结请求 → 上传 runtime context 到 BOS（`task-runtime-contexts/pipeline-{id}/task-{id}[/{shard}]/...`）→ resultUri=`task-results/.../result.json` + 预签名上传 URL（result-upload-url-expiration-seconds=604800）→ env_vars 注入 RAY_CONTEXT_ENV（上下文 URL）→ metadata（pipelineInstanceId/taskInstanceId/contextUri/resultUri/shardIndex）。
5. **准入与 claim**：`rayClusterDispatchLock.withLock(clusterId)` 内 currentDispatchCluster 复核 jobSubmitUrl → `RayClusterSubmitAdmissionService.evaluateSubmit`（实例容量 plannedTaskCapacity + 组 maxConcurrentJobs/maxPendingJobs）→ store.lockRunnable → **claimPendingForRaySubmit**（READY→RUNNING CAS）。
6. **提交**：`INF/ray/RayJobsApiSubmitter.java` submit（L104）POST `/api/jobs/`（尾斜杠归一 L749）→ submission_id 条件回写；提交失败 failClaimedRaySubmit + updatePipelineInstanceIfFinished；LegacyRayRecovery 登记尝试/重放快照，响应未知沿原 ID 对账，孤立 Job 补偿 stop。
7. **rocketmq-publish 节点**（不走 Ray）：executeRocketMqPublishTask（L2963）：claim（entrypoint=`platform:rocketmq-publish`）→ buildRocketMqTemplateContext → renderRocketMqTemplate（body/tags/messageKey 模板，上游 outputs 上下文）→ `RocketMqMessagePublisher.publish` → recordSuccess/recordFailure 审计 → 任务 SUCCEEDED/FAILED（interruptOnFailure 决定是否 cancelPendingTasks）。

**事务边界**：claim/回写/收口均短事务+CAS；**BOS 上传与 Ray HTTP 不在锁/事务内**（准入锁内只做容量检查与 claim）；外部调用不在锁内（多节点安全约定）。
**数据去向**：PG task/shard（ray_submission_id、context/resources）；BOS context.json；Ray Job（working_dir zip + env_vars）；rocketmq_publish_message 审计。

## 流 3：状态轮询 → 结果采集 → 分片聚合 → 实例终态

### 时序图

```mermaid
sequenceDiagram
    participant POLL as TaskStatusPoller<br/>(@Scheduled 10s)
    participant SQ as rayStatusQueryExecutor<br/>(8并发/每集群2)
    participant RAY as Ray Jobs API
    participant RC as rayResultCollectionExecutor<br/>(4并发,claim租约300s)
    participant PE as PEAS
    participant BOS as BOS
    participant IR as PipelineTaskItemResultApplicationService
    participant PG as PostgreSQL
    POLL->>PG: findRunning tasks/shards（游标分页）
    POLL->>SQ: 逐任务查状态
    SQ->>RAY: GET /api/jobs/{submissionId}
    RAY-->>SQ: SUCCEEDED/FAILED/RUNNING
    SQ->>RC: 终态投递收口
    RC->>PE: completeRayTask(task,rayStatus,rayMessage)
    PE->>BOS: collectResultObject 读 result.json（≤20MB）
    alt BOS 缺失
        PE->>RAY: getLogsTail 解析日志（≤10MB）→ TaskResultCollector
    end
    PE->>PG: updateResultAndStatus（RUNNING→SUCCEEDED/FAILED CAS）
    PE->>IR: recordItemResultsFromTaskResult（outputs.item_results）
    IR->>PG: pipeline_task_item_result 幂等入库 + 通知入队（流4）
    PE->>PE: aggregateFanOutTask（shard聚合→父task）
    PE->>PE: updatePipelineInstanceIfFinished
    PE->>PG: updateStatusIfNonTerminal（实例终态CAS）
    PE->>PG: enqueue INSTANCE_TERMINAL（同事务outbox）
    PE->>PE: FAILED→AlertEvent（告警）
```

### 逐步调用链

1. `APP/pipeline/execution/TaskStatusPoller.java` pollRunningTasks（L111，@Scheduled `status-poll-interval-ms:10000`，AtomicBoolean 防重入）：findRunning（游标 updatedAt,id + 上界）→ loadClusters → pollStatuses（状态查询 rayStatusQueryExecutor 8 并发、每集群 Semaphore 2；连续失败 maxPollFailures=3 退避，失败状态 TTL 3600s）。
2. 终态→rayResultCollectionExecutor（4 并发）→ `PEAS.completeRayTask`（L4365）/completeRayShard（L4395）；收口 claim 租约 result-collection-claim-timeout-seconds=300。
3. **结果采集** collectRayTaskResult（L4559）：collectResultObject（L4610，context.artifacts.resultObjectUri → BOS getObject，readBounded result-max-bytes=20MB，重试 2 次；legacyPayloadProtocol 走 legacyPayloads.collectResult 流式）→ 回退 getLogsTail（result-log-fallback-max-bytes=10MB）parseResultFromLogs → taskResultCollector.collect → **missingRayResult（L4690：Ray 已 SUCCEEDED 但采集失败→success+warning，不判任务失败）**。
4. **收口** commitRayTaskResult/commitRayShardResult（L4401）：事务内 updateResultAndStatus（RUNNING+submissionId 条件 CAS）→ **recordItemResultsFromTaskResult**（L4428：outputs.item_results 非空→ `IR.recordFromTaskResult`；REFERENCE→payloadItemImports.enqueue 异步导入）→ recordEvent → aggregateFanOutTask。
5. **分片聚合** aggregateFanOutTask（L4463）→ aggregateLockedFanOut（L4481，lockIdentityById 行锁）：全 SUCCEEDED→父 SUCCEEDED；任一 FAILED→父 FAILED；有非终态→RUNNING；终态刷新仅显式对账可修复 FAILED。
6. **实例终态** updatePipelineInstanceIfFinished（L1887）→ transitionInstanceToTerminalOutcome（L1926）：**锁外 prepareFinishNotifications 序列化**（L1985）→ 事务内 updateStatusIfNonTerminal CAS → 胜出则逐目标 `NotificationDeliveryService.enqueue("INSTANCE_TERMINAL",...)`（同事务 outbox）→ FAILED 发 AlertEvent（PIPELINE_INSTANCE_FAILED）。
7. **兜底**：failStaleUnsubmittedInstances（L140，RUNNING 无 Ray ID 超 submission-timeout-seconds=360→FAILED）；`RayStatusReconcileScheduler`（60s，回看 72h，batch 20）→ markTaskSucceededByRayReconcile（L1680，Ray 已成功平台未收口对账修复）；maintainInstances（RayClusterDispatchScheduler L151：reconcileStuckFanOutTasks + reconcileStaleInstanceStatuses）。

**事务边界**：收口/聚合/实例终态各自短事务+CAS/行锁；**通知序列化在终态锁外**（避免锁内 IO）；outbox 入队与终态 CAS 同事务；**轮询/收口/对账不内联派发下游**（后续组周期接续）。
**数据去向**：PG task/shard result_json+status、pipeline_task_item_result、pipeline_instance 终态、pipeline_notification_delivery、pipeline_task_artifact（RESULT 索引）、pipeline_instance_event；告警 alert_record。

## 流 4：Item 结果回调 mining（pipeline_item_finished 可靠投递）★跨项目契约

### 时序图

```mermaid
sequenceDiagram
    participant PE as PEAS（收口,流3）
    participant IR as PipelineTaskItemResultApplicationService
    participant ND as NotificationDeliveryService
    participant PG as PostgreSQL(outbox)
    participant SCH as NotificationDeliveryScheduler<br/>(@Scheduled 5s,2worker)
    participant PUB as RocketMqMessagePublisherAdapter
    participant MQ as RocketMQ<br/>adc_pipeline_* : clip-tagger-callback
    participant MG as mining PipelineCallbackConsumer
    PE->>IR: recordFromTaskResult(instance,task,shard,node,outputs)
    IR->>IR: 解析 item_results[]→RecordPipelineTaskItemResultCommand
    IR->>PG: 事务：逐task lockIdentityById（排序）
    loop 逐 item
        IR->>PG: findByIdentity 幂等（已存在直接返回）
        IR->>PG: save pipeline_task_item_result（messageKey构建）
        IR->>IR: publishItemNotification：itemPolicy.notification.enabled+notifyOn*+target(SYSTEM_ITEM_RESULT_NOTIFY,enabled)
        IR->>IR: buildItemNotificationBody（event_type=pipeline_item_finished,instance_code,inputs,outputs...）
        IR->>ND: enqueue("ITEM",...)（同事务outbox，tags=target.tag=clip-tagger-callback）
    end
    SCH->>ND: deliverNext（claim token,租约300s）
    ND->>PUB: publish(nameServer,topic,tags,messageKey,AK/SK解密,body,timeout)
    PUB->>MQ: 发送
    MQ-->>PUB: SEND_OK
    ND->>PG: succeed（清正文）+审计+事件
    MQ->>MG: PipelineCallbackMessage（instance_code/inputs.clip_no/outputs.results[]）
    MG->>MG: 结算（幂等键 pipelineRunId+clipNo+taggerId）
    alt 发送失败
        ND->>PG: fail（退避10/30/60/300/600s，24h窗口；超窗/永久→FAILED保留正文）
        Note over ND: API POST /rocketmq-notification-deliveries/{id}/retry 人工重试
    end
```

### 逐步调用链

1. 触发：流 3 收口 `PEAS.recordItemResultsFromTaskResult`（L4428）→ `APP/pipeline/PipelineTaskItemResultApplicationService.java` **recordFromTaskResult**（L122）：解析 `outputs.item_results[]`（itemKey/messageKey/status/attempt/inputs/outputs/errorMessage/startedAtMs/finishedAtMs，驼峰/下划线双兼容）。
2. **record**（L93）：`transactions.execute` 内逐 taskInstanceId **去重升序 lockIdentityById**（稳定锁序，绝不逐 item 锁父行）→ 逐条 saveAndNotify。
3. **saveAndNotify**（L217）：findByIdentity（instance,task,shard,itemKey）幂等——已存在直接返回不重复通知；否则 save（toDomain：messageKey=`pipeline_{pipelineId去横线}_instance_{id}_task_{taskId}[_shard_{shardId}]_item_{itemKey}`，status 归一 SUCCEEDED/FAILED/CANCELED，attempt 1..5，errorMessage 截断 2048）→ publishItemNotification。
4. **publishItemNotification**（L276）：节点 `itemPolicy.notification` enabled + notifiesStatus（notifyOnSuccess/notifyOnFailure 默认 true）→ resolveItemNotificationTarget（targetId/targetCode）→ 必须 **TARGET_TYPE_SYSTEM_ITEM_RESULT_NOTIFY** + enabled + 业务组件版本存在 → **buildItemNotificationBody**（L340，字段见 04 §1.4）→ payload 协议时 messageBytes（REFERENCE/1MB 上限，渲染拒绝 enqueueRejected 永久失败）→ tags=`target.tag()`（**clip-tagger-callback**）缺省 `pipeline_component_{componentId}` → **NotificationDeliveryService.enqueue("ITEM",...)**。
5. **outbox**：`APP/rocketmq/NotificationDeliveryService.java` enqueue（L51，**必须在业务事务内**，insertIfAbsent 幂等）→ `NotificationDeliveryScheduler`（@Scheduled 5s，2 daemon worker×每轮≤20 次）→ **deliverNext**（L104）：claim（UUID token，租约 300s）→ 超 24h→RETRY_EXPIRED 永久失败 → usableTarget 复核（缺失/禁用/类型变更→TARGET_UNAVAILABLE）→ publisher.publish（AK/SK 运行时解密）→ SEND_OK→事务内 succeed（清正文）+recordDeliveryAttempt 审计+事件；异常→fail（**只留异常类别不留凭证正文**，退避 BACKOFF_SECONDS={10,30,60,300,600}，next 超 deadline 收敛）。
6. mining 消费：topic `adc_pipeline_*` tag `clip-tagger-callback` → `PipelineCallbackConsumer` → PipelineCallbackMessage（instance_code=run ID、outputs.clip_no 优先/inputs.clip_no 兜底、outputs.results[] 逐 tagger，tagger_version 核对）→ 结算（mining 知识库 05 流 6c）。
7. **ITEM_DAG 分支**：`INF/itemdag/ItemDagNotificationRelay.java` relay（@Scheduled `pipeline.item-dag.notification-delay-ms:3000`）：扫 pipeline_item_result.notification_enqueued=false（LIMIT 100）→ 同 event_type body（execution_mode=ITEM_DAG，outputs=output_json）→ enqueue → 置 notification_enqueued；run 终态另发 pipeline_instance_finished（summary+results_path）置 terminal_notified。**已提交结果行即 outbox，图事务内不调 MQ**。

**事务边界**：item 入库+通知入队**同事务**（业务收口边界贯穿解析/持久化/通知准备）；MQ 网络调用在 outbox 后台事务外；成功确认事务内不含网络（至少一次语义，模糊确认故意不重试去重）。
**数据去向**：PG pipeline_task_item_result、pipeline_notification_delivery、rocketmq_publish_message、pipeline_instance_event；RocketMQ → mining tagger_callback_record/history/gap 结算。
**契约确证**：平台 buildItemNotificationBody 字段与 mining PipelineCallbackMessage 完全对齐（mining 类注释明示「对齐流水线平台 pipeline_item_finished 实际报文」）。

## 流 5：STREAM 流式触发（MQ → 触发消息 → run）

### 时序图

```mermaid
sequenceDiagram
    participant SRC as 上游事件源
    participant MQ as RocketMQ
    participant CM as DynamicRocketMqConsumerManager
    participant TA as PipelineTriggerApplicationService
    participant PG as PostgreSQL
    participant SCH as PipelineTriggerScheduler<br/>(@Scheduled 3s)
    participant PE as PEAS
    SRC->>MQ: 业务事件
    MQ->>CM: DefaultMQPushConsumer（ACL,enabled源）
    CM->>TA: onMessage(RocketMqTriggerInboundMessage)
    TA->>PG: pipeline_trigger_message 落库（映射inputs,去重）
    SCH->>TA: dispatchReadyMessages
    TA->>PG: 认领待派发消息
    TA->>PE: startTriggered(pipelineId,command)
    PE->>PE: start(...,"STREAM")（同流1创建链路）
    PE->>PG: 实例+任务（triggerType=STREAM）
    TA->>PG: 消息置已派发
```

### 逐步调用链

1. 触发源管理：`ITF/rest/trigger/PipelineTriggerSourceController.java` CRUD/enable/disable → `APP/trigger/TriggerSourceRuntimeManager.java` 端口 → `INF/rocketmq/DynamicRocketMqConsumerManager.java`（ApplicationReadyEvent 启动 enabled 源；DefaultMQPushConsumer + AclClientRPCHook；start/stop/refresh 动态管理）。
2. 入站：消费回调 → `RocketMqTriggerInboundMessage` → `APP/trigger/PipelineTriggerApplicationService.java`：TriggerMessageMapping 映射消息字段→inputs，pipeline_trigger_message 落库（messageId 去重、过期时间）。
3. 派发：`APP/trigger/PipelineTriggerScheduler.java` dispatchReadyMessages（@Scheduled `pipeline.trigger.dispatch.fixed-delay-ms:3000`，`pipeline.trigger.scheduler.enabled` 开关）→ `PipelineTriggerApplicationService.dispatchReadyMessages`（L400）→ 认领 → **startTriggered**（L501）→ `PEAS.startTriggered`（L407）→ start(...,"STREAM")（复用流 1 创建链路）。
4. 清理：cleanExpiredMessages（@Scheduled 3600000）；离线验证：POST /{id}/validation-messages + `PipelineMessageInputService.sample`（startManual messageBody 分支，仅 ITEM_DAG STREAM）。
5. 重放：POST /messages/{messageId}/replay（人工重放已落库消息）。

**事务边界**：消息落库与 run 创建分事务；派发认领条件更新防双发。
**数据去向**：PG pipeline_trigger_source/pipeline_trigger_message、pipeline_instance（triggerType=STREAM）。

## 流 6：重跑 / 强制收尾 / Ray 对账（运维收口）

### 6a. 重跑 rerun
`ITF/rest/pipeline/PipelineInstanceController.java` POST /{id}/rerun、/batch-rerun、/batch-rerun-results、/rerun-candidates → `PEAS.rerunInstance`（L845）/rerunInstances（L878）/rerunInstancesWithResults（L884）：buildRerunContext（L863，源实例 triggerContext + rerun 标记 + operator）→ 复用 start 创建链路（新实例新 instanceCode）；SDK 快照重跑要求节点已升级（refreshSecretPolicies：SDK_RERUN_REQUIRES_UPGRADE）。双模式（LEGACY/ITEM_DAG）统一预览-确认（docs/execution-audit-and-rerun.md）。

### 6b. 强制收尾 force-finish
POST /{id}/force-finish、/by-code/{code}/force-finish、/batch-force-finish → `APP/pipeline/execution/LegacyForceFinishService.java` + `DOM/model/pipeline/ForceFinishStore.java`（`INF/persistence/mybatis/PostgresForceFinishStore.java`）：登记请求→lockRunnable/lockOwner 租约→aggregateForForceFinish（L1650，`APP/payload/ForceFinishAggregation.java`）→completeForceFinish（L1663）；收口链路 forceFinishing/forceRunnable 守卫贯穿（claim/提交/收口前复核），实例终态 INSTANCE_FORCE_FINISHED 事件。用于 Ray 侧无法证明终态时人工授权平台收口（docs/legacy-force-finish.md）。

### 6c. Ray 对账 reconcile
POST /{id}/reconcile-ray-status + `RayStatusReconcileScheduler`（@Scheduled `pipeline.execution.ray-reconcile.fixed-delay-ms:60000`，lookback 72h，batch 20）→ `RayStatusReconcileService` → markTaskSucceededByRayReconcile（L1680）/markShardSucceededByRayReconcile（L1720）：Ray 实际 SUCCEEDED 而平台 FAILED/未收口→条件修复（repairFailedAsSucceeded），**不内联派发**。

### 6d. ITEM_DAG 托管控制（概览）
资源组 dag-controller 配置保存（baseRevision 乐观锁）→ 后台巡检（controller-scan-delay-ms=10000，最多 4 并行 8 排队）→ 经外部 Ray Jobs 启动 executor 控制 Job（固定 submission ID/世代/租约 90s）→ 探活/失联 60s 停止旧 Job 确认终态后重建（30 分钟恢复窗口，失败退避 1-30s 抖动）→ 人工 confirm-isolated 解除身份阻塞。业务阶段只访问集群内邮箱，不回调 Java。详见 docs/item-dag-managed-controller.md、item-dag-runbook.md、02 §3。

**事务边界**：重跑=新实例创建事务；强制收尾/对账=条件 CAS+租约，外部 Ray 调用不在锁内。
**数据去向**：PG 新实例/强制收尾登记/对账修复；事件审计。

## 附：与 mining 知识库的链路衔接

| 衔接点 | 平台侧 | mining 侧 |
|---|---|---|
| 发起 | POST /runs/parameters → instanceCode（流1） | HttpPipelinePlatformClient.dispatch → run_ref 登记（mining 05 流6b） |
| 回调 | pipeline_item_finished outbox 投递（流4） | PipelineCallbackConsumer → 结算/对账（mining 05 流6c） |
| 字典 | GET /api/v1/pipelines（权威） | tagger.platform.known-pipelines 本地静态配置（人工同步） |
| 超时 | 平台 24h 通知重试 + 实例终态 | mining RunTimeoutPatrolScheduler 超时兜底结算 |