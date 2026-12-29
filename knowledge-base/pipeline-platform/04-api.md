# 04 — API 清单与契约（pipeline-platform）

> 路径约定见 [AGENT.md](AGENT.md)。统一响应 envelope：`COM/web/ApiResponse.java` + `GlobalResponseWrapper`（success/code/message/data/timestamp/requestId）。除特别标注外均需门户认证（Gateway login-user 头或 Bearer，见 02 §7）。端口 8080，无 context-path；网关外部前缀 `{gw}/pipeline`。

## 1. 核心契约：run 发起 / 查询 / 回调（mining 对接重点）

### 1.1 按业务入参发起 run（mining 主用）

`POST /api/v1/pipelines/{pipelineId}/runs/parameters`（`ITF/rest/pipeline/PipelineController.java` L157，**免平台 Token**，LegacyPipelineRunMatcher 精确豁免）

请求 `StartPipelineRunByParametersRequest`（ITF/rest/pipeline/request/）：
```json
{
  "parameters": { "tasks": [ {"clip_no": "...", "taggers": [{"taggerKey": "weather", "version": "..."}], "...": "..." } ] },
  "operator": "adc-data-mining",
  "source": "tagger-dispatch",
  "nodeParameters": { "<nodeId>": { "...": "..." } }
}
```
- parameters 默认绑定到 **DAG 入口业务节点**（拓扑序第一个无上游业务依赖的节点，忽略 control/rocketmq-publish）；nodeParameters 按 nodeId 覆盖/补充（引用不存在业务节点报错）。
- mining 侧构造：`parameters.tasks[]`（mining `HttpPipelinePlatformClient.buildParameters`），operator/source 来自 mining 配置。

响应 201：`data` = PipelineInstanceDto：
```json
{ "id": 123, "pipelineId": "...", "definitionId": 45, "instanceCode": "pipe_run_20261229120000123",
  "triggerType": "MANUAL", "triggerContext": {...}, "status": "RUNNING", "startedAt": "...", "finishedAt": null }
```
**`data.instanceCode` 即 mining 登记的 `pipeline_run_id`**（回调消息 instance_code 同值）。持久化成功即返回，不等待 Ray 提交。

### 1.2 通用发起 run

`POST /api/v1/pipelines/{id}/runs`（L141，免 Token）：body 可选 `{triggerContext, operator, definitionId, messageBody, inputArtifactId, requestKey, source}`；inputArtifactId 与 triggerContext/messageBody 互斥（INLINE_AND_ARTIFACT_INPUT_CONFLICT）；messageBody 仅 ITEM_DAG STREAM 离线样例。

### 1.3 查询

- `GET /api/v1/pipeline-instances`（分页+过滤：pipelineId/status/triggerType/instanceCode 关键词等）、`GET /summary`、`GET /{instanceId}`、`GET /{instanceId}/overview`、`GET /{instanceId}/trigger-context`、`GET /{instanceId}/tasks`。
- `GET /api/v1/pipeline-tasks/{taskId}`、`/{taskId}/logs`、`/{taskId}/shards`、`/{taskId}/shards/overview`、`/shards/{shardId}`、`/shards/{shardId}/logs`。
- `GET /api/v1/pipeline-task-items/results?pipelineInstanceId=&taskInstanceId=&status=&keyword=&page=&pageSize=`（逐条业务结果，ITEM_DAG 终态通知 results_path 指向此接口）。
- 门户只读（**免 Token**，PortalQueryMatcher；instanceRef=数字 id 或 pipe_run_ 编码）：`GET /api/v1/pipeline-queries/{instanceRef}/progress`、`POST .../business-items`（批量默认 1000/最大 5000）、`GET .../business-trace?key=`。

### 1.4 回调契约（平台 → mining，MQ 非 REST）

- 消息：`pipeline_item_finished`（逐 clip 一条），构造于 `APP/pipeline/PipelineTaskItemResultApplicationService.java` buildItemNotificationBody（L340）：
  `event_type/pipeline_id/pipeline_name/pipeline_instance_id/instance_code/task_instance_id/pipeline_task_id/shard_instance_id/node_id/node_name/component_id/component_version_id/component_version/item_key/message_key/status/attempt/started_at_ms/finished_at_ms/inputs/outputs/error_message`。
- **inputs**：发起报文回带（clip_no、taggers[]）；**outputs**：组件结果（clip_no、results[] 逐 tagger：tagger/status/error/clip_no/tagger_version）。与 mining `PipelineCallbackMessage`（`adc-data-mining/adc-data-mining-server/src/main/java/com/deepway/adc/datamini/mq/message/PipelineCallbackMessage.java`）字段一一对应；item 失败 outputs 为空时 mining 回退 inputs.clip_no + inputs.taggers 兜底。
- topic/tag：`rocketmq_publish_target`（target_type=SYSTEM_ITEM_RESULT_NOTIFY）的 topic（`adc_pipeline_*` 按环境）与 tag（`clip-tagger-callback`）；tag 缺省回退 `pipeline_component_{componentId}`。
- 触发条件：DAG 节点 `itemPolicy.notification.enabled=true` + notifyOnSuccess/notifyOnFailure（默认 true）+ target enabled。
- 投递：事务性 outbox + 至少一次（24h 重试），见 05 流 4 / 06。
- 实例级终态消息 `pipeline_instance_finished`（buildFinishNotificationBody L2077 / buildSystemInstanceFinishNotificationBody L2057）：含 result_outputs（end 节点上游最近业务节点 outputs）/failed_tasks/summary；**mining 不消费此消息写表**（docs/pipeline-task-result-notification-design.md）。
- ITEM_DAG 模式同 event_type，附 `execution_mode=ITEM_DAG`（`INF/itemdag/ItemDagNotificationRelay.java`）。

## 2. client 模块 Feign 契约全清单（com.deepway:pipeline-platform-client:0.0.3-SNAPSHOT）

启用：`@EnablePipelinePlatformClients`（`CLI/config/EnablePipelinePlatformClients.java`，@EnableFeignClients basePackageClasses）；服务名 `${pipeline-platform.client.service-name:pipeline-platform}`（Nacos 发现）。

| 接口（CLI/pipeline/） | 方法 | HTTP | 说明 |
|---|---|---|---|
| PipelineRunRemoteClient（contextId=pipelineRunRemoteClient，path=/api/v1/pipelines） | startPipelineRun | POST /{pipelineId}/runs | StartPipelineRunRemoteRequest{triggerContext,operator} |
| 同上 | startPipelineRunByParameters | POST /{pipelineId}/runs/parameters | StartPipelineRunByParametersRemoteRequest{parameters,operator,source,nodeParameters} |
| ItemDagQueryRemoteClient（contextId=itemDagQueryRemoteClient，path=/api/v1/pipeline-queries） | getProgress | GET /{instanceRef}/progress | Progress{instanceId,instanceCode,state,inputClosed,stages[]} |
| 同上 | queryBusinessItems | POST /{instanceRef}/business-items | Request{splitNodeId,splitScopeId,keys,state,limit,cursor}→Page |
| 同上 | getBusinessTrace | GET /{instanceRef}/business-trace | key/splitNodeId/splitScopeId/after/limit/controls/attempts→Trace |

响应包装 `PipelinePlatformResponse<T>`（success/code/message/data/timestamp/requestId）；run 响应 `PipelineRunRemoteResponse`（id/pipelineId/definitionId/**instanceCode**/triggerType/triggerContext/status/startedAt/finishedAt）；查询类型集中在 `PortalQueryTypes.java`。依赖仅 spring-cloud-openfeign-core + spring-web（轻量二方包）。

## 3. REST 全清单（按 Controller，ITF/rest/）

### PipelineController `/api/v1/pipelines`
POST 创建；GET /{id}；GET 列表（mining known-pipelines 字典的权威来源）；POST /{id}/enable|disable|copy|delete；POST /{id}/dispatch-sync/validate（存量 LEGACY 调度配置只读预检）；POST /{id}/definitions（保存定义，baseVersion 乐观校验+requestKey 幂等）；GET /{id}/definitions/latest|current；GET /{id}/definitions；POST /{id}/runs；POST /{id}/runs/parameters。

### ExecutionInputController `/api/v1/pipelines/{pipelineId}/input-artifacts`
GET /capabilities；POST /uploads；POST /imports；POST /{id}/complete；GET /{id}；POST /{id}/cancel；POST /{id}/download（大输入文件通道，docs/item-dag-file-input.md、legacy-large-payload.md）。

### PipelineInstanceController `/api/v1/pipeline-instances`
GET 列表；GET /summary；GET /{id}；GET /{id}/overview；GET /{id}/trigger-context；POST /{id}/rerun；POST /batch-rerun；POST /batch-rerun-results；POST /rerun-candidates；POST /{id}/force-finish；POST /by-code/{instanceCode}/force-finish；POST /batch-force-finish；POST /force-finish-candidates；POST /force-finish-progress；POST /{id}/reconcile-ray-status；GET /{id}/tasks。

### PipelineTaskController `/api/v1/pipeline-tasks`
GET /{taskId}；GET /{taskId}/logs；GET /{taskId}/shards/overview；GET /{taskId}/shards；GET /shards/{shardId}；GET /shards/{shardId}/logs；POST /{taskId}/stop（条件写 CANCELED→最佳努力 Ray stop，实例终态后台判定）。

### PipelineTaskItemResultController `/api/v1/pipeline-task-items/results`
GET（分页查询逐条结果）。

### PipelineConfigurationController `/api/v1/pipeline-configurations`
GET /schema（配置协议 JSON Schema，docs/pipeline-configuration-designer.md）；POST /validate。

### PipelineComponentController `/api/v1/pipeline-components`
POST 创建；POST /{id} 更新；GET /{id}；GET /{id}/detail；GET 列表；POST /{id}/delete；GET /selections；GET /versions/{versionId}/selection；POST /{componentId}/versions（发布版本，manifest 校验）；GET /{componentId}/versions；GET /{componentId}/versions/{versionId}；POST /{componentId}/versions/{versionId}；POST /{componentId}/versions/{versionId}/delete。

### EnvironmentVariableController `/api/v1/environment-variables`
POST；POST /{id}；GET /{id}；POST /{id}/reveal（受控明文）；GET；POST /{id}/delete。

### RayClusterController `/api/v1/ray-clusters`
POST；POST /{id}；GET /usage-report；GET /usage-summary；GET /options；GET /{id}；GET；POST /{id}/delete（须先完成托管退出门禁）。

### ManagedControllerController `/api/v1/ray-clusters/{id}/dag-controller`
GET（revision+configuration）；POST（baseRevision+configuration 独立保存）；GET /status；POST /confirm-isolated（人工确认旧控制 Job 停止/隔离，按世代幂等）。

### RayClusterMonitorController `/api/v1/cluster-monitor`
GET /overview；GET /clusters；GET /clusters/{id}（State API Task 统计默认开、Job 统计默认关；节点指标 VictoriaMetrics）。

### RocketMqPublishTargetController `/api/v1/rocketmq-publish-targets`
POST；POST /{id}；GET /{id}；GET；GET /messages（发送审计查询，支持 pipelineInstanceCode/targetCode 过滤）；POST /{id}/delete；POST /{id}/test-publish。

### NotificationDeliveryController `/api/v1/rocketmq-notification-deliveries`
GET（outbox 分页，status/notificationType 过滤）；POST /{id}/retry（仅 FAILED 且非 RENDER_REJECTED）。

### PipelineTriggerSourceController `/api/v1/pipeline-trigger-sources`
POST；POST /{id}；POST /{id}/enable|disable|delete；GET /selection；GET /{id}；GET；GET /messages；POST /messages/{messageId}/replay；POST /{id}/validation-messages（离线验证样例）。

### AlertController `/api/v1`
GET/POST /alert-projects（别名 /alert-groups）；GET/POST /{id}；POST /{id}/delete；POST /{id}/test-webhook；GET /alert-rule-variables；GET /alert-template-variables；GET/POST /alert-event-types；POST /alert-event-types/{id}；POST /alert-event-types/{id}/delete；GET/POST /alert-templates；POST /alert-templates/{id}；POST /alert-templates/{id}/delete；POST /alert-events/replay-pipeline-instance；GET /alert-records。

### DashboardController `/api/v1/dashboard`
GET /overview。

### ITEM_DAG：ItemDagController + ItemDagBusinessController `/api/v1/pipeline-instances/{id}/item-dag`
GET（总览）；POST /pause|/resume|/stop；POST /stages/{node}/capacity；POST /stages/{node}/confirm-stopped；POST /artifacts/{artifactId}/confirm-cleanup；GET /operations/{key}；GET /external-executions；GET /items；GET /imports；GET /attempts；GET /scopes；GET /scopes/{scopeId}/manifest；GET /artifacts；GET /progress；GET /business-items；GET /business-items/{businessId}/trace。

### ItemDagCacheController `/api/v1/item-dag/resource-groups/{id}/cache`
GET；PUT（节点缓存预算，docs/item-dag-node-cache-budget.md）。

### Agent（AGT/interfaces/rest/）
AgentController `/api/v1/agent`：POST /chat、/plan-run、/confirm-run、/analyze-logs、/actions/confirm；GET /proposals/{id}；POST /proposals/{id}/confirm；GET /operations/{id}。
ExecutionController `/api/v1`：POST /execution-previews；GET /execution-previews/{id}；GET /execution-previews/{id}/details；POST /execution-previews/{id}/confirm；GET /execution-operations；GET /execution-operations/{id}；GET /execution-operations/{id}/items；POST /execution-operations/{id}/preview-remaining；POST /audit-names/{kind}。

### 健康与 SPA
HealthController `/actuator/health`（+ /liveness /readiness，GET 免认证）；SpaForwardController（前端路由转发）。

### boot 内部接口（BOOT/config/security/）
- AuthenticationContextController：GET /api/v1/auth/context。
- ReplayServiceController `/internal/v1/replay`：GET /capabilities；POST /runs；GET /runs/by-request；GET /runs/{id}；POST /runs/{id}/stop（仿真回灌服务，独立 TokenReview 认证）。
- SimulationWorkflowController `/internal/v1/replay/api/v1`：GET /pipelines；POST /pipelines/{pipeline}/runs/parameters；GET /lookup；GET /pipeline-instances/{id}；GET /pipeline-task-items/results；GET /pipeline-tasks/{id}；GET /pipeline-tasks/{id}/logs；POST /pipeline-tasks/{id}/stop（受控停止，docs/operations/simulation-workflows.md）。

## 4. 鉴权豁免汇总（安全边界）

| 豁免 | 匹配器 | 范围 | 安全依赖 |
|---|---|---|---|
| 旧 Feign run 发起 | LegacyPipelineRunMatcher | 仅 POST /api/v1/pipelines/{id}/runs 与 /runs/parameters（其他方法/子路径不放开） | Gateway 真实 Token + 不可绕过的网络入口；请求标记 unverified-run 不建立身份 |
| 门户只读查询 | PortalQueryMatcher | /api/v1/pipeline-queries/{ref}/progress、/business-items、/business-trace 三精确路径 | 内网直连；外部访问 Gateway 须继续认证 |
| 健康检查 | PortalAuthenticationFilter.shouldNotFilter | GET /actuator/health(/liveness/readiness) | — |

详见 `docs/portal-authentication-legacy-feign.md`、`docs/openfeign-client-integration.md`、`docs/openfeign-client-usage-guide.md`。