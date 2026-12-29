# 06 — 数据流（adc-data-collection）

> 路径约定见 [AGENT.md](AGENT.md)。本服务是数据闭环的「入口」：车端数据经 Kafka 上行 → 云端决策 → 车端直传 BOS → RocketMQ 入湖通知 → adc-data-management 合并；CLIP 标准化回调反向驱动打标匹配。

## 1. 全景数据流

```mermaid
flowchart LR
    subgraph 车端
        V[车端触发器/录制/上传代理]
    end
    subgraph Kafka
        KU[上行4topic: config/event/upload/heartbeat]
        KD[下行3topic: config/event/upload]
    end
    subgraph adc-data-collection
        UC[TriggerKafkaUpstreamConsumer]
        SVC[trigger域服务群]
        DP[TriggerDownlinkPublisher]
        TAG[tagging域: 打标台+CLIP匹配]
        JOB[18个@Scheduled]
    end
    subgraph 存储
        PG[(PG: trigger_*15表+dc_tag_*7表)]
        RD[(Redis: 锁/会话/幂等/进度)]
        BOS[(百度BOS: 原始文件)]
        SLS[(阿里云SLS: 在离线日志)]
    end
    subgraph 下游
        MQ[(RocketMQ adc_dm_data_lake_event_*)]
        DM[adc-data-management 合并/数仓]
        MI[adc-data-mining infra_tag_result]
        PC[PingCode 工单]
        DA[驾驶员语音平台]
        DT[钉钉机器人]
        OPEN[adc-open网关→外网打标人员]
    end
    V -->|serviceId 54/55/56/57| KU --> UC --> SVC
    SVC --> DP -->|serviceId 4/5/6| KD --> V
    V -->|STS凭证直传| BOS
    SVC --> PG
    SVC --> RD
    SVC -->|trigger-upload-completed| MQ --> DM
    DM -->|写 dm_trigger_data 同库| PG
    JOB -->|countByEventId 只读| PG
    DM -->|clip-standardize-callback| MQ --> TAG
    TAG -->|Feign TagResultApi/TagTreeApi| MI
    SVC -->|建单/责任人| PC
    JOB -->|语音记录分页| DA
    JOB -->|磁盘告警| DT
    SVC -->|在离线事件日志| SLS
    OPEN -->|/rpc-api/collection/tagging-station| TAG
```

## 2. RocketMQ（v5 gRPC 客户端，`J/mq/`）

### 2.1 出站：数据入湖通知（唯一生产点）

| 项 | 值 | 锚点 |
|---|---|---|
| Topic | `${adc.data-lake.mq-topic}`，默认 `adc_dm_data_lake_event_test`（环境后缀由 Nacos 覆盖） | `J/framework/datalake/config/DataLakeProperties.java` L18 |
| Tag | `trigger-upload-completed`（mqTagTriggerUploadCompleted） | 同上 L48 |
| Producer Group | `adc-data-collection_PRODUCER`（application.yaml L111） | `R/application.yaml` |
| 消息体 | `TriggerUploadCompletedMessage`：taskId/eventId/triggerId/triggerName/vehicleId(车编号)/vin/triggerTime/priority/pingcodeId/pingcodeNo/files[filePath,fileName,fileType,fileSize,**ossPath=bos://{bucket}/{key}**,etag] | `J/mq/message/TriggerUploadCompletedMessage.java` |
| 发送点 | `DataLakeEventProducer.sendTriggerUploadCompleted`(L29)，destination=`{topic}:{tag}`，KEYS=taskId；同步发送失败抛异常 | `J/mq/producer/DataLakeEventProducer.java` |
| 触发时机 | ①任务聚合 COMPLETED 且存在未入湖文件（`TriggerUploadService.sendUploadCompletedMessage` L1600）②手动入湖（manualSendDataLake L1412）③入湖补偿 Job（60s） | 05 流 2 |
| 可靠性 | **task 级原子**：任一文件缺 oss_key 整体暂缓；发送成功才标记 dataLakeSent=true；失败不标记等补偿重发（至少一次，下游按 taskId 幂等） | TriggerUploadService L1604-1651 |
| 消费方 | **adc-data-management**（合并模块处理后写同库 dm_trigger_data，本服务轮询该表判定 MERGED） | TriggerDataMapper 类注释 |

DataLakeProperties 还定义 `slice-data-create/created`、`raw-data-create/created` 四个 tag（L28-43），**本服务当前无对应生产/消费代码**，为数据湖事件协议预留（与 adc-data-management 共用 topic 的 tag 命名空间）。

### 2.2 入站：CLIP 标准化回调（唯一消费点）

| 项 | 值 | 锚点 |
|---|---|---|
| Topic | `${adc.data-lake.mq-topic}`（与入湖同 topic） | `J/mq/consumer/ClipStandardizeCallbackConsumer.java` L24 |
| Tag | `${adc.data-lake.mq-clip-tag:clip-standardize-callback}` | 同上 |
| Consumer Group | `${adc.data-lake.mq-consumer-group}`，默认 `CID-ADC-DC-GROUP-TEST` | DataLakeProperties L23 |
| 开关 | `adc.data-lake.mq-clip-tag-enabled`（默认 true，本地/排障可关） | DataLakeProperties L53 |
| 消息体 | `ClipStandardizeCallbackMessage`：clip_standardize 流水线 `pipeline_item_finished` 事件；**item_key=CLIP 全名（权威）**，inputs.clip_no/outputs.clip_no 交叉校验；status=SUCCEEDED 才处理；artifacts 等大块 @JsonIgnoreProperties 忽略 | `J/mq/message/tagging/ClipStandardizeCallbackMessage.java` |
| 生产方 | adc-data-management / pipeline-platform（CLIP 标准化流水线完成回调） | 消息类注释 |
| 重试 | 锁类错误（31180/31181/31182）无条件 FAILURE 重投；其余 RuntimeException 重投≤`mq-clip-tag-max-retry`(16) 次后回 SUCCESS 终止（台账已 FAILED） | ClipStandardizeCallbackConsumer.retryOrFail L54 |
| 处理 | TagClipServiceImpl.handleClipCallback → 台账 → 匹配 → mining（05 流 5） | |

## 3. Kafka（车端双向通道，`J/framework/kafka/` + `J/mq/consumer/TriggerKafkaUpstreamConsumer.java`）

### 3.1 Topic 配置（`adc.trigger-kafka.*`，TriggerKafkaProperties，无代码默认值，全部 Nacos 下发）

| 配置键 | 方向 | 承载 |
|---|---|---|
| mq-topic-config-upstream | 上行 | serviceId=54：配置 ACK(func1)/版本校验响应(func3) |
| mq-topic-event-upstream | 上行 | serviceId=55：事件上报(func0) |
| mq-topic-upload-upstream | 上行 | serviceId=56：auth ACK(1)/单文件状态(2)/全量状态(3)/token刷新(4)/拉取列表(6) |
| mq-topic-heartbeat-upstream | 上行 | serviceId=57：心跳(func0) |
| mq-topic-config-downlink | 下行 | serviceId=4：config/push(subFunc0)、config/version_check(subFunc2) |
| mq-topic-event-downlink | 下行 | serviceId=5：event/ack(subFunc1) |
| mq-topic-upload-downlink | 下行 | serviceId=6：upload/auth(0)、token/refresh(5)、upload/files(7) |
| mq-consumer-group-upstream | — | 上行统一消费组 |
| mq-producer-enabled | — | 下行生产开关（默认 true；关闭时 publish 直接跳过） |

- **消费**：`TriggerKafkaUpstreamConsumer`（@KafkaListener topics=`upstreamTopics()` 动态数组，groupId=mqConsumerGroupUpstream）。**catch 全部异常仅记日志不重投**（L25-27）——可靠性靠 Redis messageId 去重 + 定时补偿家族，而非 MQ 重试。
- **生产**：`TriggerDownlinkPublisher`（信封 vin/eventId=0/timestamp/source=TRIGGER/tid/serviceId/subFunc/body JSON 字符串；按消息前缀路由 topic；失败重试 3 次）→ `DataCollectionKafkaProducer`（KafkaTemplate 封装，`adc.kafka.topics.*` 通用 topic map 由 KafkaTopicProperties 承载）。
- **序列化**：producer JsonSerializer/acks=1/retries=3；consumer StringDeserializer/auto-offset-reset=earliest/missing-topics-fatal=false（application.yaml L113-127）。
- **幂等**：上行 messageId Redisson 锁 `adc:data-collection:trigger:kafka-message:lock:{messageId}`（wait 6s/lease 30s）；心跳按 VIN 锁。
- **租户**：消费链路 `runWithDefaultTenant`（租户 1）。

### 3.2 心跳与在离线

- 心跳 upsert（`TriggerKafkaUpstreamServiceImpl.upsertVehicleHeartbeat` L198）：app_version 字符串解析为模块→版本 JSONB map；双域控资源指标非空才覆盖；配置切换记 previous*；**在离线以服务端 receiveTime 为基准**。
- 离线判定：`TriggerVehicleHeartbeatJob`（5s 扫描，**16s 无心跳→OFFLINE**，CAS 防并发）。
- 在离线切换事件 → `TriggerVehicleHeartbeatLogService` 写 logger `VEHICLE_HEARTBEAT_STATUS_LOG` → logback 独立 appender `vehicle-heartbeat-status.log`（%msg%n 纯 JSON，100MB 滚动）→ **阿里云 SLS 采集**；查询侧 `TriggerVehicleSlsQueryService`（GetLogs，`adc.trigger.vehicle-heartbeat-sls.*`：endpoint/ak/sk/project/logstore，默认查 7 天/100 行/reverse）供 `/vehicle/online-detail/{vin}` 展示切换会话。

## 4. 定时任务全清单（18 个 @Scheduled，`J/job/`）

**统一治理**：`ScheduledTaskLockAspect`（@Around 拦截所有 @Scheduled）：Redisson 锁 `lock:scheduled:{类全名}#{方法名}`，**tryLock wait=0（抢不到立即跳过）/lease=55s**；执行前设 TenantContextHolder=默认租户，finally 清理。`@RunOnEveryNode` 注解可跳过锁每节点执行（**当前无任何任务使用**）。

| Job | 方法 | 调度 | 职责 |
|---|---|---|---|
| TriggerUploadTaskJob | compensateUploadedFilesFromBosScheduled | 45s 后每 60s | BOS 反查补文件状态（2天内~10分钟前非终态任务，batch50） |
| 〃 | repairUploadTaskStatusesScheduled | 30s/30s | 以文件表为准修正任务状态（batch500，乐观 eq 旧状态） |
| 〃 | repairUploadEventStatusesScheduled | 30s/30s | 按最新任务聚合修正事件状态；MERGED 事件补责任人 |
| 〃 | compensateDataLakeSendScheduled | 90s/60s | COMPLETED 未入湖文件重发入湖 MQ |
| 〃 | markDataMergedScheduled | 120s/60s | dm_trigger_data 有记录→任务/事件 CAS 置 MERGED→PingCode 责任人 |
| 〃 | markExpiredTasksScheduled | 60s/60s | STS 过期任务置 EXPIRED |
| 〃 | reconcileQuotaUsageScheduled | 300s/1h | 配额用量从文件表重聚合对账 |
| TriggerConfigDeliveryJob | markConfigDeliveryTimeoutScheduled | 30s | 超 30s（可配）未 ACK→重试或终态 TIMEOUT |
| 〃 | retryConfigDeliveriesScheduled | 5s | RETRY_PENDING 到期重发（batch100） |
| 〃 | guaranteeConfigDeliveriesScheduled | cron 每分钟 | **必达**：每车最新 TIMEOUT 记录在线+版本匹配则重发（retryCount 归零，保持终态） |
| 〃 | pickupNewVehiclesScheduled | 120s | VEHICLE_TYPE 批次为新增匹配车辆建 delivery |
| TriggerVehicleHeartbeatJob | markOfflineVehiclesScheduled | 5s | 16s 无心跳→OFFLINE |
| TriggerVehicleSoftwareVersionJob | （cron 每分钟） | cron `0 */1 * * * *` | 心跳软件版本提取去重入 trigger_vehicle_software_version |
| TriggerPingCodeJob | refreshProjectMemberCache | 10min（启动即执行） | PingCode 项目成员→Redis 反向 hash（姓名→userId） |
| 〃 | refreshVehicleOptionCache | 10min（initialDelay=0） | 工单「测试车辆L4编队」选项→Redis 反向 hash |
| TriggerDriverAudioJob | （30s 后每 2min） | fixedDelay 2min | 语音记录匹配未匹配事件（窗口±30s，保留 1 天，batch100） |
| TriggerDiskAlertJob | （每 5min） | fixedDelay 5min | 磁盘超阈值→钉钉告警（冷却 3600s，默认关闭） |
| TagPlanExpireJob | closeExpiredPlans | cron `0 5 0 * * ?` | 每天 00:05 关闭 date_to 过期计划 |

## 5. Feign 出入站汇总

**出站**（详见 04 §6）：mining TagResultApi/TagTreeApi（标签结果读写+目录展开）、PingCode（建单/责任人/成员/选项/语音地址回写）、DriverAudio（语音记录分页）、DingTalk webhook（动态 URI）。
**入站**：本服务不暴露 HTTP 给其他后端服务调用（除 adc-open 网关转发外网打标台 RPC）；TagStationApi 契约在 api 模块供网关/前端引用。

## 6. 文件 / BOS 交互（`J/util/BosUtil.java` + `J/framework/bos/config/`）

| 场景 | 方法 | 说明 |
|---|---|---|
| STS 签发 | getSessionToken(L229) | 百度 STS（stsEndpoint 默认 http://sts.bj.baidubce.com），ACL 限定 `bucket/{upload_prefix}*`，权限默认 PutObject/AbortMultipartUpload/ListParts/CompleteMultipartUpload，时长 7200s。**车端拿临时凭证直传 BOS，文件不经过本服务** |
| 上传前缀 | buildTriggerUploadPrefix(TriggerUploadService L1757) | `{triggerUploadPrefixRoot}/L4/{yyyyMMdd}/{vin}/{eventId}/`，root 默认 `back_data/trigger_data`，bucket 默认 `adc-data-back-test` |
| 预签名下载 | generatePresignedDownloadUrl(L106)/generatePresignedDownloadUrlsForDir(L142) | 文件页 enrich downloadUrl，有效期 downloadExpirationMinutes=60 |
| 反查补偿 | listObjects/findBosObject(L755) | 按 prefix+fileName 精确匹配 key，补 etag/size（车端已传回执丢失兜底） |
| 凭证刷新 | handleTokenRefreshRequest(L1817)/refreshTokens(L588) | 重签 STS 下发 token/refresh；**secret/session_token 不落库**，sts_meta_json 只存元数据 |
| 客户端 | BosClientConfig | BosClient 单例（endpoint 默认 https://bj.bcebos.com，region=bj），AK/SK 由 Nacos 下发 |

**数据去向**：BOS 对象路径经入湖消息 ossPath 传给 adc-data-management；数仓侧按 bos:// 协议拉取原始文件。

## 7. 数据源分工

| 存储 | 用途 | 备注 |
|---|---|---|
| **PostgreSQL（唯一 JDBC 数据源）** | trigger_* 15 表 + dc_tag_* 7 表读写；dm_trigger_data/system_users 只读共享 | 连接串 Nacos 下发；两套 Mapper 包（dal/postgresql/trigger + dal/mapper/tagging）同库 |
| **Redis** | 分布式锁/会话/幂等/打点运行态/批量进度/PingCode 反向缓存/下发计数/告警冷却 | 键清单见 §8 |
| **百度 BOS** | 原始采集文件对象存储 | 车端直传；本服务只签发凭证/反查/预签名 |
| **阿里云 SLS** | 车辆在离线切换日志（写：logback 文件采集；读：GetLogs API） | `adc.trigger.vehicle-heartbeat-sls.*` |
| **StarRocks** | **本服务无直接访问**。application.yaml tenant ignore-tables 中 `dwd_pingcode_bos_map_hi`/`ods_bos_slice_full_di` 为配置遗留（注释称 StarRocks 外部表），代码无对应 Mapper | 数仓查询在 adc-data-mining/management 侧 |

## 8. Redis 键清单

### trigger 域（前缀 `adc:data-collection:trigger:`，`J/enums/trigger/TriggerRedisKeyConstants.java`）

| 键 | 类型 | 用途/TTL |
|---|---|---|
| `event:lock:{eventId}` | Redisson 锁 | 事件上报互斥（wait6s/lease30s） |
| `pingcode:event:{eventId}` | Redisson 锁 | 建单互斥（wait2s/lease30s） |
| `vehicle-heartbeat:lock:{vin}` | Redisson 锁 | 心跳 upsert 互斥 |
| `kafka-message:lock:{messageId}` | Redisson 锁 | 上行消息幂等（wait6s/lease30s） |
| `config-release:advance:{releaseBatch}` | Redisson 锁 | 批次串行推进（wait2s/lease30s） |
| `upload-task:create:lock:{eventId}` | Redisson 锁 | 建任务互斥（wait6s/lease30s，事务后解锁） |
| `upload-task:status:lock:{taskId}` | Redisson 锁 | 状态回执互斥（wait6s/lease-1 看门狗，事务后解锁） |
| `upload-files-deliver:{taskId}` | 计数 | upload/files 下发次数≤3（TTL 7 天） |
| `disk_alert:cooldown:{vin}` | 标记 | 磁盘告警冷却（3600s） |
| `lock:scheduled:{类}#{方法}` | Redisson 锁 | 定时任务集群互斥（wait0/lease55s） |
| PingCode 成员/车辆选项反向 hash | Hash | 姓名→userId、车辆编号→选项_id（10min 刷新，PingCodeRedisKeyConstants） |

### tagging 域（`J/dal/redis/tagging/` + `J/enums/tagging/TagClipMatchPolicyEnum.java`）

| 键 | 类型 | 用途/TTL |
|---|---|---|
| `dc:tag:station:session:{stationToken}` | String(JSON) | 打标台会话，TTL 8h 滑动续期 |
| `dc:tag:station:running:{taskId}` | Hash | 进行中打点 field=planItemId value=服务端起始毫秒（HSETNX 抢占；易失态不落库） |
| `dc:tag:station:login-fail:{accessCode}` | String(计数) | 防爆破：≥5 次锁 15min，成功清零 |
| `dc:tag:record:client-req:{clientRequestId}` | String | stop/补录/删除幂等（SETNX，TTL 48h） |
| `collection:tagging:clip:match:{clipId}` | Redisson 锁 | 单 CLIP 匹配互斥（wait30s，看门狗续期） |
| `collection:tagging:clip:batch:running` | Redisson 锁 | 批量任务全局互斥（集群单任务） |
| `collection:tagging:clip:batch:owner:{taskId}` | Redisson 锁 | 批量任务执行实例归属（失联判 INTERRUPTED） |
| `collection:tagging:clip:batch:task:{taskId}` | String(JSON,StringCodec) | 批量进度快照，TTL 7 天 |

## 9. 跨项目契约汇总（供全局图谱）

| # | 方向 | 通道 | 契约 | 锚点 |
|---|---|---|---|---|
| 1 | collection → data-management/数仓 | RocketMQ `adc_dm_data_lake_event_*` : `trigger-upload-completed` | TriggerUploadCompletedMessage（ossPath=bos://…） | DataLakeEventProducer |
| 2 | data-management/pipeline → collection | 同 topic : `clip-standardize-callback` | ClipStandardizeCallbackMessage（item_key 权威） | ClipStandardizeCallbackConsumer |
| 3 | collection → mining | Feign `/rpc-api/mining/tag-result/{create,delete-by-entity,list-by-entity}` | source=DC_MANUAL/DC_HISTORY_MANUAL，entityType=CLIP，taggerKey=source 编码，tagTreeVersion=计划快照 | TagResultRpcManager（OWNED_SOURCES 责任边界） |
| 4 | collection → mining | Feign `/rpc-api/mining/tag-tree/list-descendant-tag-codes` | 目录展开 | TagTreeRpcManager |
| 5 | collection ↔ data-management | **同库共享表 dm_trigger_data**（只读 countByEventId） | 合并完成判定 | TriggerDataMapper |
| 6 | collection ↔ portal | 同库共享表 system_users（只读） | 操作人解析 | TriggerOperatorResolver |
| 7 | collection ↔ 车端 | Kafka 上行 4 topic / 下行 3 topic | serviceId 54/55/56/57 ↔ 4/5/6 协议 | TriggerKafkaUpstreamServiceImpl / TriggerDownlinkPublisher |
| 8 | collection → BOS | STS 直传 + 反查 + 预签名 | bos://{bucket}/{key} | BosUtil |
| 9 | collection → PingCode | OAuth2 + REST | 事件自动建单（critical/high）、MERGED 后责任人 | PingCodeFeignClient / TriggerEventService |
| 10 | collection → 语音平台/钉钉/SLS | Feign GET / webhook / GetLogs | 语音匹配、磁盘告警、在离线查询 | DriverAudioFeignClient / DingTalkRobotService / TriggerVehicleSlsQueryService |
| 11 | adc-open 网关 → collection | HTTP `/rpc-api/collection/tagging-station/**` | 外网打标台（访问码+stationToken） | TagStationApi |
| 12 | collection → mining（依赖） | Maven `adc-data-mining-api:1.0-SNAPSHOT`（显式钉版） | @EnableFeignClients 扫描 com.deepway.adc.datamini.api | 根 pom.xml / server pom.xml |
