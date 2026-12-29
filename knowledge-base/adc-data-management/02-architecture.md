# 02 — 架构与横切机制（adc-data-management）

> 路径约定见 [AGENT.md](AGENT.md)。行号为勘探快照，定位以类名/方法名为准。

## 1. 分层与入口

```mermaid
flowchart LR
    subgraph 入口
        FE[adc-portal-admin / cloud_viewer]
        BOS[BOS 事件 webhook]
        MQ[RocketMQ 入湖 topic]
        WS[边缘 agent WebSocket]
        RPC[Feign 入站 /rpc-api/data]
        JOB[@Scheduled 9 Job]
    end
    subgraph 服务
        C[controller/admin + rpc]
        S[service/* 业务域]
        ST[mq/consumer/strategy 11 策略]
        DJ[service/datajob 作业域]
    end
    subgraph 基础设施
        PG[(PG dm_* / datajob / rt_task_events)]
        SR[(StarRocks 外部只读 ×2)]
        RD[(Redis Redisson)]
        OSS[BOS / OSS / S3]
        OUT[Feign 出站: mining / pipeline / portal / logsim / adc-gw / PingCode]
    end
    FE --> C --> S
    BOS --> C
    MQ --> ST --> S
    WS --> DJ
    RPC --> C
    JOB --> S
    S --> PG & RD & OSS & OUT
    S --> SR
    DJ --> PG & RD
```

- **Controller → Service → Mapper** 直连为主（与 mining 的 Repository 层不同，本服务仅 `rt_task_events` 走 `J/repository/`）。
- MQ 策略（`J/mq/consumer/strategy/`）是入湖/回调链路的真正业务入口，Controller 只做 webhook 收单转 MQ。
- datajob 域自成体系（`J/service/datajob/`：entity 自管 tenantId/审计、infrastructure/RocketMqSender、WS handler、mq/JobStatusHandleListen），复刻 autodrive-data-platform。

## 2. 数据源决策

- **PG 单数据源**：MyBatis-Plus + Hikari，全部 `dm_*`、datajob 5 表、`rt_task_events`、`user_layout_config`。`R/application.yaml` mybatis-plus：id-type NONE（`@KeySequence("dm_*_seq")` 序列优先）、逻辑删 1/0、encryptor 密码硬编码（敏感，占位 `<ENCRYPTOR_PASSWORD>`）。
- **StarRocks 外部只读**：`J/dal/dataobject/history/DwdPingcodeBosMapHiDO.java`、`OdsBosSliceFullDiDO.java`，由外部 ETL 产出，本服务只读；列入 `adc.tenant.ignore-tables`。
- **TIMESTAMPTZ 兼容**：`J/framework/mybatis/PostgresLocalDateTimeTypeHandler.java`（MybatisPlusConfiguration 注册）。
- **jsonb 映射**：`J/framework/mybatis/PostgresJsonbStringListTypeHandler.java`——`dm_clip_frame.frame_ids` List<String>；DO 需 `@TableName(autoResultMap=true)` + `@TableField(typeHandler=...)`。`dm_clip.label_status`、`dm_dataset_item.payload` 等 jsonb 以 String 承载、SQL 侧 `jsonb_set` 原子操作。

## 3. 存储路径归一化（写库前拦截）

`J/framework/mybatis/core/StoragePathInterceptor.java`：MyBatis insert/update 拦截器，扫描 `@NormalizeStoragePath` 注解字段（Class 级缓存 + Map/Collection 递归），统一：
- `bos://` → `bos:/`（单斜杠）；`oss://`、`s3://` 保留双斜杠 scheme；
- 目录路径补尾斜杠。
配套 `BosUtil.normalizePrefix`(L553)、`J/util/StoragePathUtil.java`。**业务代码不要手拼存储路径**。

## 4. 并发防护三件套

| 机制 | 实现 | 典型场景 |
|---|---|---|
| Redisson 分布式锁 | `J/dal/redis/RedisKeyConstants.java` 全量 `dm:lock:*` 键 | 入湖去重（storage-path/filePath/bag-file）、标准化产物（artifact:{clipId}:{type}:{name}）、GT 回传（label-callback:{clipNo}:{taskType}）、数据集创建（create:source / create:gt-task）、版本发布（dataset:version → dataset:items 锁序）、跨云同步（sync:task:{tenantId}:{versionId}:{targetRegion}）、帧刷数全局锁 |
| DB 状态 CAS | Mapper 条件 UPDATE（影响行数判定） | `casFreeze`（BUILDING→RELEASED）、`casPendingToRunning`/`casQueuedToPending`/`casMarkFailed`（导入）、`updateStatusGuarded`/`updateTerminalStatusBatch`（同步）、`updateMiningRound` CAST INTEGER 单调 |
| 行锁 FOR UPDATE | `DatasetSyncTaskMapper.lockByIdForUpdate`(L118)、datajob `lockByReqJobIdForUpdate` | 同步计数刷新（本链路唯一必须事务）、req job 查重 |

锁参数惯例：tryLock(wait, lease)；lease=-1 启用看门狗（版本发布、同步任务、帧刷数）；wait=0 快速失败（创建幂等、bag-file）。**定时任务锁仅降噪**：`J/job/aop/ScheduledTaskLockAspect.java` 给所有 @Scheduled 加 `lock:scheduled:Class#method` tryLock(0,55s)，`@RunOnEveryNode` 豁免；正确性另靠 DB CAS/业务锁。

## 5. 事务模式

- **self 注入独立事务方法**：`DatasetServiceImpl.self.createDatasetInTransaction`(L347)、`DatasetImportServiceImpl.self.processPageInTransaction`(L612)、`DatasetVersionServiceImpl.self.finalizeReleaseInTx`(L357)——规避同类自调用 @Transactional/@Async AOP 失效。
- **事务外重 IO**：`releaseVersion`(L251) 无 @Transactional，Parquet 写 BOS 在锁内事务外，成功后才 CAS 冻结；`BosDatasetAssetWriter.write`(L150) 全程无事务。
- **afterCommit 异步提交**：数据集创建事务提交后 `submitAsync` 导入任务（DatasetServiceImpl L442）；版本创建锁 afterCompletion 延迟释放防裸 DuplicateKey。
- **TransactionTemplate 编程式**：跨云同步任务创建/收敛（DatasetSyncServiceImpl）、逐条独立事务语义。
- **@Retryable**：`ClipService.triggerStandardize`(L121 接口声明，3 次、2s×2.5 退避，recover=triggerStandardizeRecover L850)、triggerCameraLossy(L857，响应超时不重试)、SliceDataServiceImpl.triggerClipPipeline(L440，recover L479)。

## 6. 线程池（按域隔离）

`J/infrastructure/config/ThreadPoolConfig.java`：

| Bean | core/max/queue | 拒绝策略 | 用途 |
|---|---|---|---|
| taskExecutor | 10/50/200 | CallerRuns | 通用异步 |
| datasetAssetUploadExecutor | 3/12/100 | — | 资产三对象并行上传 |
| dingTalkAlertExecutor | 1/2/200 | — | 钉钉告警 |
| simPreheatExecutor | 1/2/200 | — | 仿真预热触发 |
| clipFrameBackfillExecutor | 1/1/0 | Abort | 帧刷数提交（单飞） |
| datasetSyncDetailExecutor | 1/2/50 | — | 同步明细异步插入 |

`J/infrastructure/config/DatasetImportThreadPoolConfig.java`：datasetImportExecutor 4/8/100 **Abort**（导入背压）。
`J/framework/viz/config/VizExecutorConfig.java`：vizSegmentExecutor 16、vizImageExecutor 8（viz 字节流并行）。
帧刷数内部另有 workerPool（默认 4 并发、queue 200、CallerRuns 背压，`ClipFrameBackfillServiceImpl.doBackfill` L135）。

## 7. 多租户与鉴权

- 框架：adc-framework tenant（TenantBaseDO 自动 tenant_id + 拦截器）。`adc.tenant.enable=true`。
- **ignore-urls**（`R/application.yaml` L161-172）：标注回传、GT batchAdd/getByTaskType、`/admin-api/data/viz/**`、`/admin-api/data/auto-slice/**`、`/admin-api/data/dataset-sync/internal/**`。
- **ignore-tables**（L173-179）：dwd_pingcode_bos_map_hi、ods_bos_slice_full_di、dm_artifact_lineage、dm_clip_bag_file_ref、dm_dataset_lineage、dm_dataset_item（6 张无 tenant_id 表）。
- 跨租户工具：`@TenantIgnore`（ClipRpcController、BosEventController、viz 等）、`TenantUtils.executeIgnore`（同步回调租户反查、GT probe、帧刷数读侧）。
- `J/framework/security/config/SecurityConfiguration.java`：permitAll swagger/druid/actuator、`ApiConstants.PREFIX + "/**"`（/rpc-api/data）、`/admin-api/data-lake/bos/**`（**遗留规则，与实际 BosEventController `/data/bos` 前缀不匹配**，实际放行靠方法级 @PermitAll）、`/admin-api/data/auto-slice/**`、`/ws/**`。
- 入湖租户解析：`J/framework/datalake/DataLakeTenantResolver.java` 按 bucket+path 判 l2/l4（DataLakeProperties：defaultTenantId=1、l2TenantId=2、l4TenantId=1）。

## 8. 可观测性与告警

- **TraceId**：`J/framework/trace/TraceIdFilter.java` + `TraceIdAspect.java`（MDC tid；定时任务切面补默认租户+tid）。
- **日志**：logback-spring.xml，`/app/logs/adc-data-management.log`；`dal.mysql` DEBUG（SQL 日志）。
- **钉钉告警**：`J/framework/dingtalk/DingTalkAlertSender.java`，`adc.data.biz.ding-talk.*`（webhook/secret 占位，enabled 默认 false）。
- **Feign 日志**：`J/infrastructure/config/FeignLoggerConfig.java`。
- **健康/文档**：actuator、springdoc + knife4j 全放行。

## 9. 边缘通道（datajob）

- `WebSocketConfig`（`J/service/datajob/`）端点 `/ws/v1/data-slice-agent`(L26)；`AgentWebSocketAuthInterceptor` 校验 `adc.datajob.ws-auth-tokens`；`AgentWebSocketHandler` → `AgentMessDispatcher.receive`(L33) → 4 个 Report*Handler（RawData/SceneResult/JobAck/AgentSignIn）；`AgentSessionManager` 维护会话（connNode 记录节点，故 DataJobRecoveryJob 需 @RunOnEveryNode 只恢复本节点会话）。
- 状态跟进走延迟 MQ：`JobStatusHandleListen`（topic `adc.datajob.mq-topic-job-status-follow`，默认 job-status-follow）+ `RocketMqSender.syncDelaySendWithKey`(L44)，延迟级别 SEC_1..HOUR_2 向上取整。