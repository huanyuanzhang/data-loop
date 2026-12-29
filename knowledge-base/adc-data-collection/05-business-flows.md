# 05 — 核心业务流（adc-data-collection）

> 路径约定见 [AGENT.md](AGENT.md)。每条流给出：入口 → 逐步调用链（方法级）→ 事务边界 → 数据去向。
> 行号为勘探快照，定位以类名/方法名为准。

## 流 1：车端触发事件上报 → 上传决策 → STS 授权下发

### 时序图

```mermaid
sequenceDiagram
    participant V as 车端
    participant K as Kafka(事件上行 topic)
    participant UC as TriggerKafkaUpstreamConsumer
    participant US as TriggerKafkaUpstreamServiceImpl
    participant ES as TriggerEventService
    participant RE as UploadRuleEnginePolicyService
    participant PC as PingCode(Feign)
    participant UP as TriggerUploadService
    participant BOS as 百度BOS(STS)
    participant DP as TriggerDownlinkPublisher
    V->>K: serviceId=55, serviceFunction=0 事件上报
    K->>UC: consume(payload)
    UC->>US: consume → consumeKafkaUpstream
    US->>US: runWithDefaultTenant + VIN校验(17位)
    US->>US: withKafkaMessageLock(messageId) Redisson去重
    US->>ES: reportEvent(reqVO) [无外层事务]
    ES->>ES: withEventLock(eventId)
    ES->>ES: fillHeartbeatSnapshot(车型+软件版本)
    ES->>RE: resolvePolicy(triggerId,车型,版本,triggerTime)
    RE-->>ES: 生效策略(三段漏斗,未命中→默认策略)
    alt 策略不记录事件
        ES->>DP: publishEventAck(REJECTED_UPLOAD) 不落库
    else 记录事件
        ES->>ES: 策略快照随事件insert trigger_event(ACCEPTED)
        ES->>PC: ensurePingCodeIssue(critical/high自动建单)
        ES->>UP: createUploadTaskIfNeeded → createUploadTask
        UP->>UP: withUploadTaskCreateLock(eventId) @Transactional
        UP->>UP: decideUpload(读事件策略快照:传感器白名单/topic黑名单/配额)
        UP->>BOS: requestTriggerStsCredentials(前缀限定ACL)
        UP->>DP: publishUploadAuth → Kafka upload/auth (serviceId=6,subFunc=0)
        DP->>V: STS凭证+bucket+upload_prefix+files
        UP->>UP: task置AUTHORIZED, event置UPLOADING
        ES->>DP: publishEventAck(ACCEPTED, taskId)
    end
```

### 逐步调用链

1. **消费入口**：`J/mq/consumer/TriggerKafkaUpstreamConsumer.consume`(L21) → `TriggerKafkaUpstreamServiceImpl.consume`(L109) → `consumeKafkaUpstream`(L113)：`runWithDefaultTenant`(L564，租户=1) → serviceId/serviceFunction 解析 → 非心跳消息 VIN 必须 17 位（`TriggerCommonUtils.isValidVin` L93）→ `parseTriggerServiceData`(L541，serviceData JSON 字符串) → `extractServiceBody`(L517，新结构 header/body，旧结构整体即 body) → `resolveMessageId`(L531，header.message_id) → `withKafkaMessageLock`(L496，Redisson `kafka-message:lock:{messageId}`，wait 6s/lease 30s) → `dispatchTriggerKafkaUpstream`(L141)：54→配置 ACK、55→事件、56→上传、57→心跳。**消费者 catch 全部异常仅记日志，不重投**（TriggerKafkaUpstreamConsumer L25-27）。
2. **事件上报**：`J/service/trigger/TriggerEventService.reportEvent`(L105，**刻意不开外层事务**：链路含 PingCode HTTP、轮询等待与 MQ 发布，长事务会占用 DB 连接) → `withEventLock`(L280，`event:lock:{eventId}` wait 6s/lease 30s) → `doReportEvent`(L109)：
   - 重复事件（eventId 已存在）：history `eventDuplicated` → `publishEventAck(DUPLICATED)` 发给**当前上报车辆** → 仍走 `ensurePingCodeIssue` + `createUploadTaskIfNeeded` 补偿。
   - 新事件：`resolveUploadPolicy`(L254，按 triggerId+triggerVersion 读 `trigger_def_version.upload_policy` 快照，缺版本→空策略) → 组装 TriggerEventDO（ACCEPTED、uploadTaskCreated=false、priority 默认 high、`normalizeVehicleState` L650 浮点归一 2 位小数）→ `fillHeartbeatSnapshot`(L301，从心跳表快照 vehicleType/softwareVersions) → `UploadRuleEnginePolicyService.resolvePolicy`(L80)。
   - **策略不记录事件**（`!allowsRecordEvent`）：只回 ack REJECTED_UPLOAD，事件与历史均不落库（L152-158）。
   - 否则：策略快照写入事件（uploadRuleEngineId + uploadRulePolicy，**后续建任务/补偿/重传都读快照不重新匹配**）→ insert → history `eventReported` → `ensurePingCodeIssue`(L417) → `createUploadTaskIfNeeded`(L175，失败不抛异常等定时补偿) → `publishEventAck(ACCEPTED, taskId)`。
3. **上传规则引擎匹配**：`J/service/trigger/UploadRuleEnginePolicyService.resolvePolicy`(L80，异常回落默认策略) → `matchPolicy`(L99) **三段漏斗**：①按 triggerId 反查 `trigger_upload_rule_engine_rule` 引用引擎；②`enabled=true` + JSONB 包含 `vehicle_types @> to_jsonb(array[车型])`；③生效周期（`resolveEffectiveSchedule` L159，规则级 sch 覆盖优先）+ 软件版本范围（`softwareVersionMatched` L172）逐条判定，多命中按 ID 最小取第一并 WARN。未命中→`systemDefaultPolicy`(L323)：只回传必要数据源 `NECESSARY_SENSORS = [vehicle_body, front_camera]`(L63)，次数大小不限。
4. **PingCode 建单**：`ensurePingCodeIssue`(L417)：已有 pingcodeId 跳过 → 策略 `allowsCreatePingcode` → `adc.pingcode.sync-enabled` → `pingCodeCreateReason`(L530，仅 critical/high 自动建单) → project-id 已配置 → `PINGCODE_EVENT_LOCK`(wait 2s/lease 30s，竞争失败走 `waitPingCodeIssue` L543 轮询 10×200ms) → 双检最新事件 → `pingCodeFeignClient.createBug`（POST /v1/project/work_items，标题 `Trigger事件-{eventId}-{triggerName}`，自定义属性：问题发生时间/测试车辆L4编队( Redis 反向缓存查选项 _id)/创建来源）→ 回写 pingcodeId/No/CreateReason。**创建时不指定责任人**；失败仅记 history 不阻断。
5. **建上传任务**：`J/service/trigger/TriggerUploadService.createUploadTask`(L122，@Transactional + `withUploadTaskCreateLock` L627 `upload-task:create:lock:{eventId}` wait 6s/lease 30s，**解锁注册在事务 afterCompletion** L643-650)：已有最新任务→`insertMissingUploadFiles` 补文件幂等返回；否则 `decideUpload`(L854)：
   - 读事件策略快照：`allowsUploadFile` → `retainFilesBySensors`(L964，**仅 .ebag 文件参与传感器过滤**：文件名含 lidar→lidar 白名单；含 camera→按传感器名匹配；其余→vehicle_body；非 ebag 直接保留) → `filterByTopicBlacklist`(L908) → `checkUploadQuota`(L897→PolicyService.checkQuota L369，纯读判定：usedCount+1 / usedSize+incomingSize 与上限比较，and/or 组合，REJECT 优先于 DEGRADE)。
   - DEGRADE 降级：只保留 `necessarySensors()` 文件，被砍文件以 SKIPPED 落库带 `_skip_reason`。
   - `doCreateUploadTask`(L143)：taskId=`task-{eventId}-{seq:04d}` → insert task(PENDING) → 文件按决策分 PENDING/SKIPPED 落库（唯一约束冲突捕获跳过）→ `syncRefEventFileStates`(L1482，引用事件最新任务文件状态复制，SKIPPED 不被覆盖) → 事件置 UPLOADING/REJECTED_UPLOAD → **`increaseUsage`(L220→PolicyService L400，upsert 配额用量与建任务同事务，回滚不白扣)** → `buildTriggerUploadPrefix`(L1757，`{root}/L4/{yyyyMMdd}/{vin}/{eventId}/`，root 默认 back_data/trigger_data) → `requestTriggerStsCredentials`(L1680→`BosUtil.getSessionToken` L229，ACL 限定 `bucket/prefix*`，权限 PutObject/AbortMultipartUpload/ListParts/CompleteMultipartUpload，时长默认 7200s) → `publishUploadAuth`(L1666，body 含 sts_credentials/bucket/region/endpoint/upload_prefix/files/upload_strategy 默认 max_concurrent=1,rate_limit_kbps=2048,part_size_mb=8,allow_cellular=true) → task 置 AUTHORIZED。**sts_meta_json 只存 access_key_id/expiration 等元数据，不存 secret/session_token**（L1922 注释）。

**事务边界**：reportEvent 无外层事务；createUploadTask 单事务（任务+文件+事件状态+配额用量同生共死）；PingCode HTTP 在事务外。
**数据去向**：PG trigger_event / trigger_event_history / trigger_upload_task / trigger_upload_file / trigger_upload_rule_quota_usage；Kafka 下行 upload/auth + event/ack；PingCode 工单；BOS STS 凭证。

## 流 2：上传状态回执 → 聚合 → 数据入湖 → 合并完成 → PingCode 责任人

### 时序图

```mermaid
sequenceDiagram
    participant V as 车端(直传BOS后)
    participant K as Kafka(上传上行 topic)
    participant UP as TriggerUploadService
    participant PG as PG(trigger_upload_*)
    participant MQ as RocketMQ adc_dm_data_lake_event_*
    participant DM as adc-data-management(合并模块)
    participant JOB as TriggerUploadTaskJob
    participant ES as TriggerEventService
    participant PC as PingCode
    V->>K: serviceId=56 func=2 单文件状态(oss_key/etag)
    K->>UP: updateSingleUploadStatus @Transactional+taskId锁
    UP->>PG: 文件置COMPLETED/FAILED + refreshTaskCounters
    UP->>UP: syncFileStatusToRelatedTasks(引用事件联动)
    UP->>UP: completeTaskIfAllFilesFinished(失败优先)
    V->>K: func=3 全量状态(success_files/failed_files)
    K->>UP: updateAllUploadStatus(兜底补文件状态,不信任allUploaded)
    UP->>PG: 全部终态且无失败→task COMPLETED(CAS)
    UP->>UP: completeEventAndDataFiles→event COMPLETED(仅最新任务)
    UP->>MQ: sendUploadCompletedMessage(tag=trigger-upload-completed)
    Note over UP,MQ: 任一文件缺oss_key→整体暂缓;发送成功才标记dataLakeSent
    MQ->>DM: 消费入湖,合并产出 dm_trigger_data
    JOB->>PG: markDataMergedScheduled(60s) countByEventId>0?
    JOB->>PG: CAS COMPLETED→MERGED + markEventMerged
    JOB->>ES: assignPingCodeAssignee(eventId)
    ES->>PC: patchWorkItem(责任人) + 条件更新防重
```

### 逐步调用链（`J/service/trigger/TriggerUploadService.java`，2178 行）

1. **单文件回执**：`updateSingleUploadStatus`(L446，@Transactional + `withUploadTaskStatusLock` L622 `upload-task:status:lock:{taskId}` wait 6s/lease -1 看门狗)：按 taskId+filePath 定位文件 → 写 ossBucket（缺省取 `bosProperties.triggerBucketName`）/ossKey/etag/fileSize → status=success→COMPLETED 否则 FAILED → `refreshTaskCounters`(L1071) → history `uploadFileStatus` → `syncFileStatusToRelatedTasks`(L1528，**跨事件同 filePath 联动，排除同事件其他 task**——重传新旧任务路径相同，旧任务迟到回执不得覆盖新任务 PENDING) → `completeTaskIfAllFilesFinished`(L1228)。
2. **全量回执**：`updateAllUploadStatus`(L473)：`applyFileStatusFallback`(L1032，只补非终态文件；Kafka 乱序时全量先于单文件到达，oss_key 暂缺仅 WARN) → refreshTaskCounters → `syncAllFileStatusToRelatedTasks`(L1564) → completeTaskIfAllFilesFinished。**不信任消息 allUploaded 标志，以 DB 文件全部终态为准**（L482 注释）。
3. **完成判定**：`completeTaskIfAllFilesFinished`(L1228)：**失败优先**——任一文件 FAILED 任务立即 FAILED（CAS notIn 终态）；无失败且全部终态且 completed>0 → COMPLETED（CAS）；全 SKIPPED 不聚合（事件保持 REJECTED_UPLOAD）→ `completeEventAndDataFiles`(L1381)。
4. **事件回写与入湖**：`completeEventAndDataFiles`(L1381)：事件置 COMPLETED 仅当**最新任务**（`isLatestTaskOfEvent` L835）且非 REJECTED_UPLOAD/COMPLETED/MERGED；**入湖不受最新任务限制**（旧任务已成功文件仍应入湖）→ `selectUnsentDataLakeFiles`(L1359，COMPLETED 且 dataLakeSent null/false) 非空 → `sendUploadCompletedMessage`(L1600)：
   - **task 级原子**：任一文件缺 oss_key → 整体暂缓（L1604-1612），等单文件回执补齐后由补偿任务重发。
   - 组装 `TriggerUploadCompletedMessage`（taskId/eventId/triggerId/triggerName/vehicleId=reportedVehicleId/vin/triggerTime/priority/pingcodeId/pingcodeNo/files[filePath,fileName,fileType,fileSize,ossPath=`bos://{bucket}/{key}`,etag]）→ `DataLakeEventProducer.sendTriggerUploadCompleted`(L29，RocketMQ destination=`{mqTopic}:trigger-upload-completed`，KEYS=taskId) → **发送成功才逐文件标记 dataLakeSent=true**；失败不标记等补偿（L1648-1651）。
5. **合并轮询**：`J/job/trigger/TriggerUploadTaskJob.markDataMergedScheduled`(L253，initialDelay 120s/fixedDelay 60s)：扫 7 天内 COMPLETED 任务（batch 500）→ `TriggerDataMapper.countByEventId`（**dm_trigger_data 由 adc-data-management 维护、同库共享，只读**）>0 → CAS COMPLETED→MERGED → `markEventMerged`(L1344，事件级终态幂等) → `TriggerEventService.assignPingCodeAssignee`(L492)。
6. **责任人分配（阶段2）**：`assignPingCodeAssignee`(L492)：事件 MERGED + 有 pingcodeId + assigneeId 为空 → `resolvePingCodeAssigneeId`(L716，`adc.pingcode.assignee-enabled` 开关 → `getTriggerOwnerMapping()`（owner-triggers 配置反转，同 trigger 多人取配置序第一）→ Redis `pingcodeMembersReverse` hash 姓名→userId) → `pingCodeFeignClient.patchWorkItem` → **条件更新 `isNull(pingcodeAssigneeId)` 防并发重复分配**；任一环节缺失不写库等下次补偿。
7. **补偿家族**（同 Job 类）：
   - `compensateUploadedFilesFromBosScheduled`(L50，45s/60s)：2 天内~10 分钟前、非终态任务 batch 50 → `compensateUploadedFilesFromBos`(L494)：PENDING 文件按 `upload_prefix+fileName` 反查 BOS `listObjects`（`findBosObject` L755 精确匹配 key），命中→补 COMPLETED/etag/size/dataLakeSent=false → 聚合。**车端已传但回执丢失的兜底**。
   - `repairUploadTaskStatusesScheduled`(L94，30s/30s)：batch 500 → `aggregateUploadTaskStatus`(L489)→`repairUploadTaskStatus`(L1141)：以文件表为准强制修正，**乐观条件 eq(旧状态) 防多节点覆盖**；MERGED 任务不受修正；EXPIRED/FAILED 不因部分完成回退 UPLOADING（防与 markExpiredTasks 互相翻转）。
   - `repairUploadEventStatusesScheduled`(L125，30s/30s)：非完成事件按最新任务聚合结果修正；`eventStatusMatchedTask`(L227) 定义任务→事件状态映射（EXPIRED→TIMEOUT/FAILED 均算匹配；全 SKIPPED PENDING→REJECTED_UPLOAD）。
   - `compensateDataLakeSendScheduled`(L184，90s/60s)：COMPLETED 且未入湖文件 group by taskId → 仅 COMPLETED 任务重新聚合触发入湖。
   - `markExpiredTasksScheduled`(L303，60s/60s)→`markExpiredTasks`(L2078)：sts_meta_json.expiration 过期且 UPLOADING/AUTHORIZED/PENDING → EXPIRED（文件已全终态则改走聚合）。**过期恢复只有两个入口**：车端 upload/auth ack（`handleUploadAuthAck` L1788，EXPIRED→UPLOADING 记 `uploadTaskResumed`）或重新签发 STS（`applyRefreshedStsMeta` L1952，EXPIRED→AUTHORIZED）。
   - `reconcileQuotaUsageScheduled`(L314，300s/1h)→`UploadRuleEnginePolicyService.reconcileQuotaUsage`(L519)：从 trigger_upload_file 重聚合实际用量修正配额漂移。
8. **手动入湖**：`manualSendDataLake`(L1412)：不等全部完成，将当前 COMPLETED 文件立即入湖（全量快照语义，后续自动入湖仍发完整列表）。
9. **重传**：`resendUploadAuth`(L256，任务级：只重发 PENDING/FAILED，无任务回落新建) / `resendUploadFiles`(L287，文件级：无视原状态，SKIPPED 也重置 PENDING) → `doResendFiles`(L314)：重签 STS → `resetFilesForResend`(L367，**必须重置否则 repair 立即打回 FAILED**) → 下发 upload/files → task AUTHORIZED/failedFiles=0 → 事件 UPLOADING。**多次重试落同一 taskId**（L252 注释）；历史「重新上传」新建任务的模式仍兼容（`findUploadTaskByEventId` L821 按 id 倒序取最新）。

**事务边界**：状态回执/聚合均 @Transactional + taskId Redisson 锁（解锁在事务 afterCompletion）；入湖 MQ 发送在事务内但**发送失败不回滚只不标记**，靠补偿重发（至少一次语义，下游按 taskId 幂等）。
**数据去向**：PG trigger_upload_file/task、trigger_event/history；RocketMQ `adc_dm_data_lake_event_*:trigger-upload-completed` → adc-data-management；共享表 dm_trigger_data（只读）；PingCode 责任人。

## 流 3：配置灰度/正式发布 → 串行单车下发 → ACK/重试/必达

### 时序图

```mermaid
sequenceDiagram
    participant FE as 管理端
    participant RS as TriggerReleaseService
    participant PG as PG(trigger_config_*)
    participant DP as TriggerDownlinkPublisher
    participant V as 车端
    participant JOB as TriggerConfigDeliveryJob
    FE->>RS: POST gray-release(configId,version,vehicleIds)
    RS->>PG: 版本置RELEASED + insert批次(GRAY_RUNNING,软件版本要求快照)
    RS->>PG: prepareStageDeliveries(每车一条gray_pending,回滚配置快照)
    RS->>RS: advanceNextConfigDelivery(批次锁)
    RS->>PG: 取第一辆pending(在线+版本匹配检查)
    RS->>DP: publishConfigPush(config/push full_config+checksum)
    DP->>V: Kafka config下行(serviceId=4,subFunc=0)
    V->>RS: serviceId=54 func=1 ACK(ackConfig)
    RS->>PG: success→gray_success / fail→markDeliveryRetryOrFinal
    RS->>RS: refreshReleaseStatus(阈值暂停/阶段完成判定)
    RS->>RS: advanceNextConfigDelivery(下一辆,串行)
    JOB->>RS: retryConfigDeliveries(5s,RETRY_PENDING到期)
    JOB->>RS: markConfigDeliveryTimeouts(30s,超30s未ACK)
    JOB->>RS: guaranteeUnsuccessfulDeliveries(1min,必达)
    FE->>RS: POST formal-release(同批次推进FORMAL,按车型纳管)
    FE->>RS: POST rollback(按每车回滚快照再下发,一次性不重试)
```

### 逐步调用链（`J/service/trigger/TriggerReleaseService.java`，1456 行）

1. **灰度发布**：`grayReleaseConfigVersion`(L113，@Transactional)：requireConfigVersion → **快照配置主表当前软件版本要求到批次**（softwareVersion/minSoftwareVersion/compareOperator，L115-121）→ releaseBatch 默认 `{configId}-v{version}-{yyyyMMddHHmmss}`（`defaultReleaseBatch` L975）唯一校验 → **过滤 VIN≠17 位车辆** → 版本置 RELEASED → insert 批次（GRAY_RUNNING、grayFailurePauseThreshold/grayRetryStrategy/grayEffectiveTime/grayTag）→ `prepareStageDeliveries`(L796) → `advanceNextConfigDelivery`(L1144)。
2. **准备下发记录**：`prepareStageDeliveries`(L796)：每车 deliveryId=`{batch}-{phase}-{vin}`，同批次同阶段同车复用重置；**灰度/正式阶段各自一条记录互不覆盖**；重试策略/生效时间按阶段快照到记录；**发布时快照该车当时生效配置（心跳 activeConfigId/Version）为 rollbackConfigId/rollbackVersion**（L831-833）；回滚阶段目标取 rollbackTargets 快照。
3. **串行推进**：`advanceNextConfigDelivery`(L1144，Redisson `config-release:advance:{batch}` wait 2s/lease 30s) → `doAdvanceNextConfigDelivery`(L1164)：批次非 running 返回 → **本阶段存在 in-flight 或 RETRY_PENDING 记录则不推进（同一时刻单车串行）** → 取 id 最小 pending → 离线检查（`resolveOnlineDeliveryVehicleHeartbeat` L1023）：离线→置本阶段 TIMEOUT+「车辆离线，跳过下发，待上线后自动补发」(L84，**该关键词被必达清理逻辑依赖不可改**) → 递归推进下一辆；软件版本不匹配（`isSoftwareVersionMatch` L1034）→同样 TIMEOUT 跳过 → 在线且匹配：快照 effectiveSoftwareVersion、messageId=UUID、置 running(phase)、sentAt → `publishConfigPush`(L900)：body 含 delivery_id/release_batch/config_id/version/**checksum**/gray_tag/**full_config**（`TriggerConfigService.writeConfigJson` L894 序列化，**与 checksum 计算共用同一字符串，车端可直接验签**）/effective_time/rollback_config_id/rollback_version → Kafka config/push。
4. **ACK 处理**：车端 serviceId=54 func=1 → `TriggerKafkaUpstreamServiceImpl.consumeTriggerConfig`(L154) → `ackConfig`(L590)：按 deliveryId 定位 → success→`deliveryStatus=success(phase)`+清 nextRetryAt；fail→`markDeliveryRetryOrFinal`(L1427，按 retryStrategyJson 判定 RETRY_PENDING+nextRetryAt 或终态 failed) → `refreshReleaseStatus`(L1089)：重算阶段 success/failure(含 timeout) 计数 → running 时：`matchPauseThreshold`(L1242，失败数/比例阈值)→暂停批次+`pauseInactiveDeliveries`(L1306)；阶段无 active 记录→ROLLBACK 直接 FINISHED，failed>0→failed(phase)，timeout>0→timeout(phase)，全成功→success(phase) → `advanceNextConfigDelivery` 推进下一辆 → `refreshVehicleDeliveryStats`(L1336，心跳表冗余下发统计)。
5. **超时/重试/必达**（`J/job/trigger/TriggerConfigDeliveryJob.java`）：
   - `markConfigDeliveryTimeoutScheduled`(30s)→`markConfigDeliveryTimeouts`(L617)：in-flight 且 sentAt 早于 now-`configDeliveryAckTimeoutSeconds`(默认30s) → markDeliveryRetryOrFinal(timeout)。
   - `retryConfigDeliveriesScheduled`(5s)→`retryConfigDeliveries`(L635)：RETRY_PENDING 且 nextRetryAt 到期 batch 100；批次结束/阶段已推进/重试耗尽跳过；retryCount+1、新 messageId、置 RETRYING → publishConfigPush。
   - `guaranteeConfigDeliveriesScheduled`(cron 每分钟)→`guaranteeUnsuccessfulDeliveries`(L672)：**必达**——MAX(id) GROUP BY vehicle_id 取每车最新 delivery → 仅 TIMEOUT 状态（FAILED 不重试）→ 在线 + 软件版本匹配 → `doGuaranteeSend`(L755，不检查批次状态，retryCount 归零重发，**保持超时终态不回退发布中**) → `cleanupOlderOfflineSkippedDeliveries`(L729，同车更早的「车辆离线」TIMEOUT 记录改文案「已被新配置取代」)。
   - `pickupNewVehiclesScheduled`(120s)→`pickupNewVehiclesForTypeReleases`(L362)：RUNNING 的 VEHICLE_TYPE 批次为心跳表新增匹配车辆建 delivery 并推进（正式阶段按车型纳管，排除黑名单）。
6. **正式发布**：`formalReleaseConfigVersion`(L174，@Transactional)：同批次 GRAY→FORMAL（已 FORMAL 拒绝）；正式参数缺省复制灰度；deliveryScope=VEHICLE_TYPE 时 `resolveVehicleIdsByType`(L443) 解析心跳表该车型全部车辆排除黑名单；阶段统计归零、灰度参数保留；无车辆直接 FORMAL_SUCCESS；`clearReleasePausedReason`(L894，updateById 忽略 null 需显式清空)。
7. **暂停/结束/回滚**：`pauseConfigRelease`(L251，仅 running 可暂停，回滚阶段不可暂停)；`finishConfigRelease`(L468，人工结束，未下发记录置「发布批次已人工结束」)；`rollbackConfigRelease`(L282，**须先结束发布**；每车目标取回滚前阶段记录快照的 rollbackConfigId/Version，缺快照跳过；批次进 ROLLBACK 阶段，**一次性下发不重试不暂停立即生效**，状态随 ACK 流转)。
8. **配置版本生产**（`J/service/trigger/TriggerConfigService.java`）：`createConfigVersions`(L218)→`createConfigVersion`(L462)：nextVersion → `buildConfigJson`(L498，triggers 段由 `buildTriggerItems` L521 按 trigger_def_version 快照组装，**不直接序列化实体**) → insert DRAFT → `syncChecksumFromStored`(L906，**从 DB 重读 config_json 算 SHA-256 回写**，保证与下发字符串一致) → 主表 currentVersion 更新。`importConfigVersion`(L224，JSON 导入重建元数据+`ensureTriggerDefsFromImport` L273 自动补建缺失规则定义)；`rollbackConfig`(L424，以目标版本内容新建 DRAFT 新版本，不改旧版本)。规则定义结构由 `TriggerDefSchemaValidator`(L33，networknt draft-07，classpath:schema/trigger-def.schema.json，Bean 初始化加载一次) 校验。

**事务边界**：灰度/正式/回滚发布单事务（批次+全部 delivery）；ACK/超时/重试无外层事务，单条 update + 计数重算；推进锁保证同批次串行。
**数据去向**：PG trigger_config_release / trigger_config_delivery / trigger_config_version / trigger_vehicle_heartbeat（统计冗余）；Kafka config/push、config/version_check。

## 流 4：外网打标台打点全链路（登录→开作业→打点→提交→筛选）

### 时序图

```mermaid
sequenceDiagram
    participant T as 外网打标人员(经adc-open网关)
    participant API as TagStationApiImpl(/rpc-api/collection/tagging-station)
    participant SS as TagStationServiceImpl
    participant RD as Redis(会话/打点/幂等/防爆破)
    participant PG as PG(dc_tag_*)
    participant OP as 运营(管理端)
    T->>API: login(accessCode, planNo)
    API->>SS: login
    SS->>RD: 防爆破检查(5次失败锁15min)
    SS->>PG: 校验访问码(存在/未停用/未过期)+计划进行中
    SS->>RD: 签发stationToken会话(TTL 8h滑动续期)
    T->>API: open-task(vehicleNo)
    API->>SS: openTask(白名单+日期范围校验)
    SS->>PG: TagTaskService.openTask(同计划+车+日:同码复用/异码互斥)
    T->>API: start(planItemId)
    SS->>RD: HSETNX running:{taskId} field=planItemId value=服务端毫秒
    T->>API: stop(clientRequestId)
    SS->>RD: SETNX幂等(48h) + 原子取出删除running
    SS->>PG: insert dc_tag_record(PENDING,服务端盖章,≤24h截断)
    SS->>PG: 作业计数+1/时间边界扩张(单条原子SQL)
    T->>API: submit
    SS->>RD: 忘关打点直接废弃(不落记录)回传明细ID
    SS->>PG: 作业置SUBMITTED
    OP->>PG: POST /record/batch-act confirm(1→2已筛选)
    Note over PG: 已筛选记录才参与CLIP匹配(流5)
```

### 逐步调用链（`J/service/tagging/TagStationServiceImpl.java`，580 行）

1. **login**(L108)：accessCode trim+大写 → `TagLoginLockRedisDAO.isLocked`（`dc:tag:station:login-fail:{code}`，连续失败≥5 锁 15min，计数键自带 TTL）→ 校验码存在/DISABLED/EXPIRED（状态或 expireTime）→ 计划存在且非 CLOSED → 任一失败 `loginFail`(L448) 记一次计数 → 成功清零计数、刷新 lastUsedTime（updater=码绑定打标人，**外网无平台登录态**）→ 签发 stationToken=UUID（`TagStationSessionRedisDAO.save`，`dc:tag:station:session:{token}` TTL 8h，**每次 get 滑动续期**）→ 返回计划信息+vehicleScope+日期范围。日志访问码脱敏 `maskCode`(L574)。
2. **openTask**(L176)：loadSession → 计划非 CLOSED → **vehicleNo 必须在 plan.vehicle_scope JSONB 白名单** → bizDate=服务端 Asia/Shanghai 当天且落在 [dateFrom,dateTo] → `TagTaskServiceImpl.openTask`(L36)：`selectRunningByPlanVehicleDate` 同计划+同车+同业务日唯一进行中作业——**同 accessCodeId 复用（断线重连续打），异码抛 TAG_TASK_OCCUPIED(31131) 互斥**；新建 task（RUNNING，taskName=`车编号 日期 打标人`，creator/updater=tagger）→ 作业绑定会话 → 返回 runningItems（Redis 进行中打点，供断线恢复按钮态）。
3. **panel**(L221)：按计划明细 `selectListByPlanId`（sort_order,id 升序）→ 按 categoryCode 分组还原目录树（categoryPath JSONB 快照）。管理端另有 `TagPanelServiceImpl.getPanel`(L36)：按 vehicleNo+bizDate **跨进行中计划合并去重**（`selectListByVehicleAndDate`，(tagCode,tagValue) 保留首条），@PermitAll+@TenantIgnore。
4. **start**(L262)：requireRunningTask + requirePlanItem（明细属于本计划）→ startMillis=服务端当前毫秒 → `TagRunningRedisDAO.startIfAbsent`（**HSETNX `dc:tag:station:running:{taskId}` field=planItemId**，同按钮并发只有一次成功，其余 TAG_RECORD_RUNNING_CONFLICT 31155）。**进行中打点是易失运行态不落库**，服务重启由前端离线重放兜底。
5. **stop**(L283)：`TagIdempotencyRedisDAO.tryAcquire`（SETNX `dc:tag:record:client-req:{clientRequestId}` TTL 48h，重放直接返回 duplicate）→ `TagRunningRedisDAO.stop` 原子取出删除（无打点→31156）→ endMillis 服务端盖章：end≤start 则 start+1；**超 24h（忘关）按上限截断**（与 dc_tag_record CHECK 约束一致）→ `buildRecord`(L515)：insert dc_tag_record（**PENDING 待筛选**、inputMode=REALTIME、bizDate=start 自然日/endBizDate=end-1 自然日、clientExt 存 clientRequestId/客户端时刻/时钟偏移）→ `TagTaskRepository.updateRecordCount(+1)`（XML `GREATEST(0, record_count+delta)` 原子）+ `expandRecordTimeBounds`（XML COALESCE/LEAST/GREATEST 单条 UPDATE 防并发丢更新）。
6. **addManualRecord**(L321)：显式起止校验（end>start 且≤24h，否则 31154）→ 幂等 → `existsIdenticalActive` 同作业完全相同有效记录去重 → inputMode=MANUAL 落库。
7. **deleteRecord**(L366)：幂等 → 记录不存在**或不属于本作业**同等处理（防外网凭 recordId 探测）→ **CONFIRMED 已筛选记录禁删**（可能已参与 CLIP 匹配，交运营管理端作废）→ 软删 + 计数-1；**作业时间边界只扩张不回收**。
8. **submit**(L397)：遍历 Redis 进行中打点——**忘关的直接废弃不落记录**（时长过长会匹配大量无用 CLIP），回传 discardedPlanItemIds 让前端提醒 → clear running → 作业置 SUBMITTED+submitTime+remark → 返回有效记录数（PENDING+CONFIRMED）。
9. **logout**(L435)：清 running + 删会话。
10. **运营筛选**：`TagRecordServiceImpl.batchAct`(L66)：action 枚举化（`TagRecordActEnum`：confirm 1→2 / withdraw 2→1 / invalidate 1,2→3），batch≤500，`batchUpdateStatus`（XML：只改允许源状态行，返回实际改动行数）。**状态变更不触发 CLIP 匹配**（匹配由 clip 到达/手动重匹配驱动，读时取已筛选记录）。记录页按目录筛选：`getRecordPage`(L44) categoryCode→`TagTreeRpcManager.listDescendantTagCodes`（mining TagTreeApi）展开下推，**展开为空直接返回空页**（防空 IN 退化全表查询）。
11. **计划管理**：`TagPlanServiceImpl.createPlan`(L52，@Transactional)：明细/白名单/日期校验 → planNo=32 位 URL-safe UUID（兼作共享链接令牌）→ RUNNING(2) → 明细逐条插入 sortOrder 补号。`updatePlan`(L79)：**复活式覆盖明细**——先软删全部，再按 (planId,tagCode,tagValue) 唯一键复活旧行（`reviveById`）或插新行，**保证 plan_item_id 稳定**（记录溯源不断链）；planNo/planStatus 不随修改变更。`resetPlanLink`(L146) 生成新 planNo 使旧 URL 失效。`closeExpiredPlans`(L137) 由 `TagPlanExpireJob`（每天 00:05）驱动。

**事务边界**：打标台单条操作无显式事务（insert record + 两条原子 UPDATE 计数/边界，各自单 SQL 原子）；计划创建/更新 @Transactional。
**数据去向**：PG dc_tag_task / dc_tag_record / dc_tag_plan / dc_tag_plan_item / dc_tag_access_code；Redis 会话/打点/幂等/防爆破四类键。

## 流 5：CLIP 标准化回调 → 台账 → 匹配引擎 → 写 mining 标签结果

### 时序图

```mermaid
sequenceDiagram
    participant MQ as RocketMQ(adc_dm_data_lake_event_*:clip-standardize-callback)
    participant CC as ClipStandardizeCallbackConsumer
    participant CS as TagClipServiceImpl
    participant LK as TagClipMatchLockManager(Redisson)
    participant PG as PG dc_tag_clip/dc_tag_record
    participant EN as ClipMatchEngine
    participant RPC as TagResultRpcManager
    participant MI as adc-data-mining(TagResultApi Feign)
    MQ->>CC: pipeline_item_finished 报文
    CC->>CS: handleClipCallback(body, msgId)
    CS->>CS: 非SUCCEEDED跳过; item_key三处交叉校验
    CS->>CS: ClipNoParser.parse(车编号/日期/起止毫秒)
    CS->>LK: execute(clipNo) 锁(wait30s,看门狗)
    CS->>PG: selectByClipId 幂等(MATCHED/NO_HIT跳过)
    CS->>PG: insert/更新台账(PENDING, msg_body留痕)
    CS->>EN: match(clip, CLIP_ARRIVED)
    EN->>PG: selectMatchCandidates(同车+status=2+毫秒正重叠)
    EN->>EN: 交集→按(tagCode,tagValue)分组→合并覆盖段
    EN->>EN: 每段一行:主贡献记录+source_ext+计划版本快照
    EN-->>CS: ClipMatchResultDTO(只算不写)
    CS->>RPC: deleteByClip(先删DC_MANUAL+DC_HISTORY_MANUAL)
    RPC->>MI: deleteByEntity(entityType=CLIP,source限定)
    CS->>RPC: writeResults
    RPC->>MI: createTagResult(批量,taggerKey=source编码)
    CS->>PG: 台账回填MATCHED/NO_HIT+matchTagCount
    alt RuntimeException(多为RPC失败)
        CS->>PG: markFailed(FAILED+原因截断512)
        CS-->>CC: 抛出→FAILURE重投(≤16次)
    end
```

### 逐步调用链

1. **消费**：`J/mq/consumer/ClipStandardizeCallbackConsumer.consume`(L35)：topic=`${adc.data-lake.mq-topic}`、tag=`${adc.data-lake.mq-clip-tag:clip-standardize-callback}`、group=`${adc.data-lake.mq-consumer-group}` → UTF-8 解码原文交 Service。`retryOrFail`(L54)：**未取得匹配锁的三类错误（31180 BUSY/31181 INTERRUPTED/31182 LOCK_UNAVAILABLE）无条件 FAILURE 重投**（可能尚未落台账，不能按业务上限丢弃）；其余 RuntimeException 投递次数>`mqClipTagMaxRetry`(默认16)→回 SUCCESS 终止（台账已标 FAILED），否则 FAILURE 重投，**重跑走先删后写保证幂等**。
2. **解析与校验**：`J/service/tagging/TagClipServiceImpl.handleClipCallback`(L80)：JsonUtils 解析 `ClipStandardizeCallbackMessage`（clip_standardize 流水线 pipeline_item_finished 事件，@JsonIgnoreProperties 忽略 artifacts 等大块）→ 非 SUCCEEDED 跳过 → `resolveClipNo`(L149)：**item_key 为权威，与 inputs.clip_no/outputs.clip_no 交叉校验，全缺或任一冲突判永久错误丢弃，绝不静默取其一** → `ClipNoParser.parse`(L44)：`clip_{车编号}_{yyyyMMdd}_{起始17位}_{结束17位}`，**车编号自带下划线故从尾部固定段位反推**，Asia/Shanghai 毫秒，end≤start 抛异常；解析失败丢弃不重试。
3. **锁内落台账**：`TagClipMatchLockManager.execute`(L24，Redisson `collection:tagging:clip:match:{clipId}`，tryLock wait 30s **不设租期靠看门狗**；中断→31181、锁服务异常→31182、竞争失败→31180) → `handleResolvedCallback`(L108)：`selectByClipId` 已 MATCHED/NO_HIT **幂等跳过**；已存在未成功→刷新 msgBody/receiveTime/msgId 重跑；不存在→insert dc_tag_clip（PENDING、vehicleNo/bizDate/startTime/endTime/durationMs 来自名字解析、clipSource=pipeline_name、creator/updater=system）。
4. **匹配引擎**（`J/service/tagging/support/ClipMatchEngine.match` L76，**只算不写**）四步：
   - ①粗筛：`TagRecordRepository.selectMatchCandidates`（`R/mapper/tagging/TagRecordMapper.xml` L8：`record_status=2 AND deleted=0 AND vehicle_no=? AND start_time<clipEnd AND end_time>clipStart`，**绝对毫秒半开区间正重叠，不用业务日期，允许跨零点，首尾相接不命中**；部分索引 idx_dc_tag_record_match）。无候选→NO_HIT。
   - ②逐条交集：`intersect`(L127) `[max(clip.start,rec.start), min(clip.end,rec.end))` 长度>0 才留，按 (tagCode,tagValue) 分组（`\u0001` 分隔防键碰撞）。
   - ③组内合并：`mergeSegments`(L145) 按交集开始升序，相接/重叠并为一段，**有空档拆多行绝不外扩**。
   - ④每段一行：`buildResultRow`(L180)：**主贡献记录=段内重叠最长者（并列取 id 最小，结果稳定可复现）**；source_id=主记录 id；source_ext JSON 记 primaryRecordId/段起止/totalOverlapMs/coverageRatio(段长÷CLIP时长,4位小数)/matchTrigger/rematchReason/全量贡献 records；**source=result_source=DC_MANUAL**（主记录 creator=`history_import` 时 **DC_HISTORY_MANUAL**，`resolveSource` L241）；**tagger_key=source 编码占位**（本链路无 tagger 注册表打标器，L226-228）；**tag_tree_version=主记录所属计划快照版本**（`resolvePlanVersion` L246，批内 ConcurrentMap 缓存；计划缺失返回 null 交 mining 回退当前上线版本）；creator/updater=主记录打标人（保留人工归属）；confidence 恒 1.0。
5. **先删后写**：`matchAndWriteLocked`(L264)：`TagResultRpcManager.deleteByClip`(L70，**只删 OWNED_SOURCES=[DC_MANUAL, DC_HISTORY_MANUAL] 两个来源，不碰 AI/挖掘等其他来源行**；mining 侧 entity_type+entity_id+source 限定责任边界) → `writeResults`(L41，空列表跳过 RPC；`tagResultApi.createTagResult` 批量；CommonResult 失败/异常统一转 **TAG_RESULT_RPC_FAILED 31190**，不让 Feign 原始异常穿透) → 台账回填 matchStatus/matchTime/matchTagCount/matchError。
6. **失败语义**：RuntimeException → `markFailed`(L365，FAILED+原因截断 512，标记本身出错只记日志不掩盖原始异常) → 抛出触发 MQ 重投。
7. **详情查询**：`getClipDetail`(L185)：`resolveResultPartitionRange`(L405) **只查最近一次匹配时间所在季度**（matchTime→receiveTime→createTime 锚点），保证 mining infra_tag_result 分区表只命中一个分区；`listByClip` 只返回本链路两个来源的结果。

**事务边界**：无 DB 事务包裹跨服务写入；**幂等靠「台账状态检查 + clip 级 Redisson 锁 + mining 先删后写」**；台账与 mining 结果非原子（RPC 失败台账 FAILED 重投修复）。
**数据去向**：PG dc_tag_clip（台账）；mining PG infra_tag_result（经 Feign，source=DC_MANUAL/DC_HISTORY_MANUAL，entity_type=CLIP，entity_id=clip 全名）。

## 流 6：手动重匹配与批量匹配任务

### 时序图（批量）

```mermaid
sequenceDiagram
    participant FE as 管理端
    participant CS as TagClipServiceImpl
    participant BM as TagClipBatchTaskManager
    participant RD as Redis(全局锁/任务锁/进度)
    participant WK as workers线程池(4)
    participant EN as ClipMatchEngine+TagResultRpcManager
    FE->>CS: POST /clip/batch-match(条件)
    CS->>BM: submit(task)
    BM->>RD: GLOBAL_LOCK已锁?→31177 BUSY
    BM->>RD: save进度(QUEUED,TTL7天)
    BM-->>FE: 返回独立快照taskId
    BM->>BM: coordinator(1线程) execute
    BM->>RD: tryLock全局锁+任务owner锁
    BM->>RD: 置RUNNING
    loop keyset分页(lastId<upperId,每批500)
        BM->>WK: matchAsync×N(队列容量=500,AbortPolicy)
        WK->>EN: doMatchAndWrite(MANUAL_REMATCH,planVersionCache)
        BM->>BM: awaitBatch(全部结束才下一批)
        BM->>RD: 累计processed/matched/noHit/failed+lastId save
    end
    BM->>RD: COMPLETED/FAILED + 释放锁
    FE->>CS: GET /clip/batch-match-task?taskId
    CS->>BM: get(RUNNING但owner锁已失→重读→判INTERRUPTED)
```

### 逐步调用链

1. **手动重匹配**：`TagClipServiceImpl.rematch`(L199)：ids 去重≤200（超限 31173）→ reason 缺省=`{当前操作人}重算`（`TriggerOperatorResolver.currentOperatorName`）→ 逐条 `doMatchAndWrite`(L258，clip 锁内 matchAndWriteLocked，trigger=MANUAL_REMATCH)：**31180 BUSY→conflictCount，其他异常→failedCount，单条失败不阻断其余**（部分成功语义，失败原因已落台账 match_error）。
2. **批量提交**：`submitBatchMatch`(L299)：条件必填（31176）→ `TagClipBatchTaskManager.submit`(L64)：taskId=UUID、QUEUED、lastId=0 → **全局锁 `collection:tagging:clip:batch:running` 已锁→31177**（集群同一时刻只跑一个批量任务）→ save 进度（Redis bucket `collection:tagging:clip:batch:task:{taskId}`，StringCodec，**TTL 7 天**）→ **返回 JSON 深拷贝独立快照**（防后台线程改 HTTP 正在序列化的对象）→ coordinator（1 线程 SynchronousQueue AbortPolicy）异步 execute。
3. **执行**：`execute`(L88)：tryLock 全局锁 + 任务 owner 锁（`...batch:owner:{taskId}`）→ RUNNING → `runBatchMatch`(L312)：`selectMaxId` 快照上界 → **keyset 分页**（`selectMatchBatch(query,lastId,upperId,BATCH_SIZE=500)`，条件按每批读取时判断并非提交时快照，已匹配/无命中也重跑）→ 批内共享 planVersionCache（ConcurrentHashMap）→ 逐条 `matchAsync`（workers 4 线程 ArrayBlockingQueue(500) AbortPolicy）→ **finally awaitBatch 等全部结束才推进下一批**（提交被拒绝也不提前释放锁）→ 逐 future 累计 processed/matched/noHit/failed → lastId=批末 id → save 进度。线程中断→31181。
4. **进度查询**：`get`(L131)：taskId 正则校验 → 读 bucket → **RUNNING 或 QUEUED 超 60s 且 owner 锁已失→先重读**（防恰好完成释放锁误判）→ 仍 RUNNING/QUEUED 则置 INTERRUPTED（「执行实例已停止，进度仅包含已完成批次；请按原条件重新提交」，**不自动断点续跑**）。
5. **资源上限**：`J/enums/tagging/TagClipMatchPolicyEnum.java`：BATCH_SIZE=500、WORKER_THREADS=4、COORDINATOR_THREADS=1、RETENTION_DAYS=7、QUEUED_TIMEOUT_MILLIS=60000、LOCK_WAIT_SECONDS=30、ERROR_LENGTH=512。`@PreDestroy` 优雅停机检查（SHUTDOWN_CHECK_SECONDS=30）。

**事务边界**：无 DB 事务；单 clip 粒度锁 + 先删后写幂等；批量任务互斥靠 Redis 全局锁。
**数据去向**：Redis 进度/锁；PG dc_tag_clip 状态回填；mining infra_tag_result 重写。

## 附录：车端上行/下行协议速查（`J/service/trigger/TriggerDownlinkPublisher.java`）

| 方向 | serviceId | subFunc/serviceFunction | 消息 | 处理入口 |
|---|---|---|---|---|
| 上行 | 54 | 1 | 配置 ACK | TriggerReleaseService.ackConfig |
| 上行 | 54 | 3 | 配置版本校验响应 | 仅记日志 |
| 上行 | 55 | 0 | 事件上报 | TriggerEventService.reportEvent |
| 上行 | 56 | 1 | 上传授权 ACK | TriggerUploadService.handleUploadAuthAck |
| 上行 | 56 | 2 | 单文件状态 | updateSingleUploadStatus |
| 上行 | 56 | 3 | 全量状态 | updateAllUploadStatus |
| 上行 | 56 | 4 | Token 刷新请求 | handleTokenRefreshRequest |
| 上行 | 56 | 6 | 拉取待上传列表 | handleUploadFilesRequest |
| 上行 | 57 | 0 | 心跳 | upsertVehicleHeartbeat |
| 下行 | 4 | 0 / 2 | config/push / config/version_check | mqTopicConfigDownlink |
| 下行 | 5 | 1 | event/ack | mqTopicEventDownlink |
| 下行 | 6 | 0 / 5 / 7 | upload/auth / token/refresh / upload/files | mqTopicUploadDownlink |

下行信封：`{vin, eventId:0, timestamp, source:"TRIGGER", tid, serviceId, subFunc, body:JSON字符串}`；body 为数组时（upload/files）用信封 tid 回传上行 message_id；发布失败重试 3 次（DOWNLINK_MAX_ATTEMPTS）。
车端拉取列表（`handleUploadFilesRequest` L1848）：默认 5 任务上限 20；每任务 Redis 原子计数**最多下发 3 次**（`tryIncrementDeliverCount` L1969，TTL 7 天）；只下发事件最新任务；每任务重签 STS；无任务也回空数组让车端清残留进度。
心跳（`upsertVehicleHeartbeat` L198）：VIN 兜底解析；`vehicle-heartbeat:lock:{vin}` 锁；app_version 字符串 `ADCU1:3.0.4_test8,...` 解析为模块→版本 map（`resolveSoftwareVersions` L345）；在离线以**服务端 receiveTime** 为基准；配置切换记 previousConfigId/Version；离线判定由 `TriggerVehicleHeartbeatJob`（5s 扫描，**16s 无心跳置 OFFLINE**，CAS 防并发）；在离线事件写独立日志文件供 SLS 采集（`TriggerVehicleHeartbeatLogService`）。
