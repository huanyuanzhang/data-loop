# AGENT.md — adc-data-management 知识库入口（AI Agent 必读）

> 本文件是其他 AI Agent 理解本项目的**唯一入口**。先读本文件，再按需跳转专题文档。
> 所有结论均基于真实代码勘探，引用路径可跳转验证。

## 1. 项目一句话定位

**adc-data-management 是自动驾驶数据闭环中的「数据管理 / clip-viewer 后端」微服务**：负责采集数据入湖（BOS 事件 → raw/slice/trigger 三域）→ 切 clip → 标准化 → 产物与帧索引 → 标注 GT 回传 → 数据集全生命周期（挖掘导入 / 版本发布 / Parquet 资产 / 仿真预热 / 跨云同步）→ viz 可视化（浏览器直连 BOS 签名）+ datajob 边缘切片作业域（WebSocket + PingCode 联动）。

- 服务名（Nacos）：`adc-data-management`
- 包根：`com.deepway.adc.data.management`
- 技术栈：Java 17 / Spring Boot 3.5.9 / Spring Cloud Alibaba（Nacos 注册+配置）/ MyBatis-Plus（PG 单数据源）/ RocketMQ v5 / Redisson / OpenFeign(okhttp) / WebSocket / spring-retry / parquet-avro + hadoop-common / 百度 BOS + 阿里 OSS + AWS S3 SDK
- HTTP 前缀：管理端 `/admin-api/data/**`（框架对 `controller/admin` 包约定加 `/admin-api`），RPC `/rpc-api/data/**`（内网免鉴权）

## 2. 路径约定（全知识库通用）

项目根：`/Users/deepway/self-test/data-loop/adc-data-management`

| 缩写 | 展开 |
|---|---|
| `J` | `adc-data-management-server/src/main/java/com/deepway/adc/data/management` |
| `R` | `adc-data-management-server/src/main/resources` |
| `A` | `adc-data-management-api/src/main/java/com/deepway/adc/data/management` |

例：`J/service/clip/ClipServiceImpl.java` = 完整绝对路径拼接。行号以勘探时快照为准，可能随代码演进漂移，定位以类名/方法名为准。

## 3. 文档导航（按需读取）

| 文档 | 内容 | 什么时候读 |
|---|---|---|
| [01-overview.md](01-overview.md) | 定位、模块/包结构、技术栈版本、启动方式 | 初次接触项目 |
| [02-architecture.md](02-architecture.md) | 分层架构、单 PG 数据源决策、并发防护（Redisson 锁+CAS+行锁）、线程池、存储路径拦截器、多租户 | 改代码前理解架构约束 |
| [03-data-model.md](03-data-model.md) | 27 张表/DO 字段、Mapper 核心 SQL、枚举状态机、ER 关系 | 涉及 DB/实体/状态字段 |
| [04-api.md](04-api.md) | 18 Controller 全端点清单、RPC 契约、BOS webhook、权限/租户注解 | 对接接口/改 Controller |
| [05-business-flows.md](05-business-flows.md) | 6 大核心业务流方法级调用链 + 时序图 + 事务边界 + 数据去向 | 理解/修改业务逻辑 |
| [06-data-flows.md](06-data-flows.md) | MQ topic/tag/策略、9 定时任务、Feign 出入站、对象存储、Redis 键全表 | 排查异步链路/数据去向 |
| [07-config-deploy.md](07-config-deploy.md) | 配置加载链、5 环境 profile、adc.* 全配置项、敏感值治理、日志部署 | 改配置/排障/部署 |
| [08-glossary.md](08-glossary.md) | 领域术语表（clip/artifact/GT/预热/副本/ebag/viewer layout…） | 遇到不懂的黑话 |

## 4. 模块地图（速查）

```
adc-data-management/
├── adc-data-management-api/      # 对外 Feign 契约 jar（7 个 Java 文件）
│   └── A/
│       ├── api/clip/ClipApi.java             # POST /rpc-api/data/clip/list-by-ping-codes
│       ├── dto/                              # ClipDTO、ClipListByPingCodeReqDTO、IdStatusDTO
│       ├── enums/                            # ApiConstants(PREFIX)、ErrorCodeConstants(1_001_xxx)
│       └── request/PingCodeWebhookReq.java
├── adc-data-management-server/   # 业务主体（约 498 Java 文件）
│   └── J/
│       ├── DataManagementApplication.java    # 启动类 @EnableRetry/@EnableScheduling/@EnableFeignClients
│       ├── controller/admin/     # 17 管理 Controller：bos/clip/dataset(含 sync)/layout/pingcode/rawdata/slice/trigger/viz
│       ├── controller/rpc/clip/  # ClipRpcController（@TenantIgnore）
│       ├── service/              # bos/clip/datajob/dataset/history/layout/pipeline/rawdata/slice/trigger/viz
│       │   ├── dataset/sync/support/         # SyncSuccessMarker 等跨云同步支撑
│       │   ├── datajob/                      # 边缘作业域：mq/infrastructure/entity/WS handler
│       │   └── viz/                          # ViewerLayout、BosClipSource、tech/（BIMG/WebP/Parquet/Tar）
│       ├── repository/           # rt_task_events 仓储（PingCode 事件）
│       ├── dal/dataobject/       # clip/dataset/rawdata/slice/trigger/viz/layout/history DO
│       ├── dal/mysql/            # MyBatis-Plus Mapper（PG）
│       ├── dal/redis/            # RedisKeyConstants（dm:lock:* / dm:* 全量键）
│       ├── mq/consumer/strategy/ # 11 个入湖事件策略 + StrategyFactory
│       ├── mq/producer/          # DataLakeEventProducer（6 个出站 tag）
│       ├── job/                  # 9 个 @Scheduled 定时任务 + aop/（锁切面）
│       ├── framework/            # biz/bos/datalake/dingtalk/mybatis/pingcode/rpc/scheduling/security/storage/trace/viz
│       ├── infrastructure/config/# 线程池、Feign 日志
│       ├── util/                 # BosUtil、ObjectStorageUtilFactory、OssUtil、S3Util、BosObjectStorageUtil
│       ├── convert/ enums/ api/  # MapStruct 转换、枚举、RPC 实现
└── pom.xml                       # 聚合 POM，revision 2026.05-SNAPSHOT，BOM adc-dependencies 2026.06-SNAPSHOT
```

## 5. 十条关键架构事实（改代码前必知）

1. **PG 单数据源**（MyBatis-Plus，`R/application.yaml`），另有 StarRocks 外部只读表 `dwd_pingcode_bos_map_hi`/`ods_bos_slice_full_di`（`J/dal/dataobject/history/`，列入 tenant ignore-tables）。没有 mining 那种双数据源自建配置。
2. **事件驱动入湖**：BOS webhook（`/admin-api/data/bos/event/**`）→ `DataLakeEventProducer` → RocketMQ 单 topic 多 tag（`adc.data-lake.mq-topic`）→ `DataLakeEventConsumer` + `DataLakeEventConsumerStrategyFactory` 按 tag 路由 11 个策略（`J/mq/consumer/strategy/`）。`slice-data-created`/`raw-data-created`/`viz-data-created` 三个 tag **只发不消费**（出站通知下游）。
3. **`clip-standardize-callback` 本服务只消费**，生产者是外部 pipeline-platform；标准化/切分/有损压缩等流水线全部经 `PipelineService.start`（`J/service/pipeline/`）发起。
4. **并发防护三件套**：Redisson 分布式锁（键全表见 `J/dal/redis/RedisKeyConstants.java`，前缀 `dm:lock:*`）+  DB 状态 CAS（如 `casFreeze`/`casPendingToRunning`/`updateStatusGuarded`）+ `FOR UPDATE` 行锁（`lockByIdForUpdate`）。定时任务锁切面 `ScheduledTaskLockAspect` tryLock(0,55s) **仅降噪**，正确性靠 CAS。
5. **独立事务 Bean / self 注入模式**：`self.createDatasetInTransaction`、`self.processPageInTransaction`、`self.finalizeReleaseInTx` 规避同类自调用 AOP 失效；`releaseVersion` 方法本身**无 @Transactional**——Parquet 资产写 BOS 在事务外，最后 CAS 冻结落库。
6. **存储路径归一化在 MyBatis 拦截器**：`J/framework/mybatis/core/StoragePathInterceptor.java` 对 `@NormalizeStoragePath` 字段 insert/update 时统一 `bos:/` 单斜杠、目录尾斜杠；`BosUtil.normalizePrefix` 同约定。勿在业务代码手拼路径。
7. **数据集资产 = Parquet(Avro)+SNAPPY**：`BosDatasetAssetWriter.write` 本地临时文件流式写（内存与版本大小无关），产出 manifest.json / items.parquet / statistics.json 三对象，>64MB 分片并行上传；桶 `adc.data.biz.dataset-asset-bucket`（默认 adc-data-asset-test）。
8. **多租户显式豁免**：`adc.tenant.ignore-urls`（标注回传/GT/viz/auto-slice/sync internal）+ `ignore-tables`（6 张无 tenant_id 表）；跨租户场景用 `@TenantIgnore`/`TenantUtils.executeIgnore`，帧索引刷数**读忽略租户、写按 clip 租户**严格分离。
9. **全部 @Scheduled，无 XXL-Job**（yaml 中 xxl.job 为遗留配置）；9 个 Job 类 13 个方法，`@RunOnEveryNode` 豁免全局锁（仅 DataJobRecovery 用，因 WS 会话在本节点）。线程池按域隔离（import/sync/preheat/backfill/viz/asset-upload）。
10. **敏感配置硬编码是已知隐患**：dev profile 与 Nacos AK/SK 环境变量缺省值、`adc.viz.admin-api-token`、mybatis-plus encryptor 密码均在仓库 yaml 明文（本知识库一律以占位符表示，见 07 文档）。

## 6. 核心领域概念速览（详见 08-glossary.md）

- **clip**：一段自动驾驶采集数据片段，业务键 `clip_no`；`dm_clip` 由本服务写入，adc-data-mining 只读。
- **artifact（产物）**：clip 的文件产物（raw_segment/mcap/calib/gt），版本化 + 血缘（DERIVED_FROM/VERSION_OF），旧 AVAILABLE → EXPIRED 替换。
- **标准化**：pipeline-platform 流水线产出对齐帧数据；成功后 clip 置 STANDARDIZED 并写 `dm_clip_frame`（10hz 帧 ID jsonb）。
- **GT（Ground Truth）**：标注真值；标注平台回传 → labelStatus jsonb 原子更新 → MQ 异步登记/拷贝 GT 产物。
- **数据集版本**：BUILDING（草稿可编辑）→ RELEASED（冻结+资产）→ DEPRECATED；MINING 来源绑定挖掘任务轮次 round。
- **预热（preheat）**：仿真数据集发布后调 logsim-platform 预加载；状态机 NOT_PREHEATED→PENDING→RUNNING→SUCCEEDED/PARTIAL/FAILED。
- **跨云同步**：版本资产+clip 数据复制到目标云（OSS/S3），`_SYNC_SUCCESS` 标记文件收敛，replica 矩阵展示。
- **viz / viewer layout**：`viewer/` 目录约定（data.tar/index.parquet/payload.tar/payload.zst.tar），后端只签名 URL+字节区间，浏览器直连 BOS。
- **raw/slice/trigger**：入湖三域——原始采集（yaml/ebag，master/slave 配对）、边缘切片文件、事件触发包。
- **datajob**：复刻 autodrive-data-platform 的边缘作业域——req job → 按 data_raw_index 位置分发 → WebSocket 下发边缘 agent → 状态回报 MQ 延迟跟进。

## 7. 与其他项目的关系（详见 ../CROSS-PROJECT-MAP.md）

- **adc-data-mining**：Feign 出站（`MiningPlatformFeignClient`，name=`adc-data-mining`，latestRound/clips/page 三端点）；共享 PG 表 `dm_clip`/`dm_artifact`/`dm_clip_frame`（本服务写、mining 读）；消费同一入湖 topic。
- **pipeline-platform**：`PipelinePlatformFeignClient` 发起流水线 run / 强制结束实例；MQ `clip-segment-callback`/`clip-standardize-callback`/`dataset-sync` 等回调由流水线侧产出；依赖 `pipeline-platform-client` jar。
- **adc-portal**：`PortalUserFeignClient`（`/rpc-api/system/user/list`）；OAuth2 token 校验、租户/权限框架。
- **logsim-platform（仿真）**：`SimPreheatFeignClient`（`adc.data.biz.sim-preheat-base-url`）数据集预热。
- **adc-gw**：`VizAdminApiClient` Bearer token 透传标签树接口（viz 前端用）。
- **PingCode（外部项目管理）**：webhook 入站 + `PingCodeFeignClient` 出站，自动切片/可视化链接回贴。
- **对象存储**：百度 BOS 主存储；跨云同步目标阿里 OSS / AWS S3（`ObjectStorageUtilFactory` 按 scheme 路由）。
- **前端**：adc-portal-admin 消费 `/admin-api/data/**`；cloud_viewer（clip-viewer）消费 `/admin-api/data/viz/**`。