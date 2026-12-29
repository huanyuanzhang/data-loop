# 06 — 数据流（adc-data-mining）

> 路径约定见 [AGENT.md](AGENT.md)。

## 1. 端到端数据流总图

```mermaid
flowchart LR
    subgraph 上游
        DM[adc-data-management/采集链路<br/>clip标准化]
        ETL[外部数仓ETL]
    end
    subgraph 本服务
        CC[ClipCreatedConsumer]
        GAP[gap缺口账本]
        DISP[攒批派发]
        CB[PipelineCallbackConsumer]
        SETTLE[回调结算]
        MT[挖掘任务链]
        QE[查询引擎]
        TR[标签结果写入RPC]
    end
    subgraph 下游/旁路
        PP[pipeline-platform]
        PORTAL[adc-portal]
        FE[前端 admin/open]
        EXT[其他服务 via api jar]
    end
    SD[(SelectDB 数仓视图)]
    PG[(PG 业务库)]
    DM -- MQ adc_dm_data_lake_event --> CC --> GAP --> DISP
    DISP -- Feign/HTTP 发起run --> PP
    PP -- MQ adc_pipeline 回调 --> CB --> SETTLE
    SETTLE --> PG
    PP -- 打标结果回写 --> TR --> PG
    ETL --> SD
    PG & SD --> QE --> FE
    EXT -- TagResultApi/TagTreeApi --> TR
    MT -- MQ链式 --> QE
    SETTLE -.token/权限.-> PORTAL
    SETTLE -.告警.-> DING[钉钉]
```

## 2. MQ（RocketMQ v5，注解驱动，无独立 MQ Config 类）

连接 endpoints 由 Nacos 下发；starter 自动装配 `rocketMQClientTemplate`。topic 均为 test 后缀（`R/application.yml`），生产值由 Nacos 覆盖。

| 角色 | 类（`J/mq/`） | topic / tag / group | 触发与消费逻辑 |
|---|---|---|---|
| 生产者 | `producer/MiningTaskProducer.java` | `adc-data-mining-task-test` / `task-execute` / `mining-task-executor-group-test`（yml L212-214） | sendFirst(L14) 派发首轮、sendNextPage(L19) 链式续页；syncSendNormalMessage(topic:tag)(L26) |
| 消费者 | `consumer/MiningTaskConsumer.java` | 同上（4 消费线程，requestTimeout 10s） | consume(L24)→executeOnePage；Fatal→failTask 不重投；Retryable→retryOrFail（超 max-retry=3 置 FAILED）；坏消息丢弃 |
| 消费者 | `consumer/ClipCreatedConsumer.java` | `adc_dm_data_lake_event_test` / `clip-standardize-callback` / `clip-wait-tagger-group-test`（yml L260-262） | clip 标准化完成事件→RealtimeGapService.onClipCreated；CLIP_NOT_FOUND→saveClipCreated 隔离；反序列化失败交死信。**开关 clip-created-enabled，本地默认 false** |
| 消费者 | `consumer/PipelineCallbackConsumer.java` | `adc_pipeline_test` / `clip-tagger-callback` / `tagger-callBack-settle-group-test`（yml L264-266） | 平台回调→callbackRecordService.record(L51，到达即记独立事务)→handleCallback(L57)；false/重试耗尽（上限 5 次）→saveCallback 隔离；可重试→FAILURE 重投。**开关 callback-enabled，本地默认 false** |

消息体（`J/mq/message/`）：
- **MiningTaskMessage**：taskId/roundNo/cursor/batchNo/triggerType
- **ClipCreatedMessage**：outputs.clip_no
- **PipelineCallbackMessage**：pipelineId/instance_code/clip_no/results[]/inputs.taggers[]

**可靠性语义**：pending_event 持久化后才 MQ ACK；隔离事件租约认领重放；callback_record append-only 全量留证（与 history 互补）。

## 3. 定时任务（9 个，全部 @Scheduled，无 XXL-Job）

目录 `J/job/`。所有方法被 `ScheduledTaskLockAspect` 加 Redisson 锁（多节点降噪），**正确性另靠 DB CAS**。

| Job#方法 | 触发 | 处理 → 数据去向 | yaml 开关 |
|---|---|---|---|
| MiningTaskDispatchJob#scanPendingTasks(L32) | fixedDelay 10000（默认 5000） | 派发扫描 + guardStaleRounds 看护回收（心跳超时 600000ms）；自行 tryLock `lock:scheduled:mining-task-dispatch` | scheduler.enabled=true |
| MiningTaskDailyRerunJob#rerunRelativeTasks(L37) | **cron `0 0 2 * * ?`** | 相对时间任务每日续跑（SUCCESS/FAILED→PENDING 轮次+1，limit 1000） | dailyRerunEnabled 默认 true |
| AccumulationTriggerScheduler#scanTimeoutReadyTasks(L37) | fixedDelay 5000 | 攒批窗口 T=1500s 超时兜底 → dispatchInstance | accumulation-scheduler.enabled=true |
| RunTimeoutPatrolScheduler#patrol(L35) | fixedDelay 6000（默认 60000），batch 100 | run 超时巡检（回调丢失兜底）→ settleRunByPatrol | patrol-scheduler.enabled=true |
| TaggerDispatchRecoveryScheduler#patrol(L25) | fixedDelay 60000 | SENDING 悬挂批次恢复 | enabled=false |
| TaggerPendingEventScheduler#replay(L20) | fixedDelay 30000 | 隔离事件重放 | enabled=false |
| TaggerBackfillDispatchScheduler#dispatch(L38) | fixedDelay 600000 | listRunningJobs→scanAndDispatchOnce 分段续跑 | enabled=false |
| TaggerRetryDispatchScheduler#retry(L29) | fixedDelay 1800000（30min） | dispatchFailedRetryOnce 失败缺口重试 | enabled=false |
| TaggerErrorNoticeScheduler#notice(L26) | fixedDelay 600000（默认 300000） | scanOnce 失败告警 + 保留期清理 | enabled=false |

另有两处**刻意不用 @Scheduled** 的 TTL 惰性刷新缓存：`J/service/adapter/tagging/TagScopeRegistry.java`（L14 注释）、`J/service/support/TagStatCategoryTagRegistry.java`（L30 注释）。

## 4. Feign / HTTP 出入站

### 出站

| 通道 | 目标 | 用途 |
|---|---|---|
| PipelineRunRemoteClient（Feign，服务发现） | pipeline-platform `/api/v1/pipelines` | 发起打标 run（startPipelineRunByParameters） |
| RestClient 直连 | `{platform.base-url}/pipeline/api/v1/pipelines/{pipelineId}/runs/parameters`（base-url=https://adc-gw-test.deepway-inc.com） | 同上的 HTTP 备选通道 |
| DingTalkTokenFeignClient（直连 URL） | api.dingtalk.com | access_token（Redis 缓存，按 expireIn 预留缓冲） |
| DingTalkOapiFeignClient（直连 URL） | oapi.dingtalk.com | 工作通知（经 system_social_user* 表取钉钉绑定） |
| 群机器人 webhook + HmacSHA256 加签 | 钉钉群 | MiningTaskDingTalkNotifier / TaggerDingTalkNotifier（凭据走环境变量 MINING_DINGTALK_*） |
| 框架 CommonApi（Feign） | **adc-portal** | OAuth2Token 校验、ApiErrorLog、Tenant、Permission、DictData |

### 入站（api 模块契约，服务名 adc-data-mining）

- TagResultApi：create / delete-by-entity / list-by-entity（`/rpc-api/mining/tag-result/*`）
- TagTreeApi：list-descendant-tag-codes / published（`/rpc-api/mining/tag-tree/*`）
- 消费方语义推断：自动打标引擎/流水线（回写结果、CLIP 重匹配先删 DC_MANUAL）、数据管理/检索服务（拉标签树）。本仓库内无法确证具体外部服务名，跨项目图谱待其余项目知识库建成后补全。
- 另有 HTTP 回调入口 POST /admin-api/mining/taggerClip/callBack（与 MQ 回调互补）。

## 5. 文件 / OSS

**无直接 OSS/S3/MinIO/FileClient 交互**（全仓 grep 验证）。clip 产物以元数据形式存于 SelectDB `ads_dm_clip_artifact`（artifactItems/gtPath/pingCodeUrl），ClipDetailFetcher 仅拼装 URL/路径返回前端，本服务不做文件读写。

## 6. PG / SelectDB 读写分工

| 存储 | 承载 | 理由 |
|---|---|---|
| **PG（写+点查+事务）** | infra_tag_*（树/目录/定义/结果/修改/使用）、mining_task 三表、mining_quick_condition、dm_clip/dm_clip_frame/dm_artifact（只读）、system_social_user*、**全部 tagger_* 15 表** | ACID、advisory lock、FOR UPDATE、CAS、唯一索引幂等、分区明细点查 |
| **SelectDB（只读 OLAP）** | v_tag_result_frame / v_tag_result_retrieval（标签检索）、v_tag_code_stat_clip_di（统计/分组）、v_dwd_clip_tag_date（时间窗）、ads_dm_clip_artifact（clip 元数据）、ads_dm_dataset_item（数据集 semi-join/预热）、v_tag_code_entity_type（实体范围）、ads_tag_progress_da（打标进度） | 列存大规模扫描、分区裁剪、COUNT DISTINCT、GROUP BY…HAVING 跨行求交 |

**关键演进**：标签明细点查已从数仓 dwd_tag_result_di 迁至 PG infra_tag_result（yml L165 注释）；分组清单仍走数仓。生产按数仓分层分库（dws/ads/dwd），其余环境单库。

## 7. Redis 数据流

| key | 用途 | TTL |
|---|---|---|
| `mining:tag-tree:snapshot:%s` | 标签树物化快照两级缓存（`J/dal/redis/tag/TagTreeSnapshotRedisDAO.java`） | 2h |
| 钉钉 token key（`J/dal/redis/DingTalkRedisKeyConstants.java`） | access_token 缓存，失效删除+预留缓冲写回 | expireIn |
| `tagger:error-notice:continuous-rounds` | 连续失败轮次计数器（increment/窗口无失败清零） | 2×窗口 |
| `lock:scheduled:<类全名>#<方法名>` | @Scheduled 降噪锁（tryLock 0s/55s） | 55s 租期 |
| `lock:scheduled:mining-task-dispatch` | 挖掘派发锁（自行 tryLock） | — |
| `lock:tagger:accumulate-window` | 攒批窗口强锁（200ms 自旋/30s 租期/10s 总时限） | 30s 租期 |