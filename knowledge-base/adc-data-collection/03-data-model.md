# 03 — 数据模型（adc-data-collection）

> 路径约定见 [AGENT.md](AGENT.md)。单数据源 PostgreSQL（连接串由 Nacos 下发），MyBatis-Plus 注解式 DO + 少量自定义 XML。
> 共 24 个 DO / 24 张表：trigger 域 16（含 2 张共享表只读）、tagging 域 7、system 1。

## 1. 总体约定

- **主键**：trigger 域 PG 自增/智能模式（`mybatis-plus.global-config.db-config.id-type: NONE`，由框架 IdTypeEnvironmentPostProcessor 按数据源适配）；tagging 域统一 `CREATE SEQUENCE + @KeySequence`（`R/sql/tagging/dc_tag_schema.sql` 头部约定，主键不用 IDENTITY）。
- **逻辑删除**：trigger 域 `deleted Boolean`（true/false）；tagging 域 `deleted Integer`（0/1，CHECK 约束）。全局 logic-delete-value=1/0。
- **审计列**：creator/create_time/updater/update_time；tagging DO 继承框架 `BaseDO` 自动填充，trigger DO 为纯 POJO 显式赋值。**外网打标台/MQ 链路无登录用户**：tagging 写打标人或 `system`，trigger 经 `J/service/trigger/TriggerOperatorResolver.currentOperatorName`（登录用户名→昵称→system/userId 兜底，查共享表 system_users）。
- **JSONB**：trigger 域 `@TableName(autoResultMap=true)` + `@TableField(typeHandler=...)` 显式指定 `J/framework/mybatis/typehandler/` 下 PostgresJsonb* 系列处理器（Map/List/StringList/CategoryPath）；`PostgresLocalDateTimeTypeHandler` 处理 TIMESTAMPTZ（`J/framework/mybatis/MybatisPlusConfiguration.java` 注册）。
- **多租户**：`adc.tenant.enable=true`，但 trigger/tagging 业务实际恒用 `TenantContextHolder` 默认租户 1（`TriggerConstants.DEFAULT_TENANT_ID`、`DataLakeProperties.defaultTenantId`）；ignore-tables：`dwd_pingcode_bos_map_hi`、`ods_bos_slice_full_di`（StarRocks 外部表，**本服务代码无对应 Mapper，仅配置遗留**）、`dc_tag_plan`、`dc_tag_plan_item`（无 tenant_id 列）。
- **建表脚本**：仅 tagging 域随仓库提供（`R/sql/tagging/dc_tag_schema.sql`，DBA 手动执行，IF NOT EXISTS 可重复执行但不更新既有约束）；trigger 域 DDL 不在仓库。

## 2. trigger 域（16 DO，`J/dal/dataobject/trigger/`）

### 2.1 规则与配置（4 表）

| 表 | DO | 关键字段与语义 |
|---|---|---|
| `trigger_def` | TriggerDefDO | triggerId（业务键，唯一）、name、description、triggerType、enabled、priority、ownerTeam、currentVersion（最新草稿版本）、currentActiveVersion（生效版本）、tenantId、deleted(Boolean) |
| `trigger_def_version` | TriggerDefVersionDO | triggerId+version 唯一；**conditions/dataCollection/uploadPolicy/logConfig/topicGroups/region/schedule 均 JSONB Map**（规则条件、采集范围、上传策略、日志配置、topic 组、区域、周期）；wakeUpCdcuRecord(Boolean 唤醒CDCU录制)、status(TriggerDefVersionStatus: draft/active/deprecated)、comment。结构由 `R/schema/trigger-def.schema.json`（draft-07）校验 |
| `trigger_config` | TriggerConfigDO | configId（`generateConfigId(vehicleType)` 生成）、configName、**vehicleType+softwareVersion 组合唯一**（validateConfigVehicleTypeUnique）、softwareVersion(TriggerSoftwareVersion: RD_STABLE/RD/STABLE)、minSoftwareVersion、softwareVersionCompareOperator(>/≥/</≤/=)、currentVersion |
| `trigger_config_version` | TriggerConfigVersionDO | configId+version；**configJson JSONB**（config_id/config_name/version/triggers/global_settings/signal_sources/gray_release_rules，triggers 段按 def_version 快照组装）；globalSetting/signalSources/grayReleaseRules 分列快照；**checksum=`sha256:{hex}`（基于 DB 存储 configJson 序列化串计算，与车端下发 full_config 字符串一致）**；jsonImport(Boolean)、status(TriggerConfigVersionStatus: draft/active/released/rolling_back/archived)、comment |

### 2.2 发布与下发（2 表）

| 表 | DO | 关键字段与语义 |
|---|---|---|
| `trigger_config_release` | TriggerConfigReleaseDO | releaseBatch（`{configId}-v{version}-{yyyyMMddHHmmss}`，唯一）、configId+version、vehicleType、**softwareVersion/minSoftwareVersion/softwareVersionCompareOperator（灰度发布时快照配置主表要求，批次内各阶段共用）**、releasePhase(TriggerConfigReleasePhase: gray/formal/rollback)、deliveryScope(VEHICLE_TYPE/指定车辆)、excludedVehicleIds(JSONB)、totalVehicles/successCount/failureCount、**gray 与 formal 各自独立**：RetryStrategy(JSONB)/FailurePauseThreshold(JSONB)/EffectiveTime、grayTag、status(TriggerConfigReleaseStatus 16 值：{gray,formal,rollback}_{running,success,failed,paused,timeout}+finished)、pausedReason |
| `trigger_config_delivery` | TriggerConfigDeliveryDO | **deliveryId=`{releaseBatch}-{phase}-{vin}`**；同批次同阶段同车一条（灰度/正式各自保留）；configId+version（回滚阶段=回滚目标）、vehicleId(VIN)、vehicleType、softwareVersion 要求快照、effectiveSoftwareVersion（实际发送时心跳版本快照）、**rollbackConfigId/rollbackVersion（发布时快照该车当时生效配置，供回滚）**、retryCount、retryStrategyJson、effectiveTime、deliveryStatus(TriggerConfigDeliveryStatus 21 值：各阶段 pending/running/success/failed/timeout + retry_pending/retrying)、messageId(UUID)、sentAt/ackAt、ackStatus、activeVersion（车端回执生效版本）、engineVersion、errorReason、nextRetryAt |

### 2.3 事件与上传（4 表）

| 表 | DO | 关键字段与语义 |
|---|---|---|
| `trigger_event` | TriggerEventDO | **eventId（车端生成，业务键）**、refEventIds(JSONB List，引用事件——文件复用/状态联动)、**vehicleId=VIN（17位）**、**reportedVehicleId=车编号（如 E2521_2287）**、triggerId/triggerName、configId、configVersion(String 兼容新旧)、triggerVersion(Integer)、triggerTime、priority(critical/high/medium/low，默认 high)、sceneDesc、vehicleStateJson(JSONB，浮点归一2位小数)、uploadPolicy(JSONB，def_version 策略快照)、**fileListJson(JSONB List：file_path/file_size/file_type/topics)**、eventStatus(TriggerEventStatus 9 值：pending/accepted/duplicated/uploading/completed/merged/failed/timeout/rejected_upload)、uploadTaskCreated(Boolean)、**uploadRuleEngineId+uploadRulePolicy(JSONB 生效策略快照——建任务/补偿/重传读快照不重新匹配)**、vehicleType/softwareVersion(JSONB，心跳快照)、pingcodeId/pingcodeNo/pingcodeCreateReason/pingcodeAssigneeId、audioRecordsJson(JSONB List，驾驶员语音匹配结果) |
| `trigger_event_history` | TriggerEventHistoryDO | eventId、message、level(TriggerHistoryLevel: info/success/warning/error)、occurredAt。**append-only 事件全生命周期留痕**（`J/service/trigger/TriggerEventHistoryService.java` 21 个语义化方法：eventReported/eventDuplicated/uploadTaskCreated/uploadAuthSent/uploadFileStatus/dataLakeSent/pingCodeCreated/eventDataMerged…） |
| `trigger_upload_task` | TriggerUploadTaskDO | **taskId=`task-{eventId}-{seq:04d}`**（重传复用同一 task；历史新建模式按 id 倒序取最新）、eventId、vehicleId(VIN)、uploadPriority、uploadStrategyJson(JSONB：max_concurrent/rate_limit_kbps/part_size_mb/allow_cellular)、taskStatus(TriggerTaskStatus 7 值：pending/authorized/uploading/completed/failed/expired/merged)、totalFiles/completedFiles/failedFiles（文件表聚合冗余）、**stsMetaJson(JSONB：bucket/region/endpoint/upload_prefix/duration_seconds/access_key_id/expiration——不存 secret/session_token)**、completedAt |
| `trigger_upload_file` | TriggerUploadFileDO | taskId+filePath（唯一约束，并发插入冲突捕获跳过）、eventId、fileName、fileSize、fileType、uploadStatus(TriggerFileStatus 4 值：pending/completed/failed/skipped)、**ossBucket/ossKey/etag（车端直传 BOS 后回执写入）**、errorMessage（SKIPPED 时存跳过原因+topics）、completedTime、**dataLakeSent(Boolean 入湖标记，MQ 发送成功才置 true)**。dataType/downloadUrl 为查询期 enrich 非落库列 |

### 2.4 车辆与规则引擎（4 表）

| 表 | DO | 关键字段与语义 |
|---|---|---|
| `trigger_vehicle_heartbeat` | TriggerVehicleHeartbeatDO | **vin 唯一（一车一行 upsert）**、vehicleType、vehicleId(车编号)、**softwareVersions(JSONB Map：模块→版本，app_version 字符串解析)**、engineVersion、master/slave 各 cpuUsagePercent/cpuOverLimit/memUsage/memTotal/diskUsage/diskTotal/psb（双域控资源指标，非空才覆盖）、onlineStatus(online/offline)、lastHeartbeatTime（服务端 receiveTime 基准）、activeConfigId/activeConfigVersion（车端当前生效配置）、previousConfigId/previousConfigVersion（切换留痕）、lastReleaseBatch/lastDeliveryStatus/deliveryFailedCount（下发统计冗余，refreshVehicleDeliveryStats 维护） |
| `trigger_vehicle_software_version` | TriggerVehicleSoftwareVersionDO | appVersion（纯版本号去重，不含 ADCU 前缀）、firstReportTime。每分钟从心跳 softwareVersions 提取 recordIfAbsent |
| `trigger_upload_rule_engine` | UploadRuleEngineDO | name、enabled、**vehicleTypes(JSONB 数组，匹配用 `@>` 包含运算)**、softwareVersion(JSONB 范围：TriggerSoftwareVersion+比较符)、**defaults(JSONB UploadRuleDefaultsVO：sensors 白名单/uploadFile/recordEvent/createPingcode/limits/schedule/ext)** |
| `trigger_upload_rule_engine_rule` | UploadRuleEngineRuleDO | engineId+triggerId（引擎引用规则）、**ovr(JSONB UploadRuleItemVO.Override：sensors/limit/sch/ext 四段，各段 mode=global(跟随引擎默认)/custom(自定义))** |
| `trigger_upload_rule_quota_usage` | UploadRuleQuotaUsageDO | engineId+triggerId+period(day/week/month)+periodKey（周期键）唯一；periodBegin/periodEnd、usedCount/usedSize。**upsertUsage 单 SQL 插入+累加**（UploadRuleQuotaUsageMapper），与建任务同事务；每小时 reconcileQuotaUsage 从文件表重聚合对账 |

### 2.5 共享表（只读，2 表）

| 表 | DO/Mapper | 归属与用途 |
|---|---|---|
| `dm_trigger_data` | TriggerDataDO / `J/dal/postgresql/trigger/TriggerDataMapper.java` | **adc-data-management 维护，同 PG 库**。合并模块处理完成落记录；本服务仅 `countByEventId`（`SELECT COUNT(1) ... WHERE event_id=?`）判断「合并完成」，**禁止任何写操作**（类注释明确）。字段：triggerDataNo/eventId/triggerId/taskId/vehicleId/vin/filePath/fileName/fileType/dataType/ossPath/fileSize/triggerTime/pingCodeId/pingCodeNo |
| `system_users` | SystemUserDO / `J/dal/postgresql/system/SystemUserMapper.java` | adc-portal 用户表（共享库）。TriggerOperatorResolver 按登录 userId 查 username 作操作人 |

## 3. tagging 域（7 DO，`J/dal/dataobject/tagging/`，DDL 见 `R/sql/tagging/dc_tag_schema.sql`）

| 表 | DO | 关键字段与语义 |
|---|---|---|
| `dc_tag_plan` | TagPlanDO | **plan_no（32位 URL-safe 随机串，兼作共享链接令牌，重置链接生成新值使旧 URL 失效）**、plan_name、**tag_tree_version（创建/最后修改时上线标签树版本快照——检测明细失效 + 该计划记录写 infra_tag_result 的 tag_tree_version 来源）**、vehicle_scope(JSONB 数组白名单)、date_from/date_to(CHECK date_to≥date_from)、plan_status(2进行中/5已关闭，CHECK)、expire_time（仅运营提醒不作链接有效期）、item_count 冗余。**无 tenant_id 列（租户 ignore-tables）** |
| `dc_tag_plan_item` | TagPlanItemDO | plan_id+tag_code+tag_value 唯一；tag_name/category_code/**category_path(JSONB 目录链快照 [{categoryCode,categoryName}])**/value_type(ENUM/BOOL) 均为快照；tag_value（ENUM 枚举名如「晴天」，BOOL true/false）；sort_order（面板按钮排序）。**一行=打标台一个可点击按钮**；更新计划「复活式覆盖」保持 id 稳定 |
| `dc_tag_access_code` | TagAccessCodeDO | **access_code（8位大写字母+数字，全表唯一，独立于计划——一码可访问多计划）**、tagger（绑定打标人姓名）、expire_time、code_status(1生效/2已过期(系统标记)/3已停用(运营))、last_used_time |
| `dc_tag_vehicle` | TagVehicleDO | vehicle_no（车编号如 E2521_2286，唯一）、remark。运营建计划时的车辆候选池 |
| `dc_tag_task` | TagTaskDO | plan_id+vehicle_no+biz_date（**同计划同车同业务日仅一个进行中作业**：同 access_code_id 复用/异码互斥）、task_name（`车编号 日期 打标人`）、tagger、access_code_id、task_status(1进行中/2已提交/3已作废)、record_count（未作废记录冗余，GREATEST(0,±1) 原子增减）、first_record_time/last_record_time（毫秒，**只扩张不回收**，LEAST/GREATEST 单 SQL）、submit_time |
| `dc_tag_record` | TagRecordDO | **核心事实表**。task_id/plan_id/plan_item_id（溯源按钮，补录可空）、tag_code/tag_name/tag_value/value_type 快照、vehicle_no 冗余、biz_date/end_biz_date（start 与 end-1 的 Asia/Shanghai 自然日，**仅供管理筛选不参与匹配**）、**start_time/end_time（绝对毫秒，左闭右开；实时打点服务端盖章）**、duration_ms（CHECK =end-start 且 1~86400000 即≤24h）、**record_status(1待筛选(不参与匹配)/2已筛选(参与匹配)/3已作废；状态变更不触发CLIP匹配)**、input_mode(1实时打点/2手工补录)、tagger、client_ext(TEXT JSON：clientRequestId/客户端时刻/时钟偏移，幂等与偏差监控)。**匹配索引 idx_dc_tag_record_match(vehicle_no,start_time,end_time) WHERE record_status=2 AND deleted=0** |
| `dc_tag_clip` | TagClipDO | **CLIP 元数据台账，消息订阅落库不存数据本体**。clip_id（=消息 item_key=CLIP 全名，唯一，**消费幂等键 + infra_tag_result.entity_id**）、vehicle_no/biz_date/start_time/end_time/duration_ms（ClipNoParser 从名字解析，实测时长通常 30000ms）、clip_source（=pipeline_name）、msg_id（链路追踪）、msg_body(TEXT 精简消息体留痕)、receive_time（接入延迟计算）、**match_status(1待匹配/2已匹配有结果/3已匹配无命中/4匹配失败)**、match_time/match_tag_count/match_error(≤512) |

## 4. 枚举状态机（`J/enums/`）

### 4.1 trigger 域（22 个，`J/enums/trigger/`）

- **TriggerEventStatus**（事件 9 态）：pending→accepted→uploading→completed→**merged（事件级终态，不随任务聚合回退）**；分支：duplicated（重复上报）、rejected_upload（规则引擎决策终态，**只允许被 COMPLETED/MERGED/FAILED 覆盖，不允许被 UPLOADING 回退**）、failed（失败优先）、timeout（任务 EXPIRED 无失败文件）。
- **TriggerTaskStatus**（任务 7 态）：pending→authorized→uploading→completed→merged；failed（**任一文件失败立即 FAILED，不等其余终态**）；expired（STS 过期）。**过期恢复仅两入口**：车端 auth ack→uploading、重签 STS→authorized。repair 只允许往终态修正，EXPIRED/FAILED 不回退 UPLOADING（防与 markExpiredTasks 翻转）。
- **TriggerFileStatus**（文件 4 态）：pending→completed/failed；skipped（云端策略跳过，终态，不参与重传/聚合成功失败，不被引用事件状态覆盖）。
- **TriggerConfigReleaseStatus**（批次 16 态）× **TriggerConfigReleasePhase**（gray/formal/rollback）× **TriggerConfigDeliveryStatus**（单车 21 态，含 retry_pending/retrying 两个跨阶段态）。流转见 05 流 3。
- **TriggerConfigVersionStatus**：draft→active→released→rolling_back→archived；**TriggerDefVersionStatus**：draft/active/deprecated；**TriggerDefStatus**：draft/active/archived；**TriggerConfigStatus**：draft/effective。
- **TriggerVehicleOnlineStatus**：online/offline（16s 无心跳离线）；**TriggerPriority**：critical/high/medium/low（critical/high 自动建 PingCode 单）。
- **TriggerSoftwareVersion**：RD_STABLE（RD+STABLE 通用）/RD_ONLY/STABLE_ONLY；**TriggerSoftwareVersionCompareOperator**：>/>=/</<=/=。
- **UploadRuleLimitAction**：reject（跳过回传）/degrade（降级为必要文件 vehicle_body+front_camera）；**UploadRuleLimitConditionType**：count/size；**UploadRuleLimitLogic**：and（全维度超限）/or（任一超限）；**UploadRuleLimitPeriod**：day/week/month（periodKeyOf/periodBeginOf/periodEndOf）；**UploadRuleOverrideMode**：global/custom。
- **TriggerHistoryLevel**：info/success/warning/error；**TriggerConstants**：DEFAULT_TENANT_ID=1、ACK_SUCCESS="success"、DELIVERY_SCOPE_VEHICLE_TYPE、VIN_STANDARD_LENGTH=17；**TriggerRedisKeyConstants**：见 06 文档 Redis 清单。

### 4.2 tagging 域（12 个，`J/enums/tagging/`）

- **TagPlanStatusEnum**：RUNNING(2)/CLOSED(5)（直接创建即进行中，无草稿态）。
- **TagTaskStatusEnum**：RUNNING(1)/SUBMITTED(2)/INVALID(3)。
- **TagRecordStatusEnum**：PENDING(1)/CONFIRMED(2)/INVALID(3)；**TagRecordActEnum**：confirm(1→2)/withdraw(2→1)/invalidate(1,2→3)，allowedFromStatuses+targetStatus 全枚举化，业务代码不出现裸数字。
- **TagAccessCodeStatusEnum**：EFFECTIVE(1)/EXPIRED(2)/DISABLED(3)。
- **TagClipMatchStatusEnum**：PENDING(1)/MATCHED(2)/NO_HIT(3)/FAILED(4)；**TagClipBatchStatusEnum**：QUEUED(1)/RUNNING(2)/COMPLETED(3)/FAILED(4)/INTERRUPTED(5)。
- **TagInputModeEnum**：REALTIME(1)/MANUAL(2)；**TagMatchTriggerEnum**：CLIP_ARRIVED/MANUAL_REMATCH（写入 source_ext.matchTrigger）。
- **TagResultWriteEnum**：ENTITY_TYPE_CLIP("CLIP")（写 mining 的实体类型）。
- **TagClipMatchPolicyEnum**：批量匹配资源上限常量（BATCH_SIZE=500/WORKER_THREADS=4/RETENTION_DAYS=7/LOCK_WAIT_SECONDS=30 等，见 05 流 6）。
- **TagErrorCodeConstants**：31100~31191 分段（计划 3110x/访问码 3111x/车辆 3112x/作业 3113x/会话 3114x/记录 3115x/CLIP 3117x/批量 3117x/锁 3118x/RPC 3119x）。

## 5. ER 关系

```mermaid
erDiagram
    trigger_def ||--o{ trigger_def_version : "triggerId"
    trigger_config ||--o{ trigger_config_version : "configId"
    trigger_config_version ||--o{ trigger_config_release : "configId+version"
    trigger_config_release ||--o{ trigger_config_delivery : "releaseBatch(每阶段每车一条)"
    trigger_def_version }o--o{ trigger_config_version : "triggers段快照引用"
    trigger_event ||--o{ trigger_upload_task : "eventId(重传可多task,取最新)"
    trigger_upload_task ||--o{ trigger_upload_file : "taskId"
    trigger_event ||--o{ trigger_event_history : "eventId(append-only)"
    trigger_event }o--|| trigger_vehicle_heartbeat : "vin(车型/版本快照)"
    trigger_event }o--o| dm_trigger_data : "eventId(合并结果,只读)"
    trigger_upload_rule_engine ||--o{ trigger_upload_rule_engine_rule : "engineId"
    trigger_upload_rule_engine_rule }o--|| trigger_def : "triggerId"
    trigger_upload_rule_engine ||--o{ trigger_upload_rule_quota_usage : "engineId+triggerId+period"
    dc_tag_plan ||--o{ dc_tag_plan_item : "planId"
    dc_tag_plan ||--o{ dc_tag_task : "planId"
    dc_tag_access_code ||--o{ dc_tag_task : "accessCodeId(复用/互斥依据)"
    dc_tag_task ||--o{ dc_tag_record : "taskId"
    dc_tag_plan_item ||--o{ dc_tag_record : "planItemId(溯源)"
    dc_tag_record }o--o{ dc_tag_clip : "同车+毫秒区间重叠(匹配,无外键)"
    dc_tag_clip ||--o{ infra_tag_result : "clipId=entityId(经Feign写mining)"
```

**跨库关联（无外键，业务键对齐）**：
- `dc_tag_plan_item.tag_code` / `dc_tag_record.tag_code` → mining `infra_tag_definition.tag_code`（标签树不落地本服务，目录展开经 TagTreeApi）。
- `dc_tag_clip.clip_id` → mining `infra_tag_result.entity_id`（entity_type=CLIP）；亦即数仓 clip 全名。
- `trigger_event.event_id` → data-management `dm_trigger_data.event_id`（同库共享表）。
- `trigger_upload_file.oss_bucket/oss_key` → BOS 对象 `bos://{bucket}/{key}`；入湖消息 ossPath 同值。

## 6. Mapper 与自定义 SQL

- **两套 Mapper 包并存**（`@MapperScan` 同时扫描）：`J/dal/postgresql/trigger/`（16 个，trigger 域+共享表）与 `J/dal/mapper/tagging/`（7 个，tagging 域）。均 extends BaseMapper（MyBatis-Plus），Service 经 `J/repository/tagging/`（7 仓储+6 Query 对象）或直接注入 Mapper（trigger 域无仓储层）。
- **自定义 XML 仅 4 个**（`R/mapper/tagging/`）：
  - `TagRecordMapper.xml`：selectMatchCandidates（匹配粗筛，见 05 流 5）、batchUpdateStatus（状态 CAS 批量）。
  - `TagTaskMapper.xml`：updateRecordCount（GREATEST 原子计数）、expandRecordTimeBounds（LEAST/GREATEST 边界扩张）。
  - `TagPlanItemMapper.xml`：selectByUniqueKeyIncludeDeleted（含软删行查唯一键）、reviveById（复活式覆盖）。
  - `TagPlanMapper.xml`：updateItemCount、closeExpiredPlans（date_to<今天批量关闭）、selectListByVehicleAndDate（JSONB 白名单包含+日期区间）。
- **注解 SQL**：TriggerDataMapper.countByEventId（@Select）；UploadRuleQuotaUsageMapper.upsertUsage（ON CONFLICT 插入+累加）；TriggerVehicleHeartbeatMapper 等其余走 MP Wrapper。
- **JSONB 查询**：事件软件版本过滤 `software_version::text LIKE`（TriggerEventService.applySoftwareVersionFilter L326）；规则引擎车型匹配 `vehicle_types @> to_jsonb(array[?])`（UploadRuleEnginePolicyService.matchPolicy L123）。
