# 03 — 数据模型（pipeline-platform）

> 路径约定见 [AGENT.md](AGENT.md)。单数据源 PostgreSQL；MyBatis-Plus 实体在 `INF/persistence/mybatis/entity/`（23 个），建表/索引脚本在 `SQL/schema/`，增量迁移在 `SQL/migration/`。ITEM_DAG 部分表经 JdbcTemplate 直写（无 MP 实体）。

## 1. 核心实体与表（LEGACY 主链路）

| 实体（INF/persistence/mybatis/entity/） | 表 | 关键字段 | 说明 |
|---|---|---|---|
| PipelineEntity | pipeline | id（字符串 UUID 主键，pipeline_id）、name、status | 流水线；status=DRAFT/ENABLED/DISABLED |
| PipelineDefinitionEntity | pipeline_definition | pipeline_id、version、definition_json(jsonb)、definition_status、resource_group_name、ray_cluster_code、trigger_type | 版本化 DAG 定义；run 绑定版本快照 |
| PipelineInstanceEntity | pipeline_instance | pipeline_id、definition_id、**instance_code**（pipe_run_yyyyMMddHHmmssSSS）、trigger_type、trigger_context_json(jsonb)、planned_task_capacity（默认 40，NEVER 更新）、dispatch_priority（默认 3，≤10，NEVER 更新）、status、started_at/finished_at、created_by/updated_by | 一次 run；容量/优先级创建后不可改（dispatch-sync 专用接口除外） |
| PipelineInstanceEventEntity | pipeline_instance_event | instance_id、task_id、type、level、message、detail_json | 事件审计（INSTANCE_STARTED/TASK_*/通知 SENT/FAILED 等） |
| PipelineTaskInstanceEntity | pipeline_task_instance | pipeline_instance_id、node_id、node_name、component_version_id、ray_cluster_id、ray_submission_id、entrypoint、context_json、resources_json、result_json、status、attempt、error_message、ready_at | DAG 节点任务；rocketmq-publish 节点 entrypoint=`platform:rocketmq-publish` |
| PipelineTaskShardInstanceEntity | pipeline_task_shard_instance | task_instance_id、shard_index、ray_submission_id、context/resources/result、status、submit_after_at、item_count | fanOut 分片（每 shard 一个 Ray Job） |
| PipelineTaskItemResultEntity | pipeline_task_item_result | pipeline_instance_id、task_instance_id、shard_instance_id、node_id、**item_key**、message_key、status、attempt、inputs_json、outputs_json、error_message、started_at/finished_at | 逐条业务结果（一个 clip 一行）；UK(instance,task,shard,item_key) 幂等 |
| PipelineTaskArtifactEntity | pipeline_task_artifact | instance/task、kind（RESULT/LOG 等）、object_uri、download_url、storage、size_bytes | 终态产物索引（BOS） |
| PipelineTaskExternalJobEntity | pipeline_task_external_job | 外部 Job 登记 | ITEM_DAG 外部执行关联 |
| PipelineComponentEntity | pipeline_component | component_code、component_name、component_group | 组件 |
| PipelineComponentVersionEntity | pipeline_component_version | component_id、version、entrypoint/startup_command、entry_class_name、zip_url、image_url、input/output_demo_json、runtime/pip、资源默认/上限 | 组件版本（不可变保护，docs/component-execution-contract.md） |
| EnvironmentVariableEntity | environment_variable | env_code、variables_json、敏感密文 | 环境变量集（reveal 接口受控明文） |
| RayClusterEntity | ray_cluster | cluster_code、cluster_name、job_submit_url、dashboard_url、head_node_host、ray_version、resource_group_name、cpu/memory/gpu/worker_count、max_concurrent_jobs、max_pending_jobs、max_planned_task_capacity(_per_pipeline)、failure_threshold、cool_down_seconds、pipeline_limit_enabled、allowed_pipelines_json、auth_type、enabled | **资源组**：容量/准入/白名单/托管配置载体 |
| RayClusterUsageRecordEntity | ray_cluster_usage_record | task/shard 用量明细 | 资源用量 |
| —（SQL/schema/ray_cluster_usage_daily.sql） | ray_cluster_usage_daily | 日用量聚合 | usage-report/summary |
| RocketMqPublishTargetEntity | rocketmq_publish_target | target_code、target_name、**target_type**、name_server、topic、tag、producer_group、access_key/secret（密文）、body_template_json、tags_template、message_key_template、timeout_millis、interrupt_on_failure、enabled | MQ 出站目标（4 类型见 §3） |
| RocketMqPublishMessageEntity | rocketmq_publish_message | target/instance/task、topic、tags、message_key、body、send_status、message_id、error | 发送审计（含 test-publish/通知投递尝试） |
| —（SQL/schema/pipeline_notification_delivery.sql；DOM/model/rocketmq/NotificationDelivery.java） | pipeline_notification_delivery | notification_type（ITEM/INSTANCE_TERMINAL）、business_id、target_id、instance/task/shard、topic/tags/message_key、body_hash、body_bytes、status、attempts、lease_token、lease_until、deadline_at、next_attempt_at、last_error、message_id | **通知 outbox**：与业务同事务插入，后台至少一次投递 |
| PipelineTriggerSourceEntity | pipeline_trigger_source | name_server/topic/tag/consumer_group、ACL、pipeline_id、映射配置、enabled | STREAM 触发源 |
| PipelineTriggerMessageEntity | pipeline_trigger_message | source_id、message_id、body、status、映射后 inputs、过期时间 | 入站触发消息（待派发/已派发/过期） |
| AlertEventTypeEntity / AlertGroupEntity / AlertRuleEntity / AlertTemplateEntity / AlertRecordEntity | alert_event_type / alert_group(alert_project) / alert_rule / alert_template / alert_record | 事件类型字典、webhook 群、规则、模板、告警记录 | 告警模块（SQL/schema/alert_*.sql；seed 8 事件类型+4 模板） |

其他 JdbcTemplate 直写表：`pipeline_execution_preview`（Agent/页面执行预览，intent 密文+digest，`INF/execution/ExecutionService.java`）、执行操作/审计（`SQL/migration/V20261217__execution_audit.sql`）、Agent 提案/操作（`V20261211__agent_proposals_operations.sql`）、legacy payload（`V20261104__legacy_payload.sql`）、Ray 恢复尝试（`V20261106__legacy_ray_recovery.sql`）、强制收尾（`V20261119__legacy_force_finish.sql`）。

## 2. ITEM_DAG 表族（SQL/migration/V20261102_1__item_dag_first_install.sql，30 表）

pipeline_item_run（实例级 run，state/terminal_notified）、pipeline_item_active、pipeline_item_stage（阶段）、pipeline_item_scope（Split 范围）、pipeline_item_work（item×stage 工作行）、pipeline_item_attempt、pipeline_item_arrival、pipeline_item_operation、pipeline_item_cache_pool、pipeline_item_artifact、pipeline_item_consumer、**pipeline_item_result**（item 终态结果，output_json/error/notification_enqueued）、pipeline_item_scope_artifact、pipeline_item_resource_cache、pipeline_item_input_key、pipeline_item_pending、pipeline_item_external_hold、pipeline_item_schema_version、pipeline_item_driver_ticket、pipeline_item_manifest_import、pipeline_item_manifest_child、pipeline_item_scope_budget、pipeline_item_budget_consumer、pipeline_item_control_read、pipeline_item_external_execution、pipeline_item_execution、pipeline_item_command、pipeline_item_join_publication、pipeline_item_join_page、pipeline_item_launch_probe。

托管控制（V20261102_2__resource_group_controller.sql）：pipeline_managed_controller_config（revision+configuration）、pipeline_managed_controller（世代/submission ID/租约/探活）、pipeline_managed_controller_confirmation（人工隔离确认审计）。

后续增量：V20261117 集群重建、V20261127 scope 索引/文件输入、V20261207 节点缓存预算。**首次安装必须用 `scripts/item-dag-first-install.sh`**（前三脚本同事务、第四个 CONCURRENTLY 事务外；不支持旧草稿 schema 自动升级）。

## 3. 状态机

### 流水线与定义
- `DOM/model/pipeline/PipelineStatus.java`：**DRAFT → ENABLED ⇄ DISABLED**（enable/disable 接口）。
- definition_status：DRAFT / PUBLISHED（保存默认 PUBLISHED，`APP/pipeline/PipelineApplicationService.java` L191；Agent 配置只保存 DRAFT）。

### 实例 / 任务 / 分片（LEGACY）
```mermaid
stateDiagram-v2
    [*] --> RUNNING: createInstance（LEGACY 实例直接 RUNNING）
    RUNNING --> SUCCEEDED: 全部任务终态且成功
    RUNNING --> FAILED: 任一任务失败（按策略）
    RUNNING --> CANCELED: 取消/强制收尾
    state "任务/分片" as T {
        [*] --> PENDING: createTaskInstances
        PENDING --> READY: 上游成功+依赖判断(advancePendingTasks)
        READY --> RUNNING: 准入+claim+Ray提交
        RUNNING --> SUCCEEDED: 收口(result.json success)
        RUNNING --> FAILED: Ray失败/提交超时360s/收口失败
        PENDING --> CANCELED: cancelPendingTasks
        READY --> CANCELED: 未提交分片取消
    }
```
- 状态词汇：`DOM/model/pipeline/PipelineInstanceStates.java` NON_TERMINAL=PENDING/READY/RUNNING/PAUSING/PAUSED/STOPPING/RECOVERING；TERMINAL=SUCCEEDED/**PARTIAL_SUCCEEDED**/FAILED/CANCELED/SKIPPED（LEGACY 与 ITEM_DAG 共享报告词汇，派发资格按模式各自判定）。
- 实例终态 CAS：`instanceRepository.updateStatusIfNonTerminal`（transitionInstanceToTerminalOutcome）；FAILED→SUCCEEDED 仅显式 Ray 对账修复（repairFailedAsSucceeded）。
- 分片聚合：全 SUCCEEDED→父 SUCCEEDED；任一 FAILED→父 FAILED；有 CANCELED 无 FAILED→CANCELED（aggregateLockedFanOut）。
- ITEM_DAG run 另有 PAUSING/PAUSED/STOPPING/RECOVERING（pause/resume/stop 接口）与 PARTIAL_SUCCEEDED。

### item 结果
`APP/pipeline/PipelineTaskItemResultApplicationService.java` normalizeStatus：仅 **SUCCEEDED / FAILED / CANCELED**；attempt 归一 1..5；UK 幂等（findByIdentity 已存在直接返回，不重复通知）。

### 通知投递（pipeline_notification_delivery）
**PENDING → SENDING（claim 租约 300s）→ SUCCEEDED**（SEND_OK，清正文）；失败→退避重试（10/30/60/300/600s）→ 超 24h 窗口或永久错误→ **FAILED**（保留正文，API 人工重试）；渲染拒绝直接 FAILED（RENDER_REJECTED，不可重试）。锚点：`APP/rocketmq/NotificationDeliveryService.java`。

### MQ 出站目标类型（APP/rocketmq/RocketMqPublishTargetApplicationService.java L25-28）
NORMAL_PUBLISH（DAG rocketmq-publish 节点）/ INSTANCE_FINISH_NOTIFY（自定义实例终态）/ SYSTEM_INSTANCE_FINISH_NOTIFY（系统实例终态）/ **SYSTEM_ITEM_RESULT_NOTIFY（item 结果，mining 回调即此类）**。

## 4. ER 关系（核心）

```mermaid
erDiagram
    PIPELINE ||--o{ PIPELINE_DEFINITION : "版本"
    PIPELINE ||--o{ PIPELINE_INSTANCE : "触发"
    PIPELINE_DEFINITION ||--o{ PIPELINE_INSTANCE : "run绑定版本"
    PIPELINE_INSTANCE ||--o{ PIPELINE_TASK_INSTANCE : "DAG节点"
    PIPELINE_TASK_INSTANCE ||--o{ PIPELINE_TASK_SHARD_INSTANCE : "fanOut"
    PIPELINE_TASK_INSTANCE ||--o{ PIPELINE_TASK_ITEM_RESULT : "逐条结果"
    PIPELINE_TASK_SHARD_INSTANCE ||--o{ PIPELINE_TASK_ITEM_RESULT : "分片归属"
    PIPELINE_COMPONENT ||--o{ PIPELINE_COMPONENT_VERSION : "版本"
    PIPELINE_COMPONENT_VERSION ||--o{ PIPELINE_TASK_INSTANCE : "执行"
    RAY_CLUSTER ||--o{ PIPELINE_TASK_INSTANCE : "资源组"
    PIPELINE_INSTANCE ||--o{ PIPELINE_INSTANCE_EVENT : "事件"
    PIPELINE_INSTANCE ||--o{ PIPELINE_NOTIFICATION_DELIVERY : "outbox"
    ROCKETMQ_PUBLISH_TARGET ||--o{ PIPELINE_NOTIFICATION_DELIVERY : "目标"
    ROCKETMQ_PUBLISH_TARGET ||--o{ ROCKETMQ_PUBLISH_MESSAGE : "审计"
    PIPELINE_TRIGGER_SOURCE ||--o{ PIPELINE_TRIGGER_MESSAGE : "入站消息"
    PIPELINE_INSTANCE ||--o{ PIPELINE_TASK_ARTIFACT : "产物索引"
```

## 5. JSONB 与查询约定

- JSONB 统一 `PostgresJsonbTypeHandler`（autoResultMap）；trigger_context/definition/result/inputs/outputs 均 jsonb。
- 大 payload 外置：trigger 大输入与 result 大输出走 BOS payload 引用（`APP/payload/LegacyPayloadService.java`、PayloadReference），DB 只存引用；消息体上限 `pipeline.execution.payload.message-max-bytes=1MB`。
- 轻量查询约定（sql-lightweight-queries skill、docs/sql-lightweight-audit.md）：分页扫描用游标（updated_at,id）+ 上界快照；instance_code 模糊查询 `lower(instance_code) like ... ESCAPE '!'`（MyBatisPipelineInstanceRepository）；可选 trgm 索引（SQL/schema/pipeline_instance_query_trgm_optional.sql）。
- 敏感字段密文：MQ target AK/SK（pipeline_rocketmq_publish_target_access_key_ciphertext_migration.sql）、环境变量、执行预览 intent；主密钥 `pipeline.config.encryption-key-base64`（32 字节，`APP/crypto/SecretCryptoService.java`）。