# 06 — 数据流：MQ / 定时任务 / Feign / 存储 / Redis（adc-data-management）

> 路径约定见 [AGENT.md](AGENT.md)。行号为勘探快照，定位以类名/方法名为准。

## 1. RocketMQ 拓扑

### 1.1 入湖主 topic（`J/framework/datalake/config/DataLakeProperties.java`，前缀 `adc.data-lake`）

- topic：`${adc.data-lake.mq-topic}`，默认 `adc_dm_data_lake_event_test`
- 消费组：`${adc.data-lake.mq-consumer-group}`，默认 `CID-ADC-DM-GROUP`
- 消费者：`J/mq/consumer/DataLakeEventConsumer.java` → `DataLakeEventConsumerStrategyFactory` 按 **tag** 路由策略（`J/mq/consumer/strategy/`）。
- 生产者：`J/mq/producer/DataLakeEventProducer.java`；producer group = `{spring.application.name}_PRODUCER`（R/application.yaml）。
- **与 adc-data-mining 消费同一 topic**（mining 侧消费 clip 相关 tag 做标签缺口登记）。

| tag | 方向 | 策略/方法（consume 行号） | 语义 |
|---|---|---|---|
| slice-data-create | 自产自消 | SliceDataCreateConsumerStrategy(L33) | 切片文件登记 |
| slice-data-created | **只发不消** | Producer L42 | 出站通知（登记完成） |
| raw-data-create | 自产自消 | RawDataCreateConsumerStrategy(L33)→RawDataIngestService.ingest | 原始数据入湖 |
| raw-data-created | **只发不消** | Producer L63 | 出站通知 |
| slice-data-unzip | 自产自消 | SliceDataUnzipConsumerStrategy(L68/buildCreatedMessage L204/parseVizTypes L244) | 解压完成→发 created+viz 类型 |
| mcap-convert-pipeline-create | 自产自消 | McapConvertPipelineCreateConsumerStrategy(L75/buildVizData L131/updatePingCodeWithVizUrl L226/generateFoxgloveUrl L392) | mcap 转换流水线+dm_viz_data+Foxglove 链接回贴 |
| viz-data-created | **只发不消** | Producer L74 | 出站通知（viz 产物就绪） |
| clip-segment-callback | **外部生产**(pipeline-platform) | ClipSegmentConsumerStrategy(L128) | 切分回调建 clip（05 流 1） |
| clip-standardize-callback | **外部生产**(pipeline-platform) | ClipStandardizeCallbackConsumerStrategy(L75) | 标准化回调（05 流 2） |
| clip-artifact-register | 自产自消 | ClipArtifactRegisterConsumerStrategy(L54) | 产物登记 |
| clip-gt-artifact | 自产自消 | ClipGtCopyConsumerStrategy(L34)；Producer L85 | GT 登记/拷贝（05 流 3） |
| trigger-upload-completed | 自产自消 | TriggerUploadCompletedConsumerStrategy(L66) | 触发包上传完成→dm_trigger_data+Redis uploaded_ebag |
| trigger_ebag_merge | 自产自消 | TriggerDataMergeBagConsumerStrategy(L77) | ebag 合并流水线（ebagMergePipelineId） |
| dataset-sync | **外部生产**(流水线 Worker) | DatasetSyncProgressConsumerStrategy(L36)→consumeBatchTerminal | 跨云同步批次终态（05 流 6） |

Producer 发送方法：sendSliceDataCreate(L32)/sendSliceDataCreated(L42)/sendRawDataCreate(L53)/sendRawDataCreated(L63)/sendVizDataCreated(L74)/sendClipGtCopy(L85)。

### 1.2 datajob 状态跟进 topic

- 消费者：`J/service/datajob/mq/JobStatusHandleListen.java`，topic `${adc.datajob.mq-topic-job-status-follow}`（默认 `job-status-follow`），**延迟消息重试**驱动状态跟进。
- 发送器：`J/service/datajob/infrastructure/RocketMqSender.java`：syncSendWithKey(L28)/syncDelaySendWithKey(L44)；延迟级别枚举 SEC_1..HOUR_2（ofSeconds 向上取整）。
- 跟进链：JobStatusFollowFactory → buildFollowDispatch / JobStatus / ReqJobStatusNotice。

## 2. 定时任务（9 类 15 方法，全 @Scheduled，无 XXL-Job）

锁：`J/job/aop/ScheduledTaskLockAspect.java` tryLock(0,55s) key `lock:scheduled:Class#method`；`@RunOnEveryNode` 豁免；切面补默认租户+MDC tid。调度池 poolSize=5（SchedulingConfiguration）。

| Job（`J/job/`） | 方法 | 调度 | 开关/参数 |
|---|---|---|---|
| ClipPipelineRecoveryJob | retriggerClipPipeline(L54) | fixedDelay 600s, initial 120s | clip-pipeline-recovery-enabled **默认 false** |
| ClipStandardizeRecoveryJob | retriggerStandardize(L57) | fixedDelay 600s, initial 180s | clip-standardize-recovery-enabled 默认 true；minAge 30min、batch 100；锁内复查 |
| DataJobRecoveryJob | recoverStuckDispatchJob(L48) | cron `0 0/5 * * * ?` | watch_dispatch 配置；reqJobRecoveryStuckSeconds 1200 |
| | retryUndeliveredJobs(L106) | cron `0/30 * * * * ?` | **@RunOnEveryNode**（WS 会话在本节点）；jobDeliveryRetryStuckSeconds 30 |
| DatasetImportRecoveryJob | recoverImportJobs(L27) | fixedDelay 60s | scanAndRecover：心跳 600s 重置+QUEUED 晋升+PENDING 提交 |
| DatasetPreheatStatusSyncJob | syncPreheatStatus(L82) | fixedDelay 10s, initial 30s | sim-preheat-base-url 空则跳过 |
| DatasetSyncRecoveryJob | recoverStaleSyncTasks(L50) | fixedDelay 600s, initial 300s | dataset-sync-recovery-enabled **默认 false**；stale 720min、batch 50 |
| PingCodeDataSyncJob | syncChuangjianlaiyuanCache(L37) | fixedRate 1h, initial 5s | pingcode.sync-enabled |
| | syncProjectPropertyCache(L47) | fixedRate 1h, initial 5s | 同上 |
| | syncTuiWorkItems(L56) | cron 每分钟 | 查最近 6 天 tui/trigger 工作项 |
| | pingcodeBugIdUpdateJob(L68) | cron 每分钟 | RtTaskEventService.pingcodeBugIdUpdateJob(L575) |
| RawDataClipJob | pairFromRedis(L39) | fixedDelay 1h | Redis 待配对队列；容差 3s/比例 5%/宽限 7 天 |
| | pairFromDbFallback(L56) | cron 每日 0 点 | DB 兜底扫 20 天回填 Redis |
| | triggerEbagClip(L73) | fixedDelay 600s | ebag 延迟 30min、尾段 ≥32s、起始时间 ebag-clip-start-time |
| RawDataTotalSizeCorrectJob | correctTotalSize(L41) | cron 每小时 | Redis Hash dm:rawdata:pending-size 回源 BOS 校正 totalSize |

## 3. Feign 出站（`J/framework/rpc/`、`J/framework/pingcode/core/`）

| 客户端 | 目标 | 端点 | 用途 |
|---|---|---|---|
| MiningPlatformFeignClient | name=`adc-data-mining`（Nacos） | GET /admin-api/mining/miningTask/get/latestRound、get/clips、page | 挖掘轮次校验/拉 clip（05 流 4） |
| PipelinePlatformFeignClient | name/url 可配 | POST /api/v1/pipelines/{id}/runs/parameters、/api/v1/pipeline-instances/by-code/{code}/force-finish | 发起流水线 run/强制结束（PipelineService.start L28） |
| PortalUserFeignClient | name=`adc-portal` | GET /rpc-api/system/user/list | 用户信息 |
| SimPreheatFeignClient | url=`adc.data.biz.sim-preheat-base-url`（logsim-platform） | POST/GET /logsim/preheat/datasets、GET /logsim/preheat/datasets/clips | 仿真预热 |
| TagDistFeignClient | 阿里云 API 网关（AppCode 鉴权，`dataset-tag-dist-base-url/app-code/path-suffix`） | GET /dataset/tag/overview、keys、detail | 数据集标签分布透传 |
| VizAdminApiClient | adc-gw（Bearer `adc.viz.admin-api-token`，占位） | POST /admin-api/infra/tag-tree/nodes、tags/page | viz 标签树透传 |
| PingCodeFeignClient / PingCodeAuthFeignClient | 外部 PingCode（PingCodeTokenManager 管 token） | 工作项查询/更新/创建 | 自动切片/链接回贴 |

## 4. 入站契约（其他服务 → 本服务）

- **Feign RPC**：`A/api/clip/ClipApi.java` → `POST /rpc-api/data/clip/list-by-ping-codes`（≤1000，ClipRpcController @TenantIgnore）。
- **BOS webhook**：`/admin-api/data/bos/event/**`（04 §2）。
- **标注平台**：`/admin-api/data/clip/annotation/callback`、`/admin-api/data/dataset/gt/items/batchAdd`、`/admin-api/data/dataset/gt/getByTaskType`。
- **流水线 Worker**：`/admin-api/data/dataset-sync/internal/clips/without-record`。
- **PingCode webhook**：PingCodeWebhookReq → RtTaskEventService.savePingCodeWebhook(L1096)。
- **边缘 agent**：WebSocket `/ws/v1/data-slice-agent`（wsAuthTokens 校验）。

## 5. 对象存储

### 5.1 百度 BOS 主存储（`J/util/BosUtil.java`，单 BosClient：`J/framework/bos/config/BosClientConfig.java`）

| 方法（行号） | 用途 |
|---|---|
| getDefaultExpireSeconds(L95) | adc.bos.download-expiration-minutes 默认 60 |
| generatePresignedDownloadUrl(L106) / UrlsForDir(L142) | viz 签名直连 |
| getBucketName(L214) | 桶解析 |
| calculateDirectoryTotalSize(L282) / countDirectoryFiles(L344) | raw 入湖目录统计 |
| listDirectoryFilesBySuffix(L407) | 文件树/产物列举 |
| normalizePrefix(L553) | bos:/ 单斜杠归一 |
| copyObject(L695) | GT 拷贝 |
| getBytes(L710) / getBytesIfPresent(L730) | index.json/manifest 读取 |
| putString(L757) | _SYNC_SUCCESS 标记写 |
| uploadFromFile(L796) / uploadMultipartFromFile(L831) | 资产上传（>64MB 分片） |

### 5.2 跨云路由（`J/util/ObjectStorageUtilFactory.java`）

`J/framework/storage/config/ObjectStorageProperties.java`（`adc.object-storage`，@RefreshScope）：`clients: Map<scheme, ClientConfig{endpoint,region,pathStyleAccess,accessKey,secretKey}>`（凭证占位 `<OSS_AK>/<OSS_SK>/<S3_AK>/<S3_SK>`）。
getByScheme → `BosObjectStorageUtil` / `OssUtil`（aliyun-oss）/ `S3Util`（aws-s3），统一接口 `ObjectStorageUtil`。跨云同步目标桶由 `adc.data.biz.dataset-sync-targets.{region}.bucket-mapping` 映射。

### 5.3 关键桶/路径

| 用途 | 配置 | 默认 |
|---|---|---|
| 数据集资产 | adc.data.biz.dataset-asset-bucket | adc-data-asset-test |
| 流水线输出 | adc.data.biz.mcap-pipeline-output-bucket / clip-output-bucket | adc-data-process-test |
| 资产路径 | DatasetAssetPathResolver | datasets/{datasetNo}/{versionNo}/manifest.json、items.parquet、statistics.json |
| 帧索引 | — | {clip_path}/clip_standardization/{version}/aligned/label_10hz/index.json |
| viz 布局 | ViewerLayout | viewer/（viewer_manifest.json、data.tar、index.parquet、payload.tar、payload.zst.tar） |
| 同步标记 | SyncSuccessMarker | 版本目录下一级 _SYNC_SUCCESS（schema dataset-sync/v1） |

## 6. Redis 键全表（`J/dal/redis/RedisKeyConstants.java`）

| 键前缀 | 类型/用途 |
|---|---|
| dm:lock:raw-data:storage-path: / pair-group: / ebag-clip: | 入湖去重/配对/ebag 切分锁 |
| dm:lock:bag-file: | bag 文件登记锁（rawDataId:fileName，tryLock 0/5s） |
| dm:lock:viz-data:source: | viz 登记锁 |
| dm:lock:slice-data:filePath: | 切片登记锁 |
| dm:lock:slice:clip:trigger: | 切片触发切 clip 锁 |
| dm:lock:trigger:ebag: | trigger ebag 锁 |
| dm:lock:clip:standardize:artifact: / trigger: | 标准化产物/触发锁 |
| dm:lock:clip:label-callback: | GT 回传锁（clipNo:taskType） |
| dm:lock:pingcode:property: | PingCode 属性锁 |
| dm:lock:dataset:version: / items: | 版本发布/条目锁（锁序 version→items） |
| dm:lock:dataset:create:source: / create:gt-task: | 数据集创建幂等锁 |
| dm:lock:clip-frame:backfill | 帧刷数全局锁（看门狗） |
| dm:lock:dataset:sync:task: | 跨云同步任务锁（tenantId:versionId:targetRegion） |
| dm:dataset:sync:task-no-seq: | 任务号 RAtomicLong（expire 2 天，丢失 DB max 回源） |
| dm:rawdata:pending-size | Hash：待校正 totalSize（TTL 7d） |
| dm:rawdata:pending-pair:groups / pending-pair: | master/slave 待配对队列 |
| dm:trigger:uploaded_ebag: / ebag_pipeline_instance: | ebag 上传集合/流水线实例 |
| dm:clip:stat:daily: | 当日新增 clip 计数（TTL 1 天，丢失 SQL 回源） |
| dm:dataset:detail-statistics: | 数据集详情统计缓存（发布时 evict） |
| lock:scheduled:Class#method | 定时任务切面锁（tryLock 0/55s） |

## 7. PG 读写分工与跨项目共享

- **本服务写**：全部 dm_*、datajob 5 表、rt_task_events、user_layout_config。
- **adc-data-mining 只读共享**：`dm_clip`、`dm_artifact`、`dm_clip_frame`（mining 查询引擎/帧对齐直接读 PG）。**改这三张表结构必须同步评估 mining**。
- **StarRocks 外部只读**：dwd_pingcode_bos_map_hi、ods_bos_slice_full_di（外部 ETL 产出，本服务历史数据查询）。
- **BOS 数据面**：clip 原始/标准化产物、数据集资产、viz 文件；浏览器经签名 URL 直连（不经后端字节流）。