# 01 — 项目概览（adc-data-collection）

> 路径约定见 [AGENT.md](AGENT.md)。项目根：`/Users/deepway/self-test/data-loop/adc-data-collection`。

## 1. 一句话定位

**adc-data-collection 是数据闭环的「数据采集」服务**：管理车端触发规则/配置的全生命周期（定义→版本→灰度/正式发布→车端 ACK），接收车端触发事件并按上传规则引擎决策，签发 BOS STS 凭证让车端直传原始数据，聚合上传状态后经 RocketMQ 通知数据入湖（adc-data-management 合并）；同时承载**外网打标台**（访问码+会话的 CLIP 人工打标）与 **CLIP 匹配引擎**（标准化回调驱动，把已筛选打标记录按时间重叠匹配到 CLIP，经 Feign 写入 adc-data-mining 的标签结果表，来源 DC_MANUAL/DC_HISTORY_MANUAL）。

在数据闭环中的位置：**车端数据入口 + 人工标注入口**，上游是车端与外网打标人员，下游是 adc-data-management（入湖/合并/数仓）与 adc-data-mining（标签结果/标签树）。

## 2. 两大业务域

| 域 | 包路径 | 核心对象 | 职责 |
|---|---|---|---|
| **trigger**（车端触发采集） | `J/service/trigger/`（20 文件）、`J/dal/dataobject/trigger/`（16 DO） | 规则定义/配置/版本/发布批次/单车下发/事件/上传任务/文件/心跳/规则引擎/配额 | 配置发布与车端双向 Kafka 协议、事件上报、上传决策与 STS 直传、状态聚合、入湖通知、合并轮询、PingCode 工单、语音匹配、磁盘告警、SLS 在离线 |
| **tagging**（打标台+CLIP 匹配） | `J/service/tagging/`（8 服务+6 support）、`J/dal/dataobject/tagging/`（7 DO） | 计划/明细/访问码/车辆/作业/记录/CLIP 台账 | 外网打标全链路（登录→开作业→打点→提交→运营筛选）、CLIP 回调台账、时间重叠匹配引擎、先删后写 mining 标签结果、手动/批量重匹配 |

## 3. 技术栈与版本（详见 07 §6）

- **Java 17 + Spring Boot 3.5.9**，Spring Cloud Alibaba（Nacos 注册+配置中心），BOM `adc-dependencies:2026.06-SNAPSHOT`，项目 revision `2026.10-SNAPSHOT`。
- 持久层：**PostgreSQL 单数据源** + MyBatis-Plus（adc-spring-boot-starter-mybatis）；JSONB 自定义 TypeHandler；tagging 域序列主键+BaseDO，trigger 域纯 POJO+`DataCollectionDBFieldHandler` 强制刷新 updateTime。
- 缓存/锁：**Redis + Redisson**（adc-spring-boot-starter-redis）；StringRedisTemplate（打标台会话/幂等/打点）。
- 消息：**RocketMQ v5 client 2.3.6**（入湖通知+CLIP 回调）、**Spring Kafka**（车端双向 7 topic）。
- RPC：OpenFeign + OkHttp；**显式依赖 `adc-data-mining-api:1.0-SNAPSHOT`**（跨服务契约钉版）。
- 对象存储：**百度 BOS bce-java-sdk 0.10.424**（STS 临时凭证直传）。
- 日志服务：**阿里云 SLS aliyun-log 0.6.158**（车辆在离线日志读写）。
- 校验：networknt json-schema-validator 1.5.9（draft-07，trigger-def.schema.json）。
- 其他：Lombok 1.18.42、MapStruct 1.6.3、springdoc+knife4j、protobuf-java 3.25.5（**无 proto 文件，插件遗留**）。
- 定时任务：Spring @Scheduled（18 个）+ Redisson 集群锁切面；**无 XXL-Job**（配置段遗留）。

## 4. 模块与包结构

```
adc-data-collection/
├── pom.xml                          # 父 POM：revision/BOM/插件管理
├── README.md                        # 模块说明+编译命令+健康检查（路径未含框架前缀，见 07）
├── docs/                            # 空目录（仅 .DS_Store）
├── adc-data-collection-api/         # 对外契约模块（17 Java 文件）
│   └── src/main/java/com/deepway/adc/data/collection/
│       ├── api/tagging/TagStationApi.java      # 外网打标台 Feign 契约（11 端点）
│       ├── api/tagging/dto/                    # 15 个 DTO
│       └── enums/ApiConstants.java             # PREFIX=/data/collection, RPC_PREFIX=/rpc-api/collection
└── adc-data-collection-server/      # 服务模块（300 Java 文件 + 11 资源）
    └── src/main/java/com/deepway/adc/data/collection/
        ├── DataCollectionApplication.java      # 启动类
        ├── controller/admin/                   # 管理端 10 Controller（框架自动加 /admin-api）
        │   ├── DataCollectionController.java   # 健康检查
        │   ├── trigger/                        # TriggerController(40端点)+UploadRuleEngineController(6)+vo(56)
        │   ├── tagging/                        # 7 Controller(23端点)+vo(24)
        │   └── bos/vo/                         # BosCredentialsVO(STS凭证)+BosEventVO/ContentVO(未用遗留)
        ├── api/tagging/TagStationApiImpl.java  # RPC 实现（/rpc-api/collection/tagging-station）
        ├── service/
        │   ├── trigger/                        # 20 文件（含 2 个空文件 TriggerService/Impl，见 07 遗留）
        │   ├── tagging/                        # 8 接口+8 实现
        │   │   └── support/                    # ClipMatchEngine/ClipNoParser/TagResultRpcManager/
        │   │                                   # TagTreeRpcManager/TagClipBatchTaskManager/TagClipMatchLockManager
        │   └── dto/tagging/                    # 6 内部 DTO（匹配结果/来源扩展/会话/批量）
        ├── dal/
        │   ├── dataobject/{trigger,tagging,system}/  # 16+7+1 DO
        │   ├── postgresql/{trigger,system}/    # trigger 域 16 Mapper + SystemUserMapper
        │   ├── mapper/tagging/                 # tagging 域 7 Mapper（4 个有自定义 XML）
        │   └── redis/tagging/                  # 4 Redis DAO（会话/打点/幂等/防爆破）
        ├── repository/tagging/                 # 7 仓储 + query/tagging 6 Query 对象
        ├── enums/{trigger,tagging}/            # 22+12 枚举/常量
        ├── framework/
        │   ├── bos/{config,}/                  # BosClientConfig+BosProperties
        │   ├── kafka/{core,config}/            # DataCollectionKafkaProducer+TriggerKafkaDownlinkPublisher+KafkaTopicProperties
        │   ├── trigger/config/                 # TriggerKafkaProperties+TriggerProperties(@RefreshScope)
        │   ├── datalake/config/                # DataLakeProperties
        │   ├── pingcode/{core,config}/         # Feign 客户端+TokenManager+RedisKey+Properties(12+2)
        │   ├── driveraudio/{core,config,vo}/   # 语音平台 Feign+Properties
        │   ├── dingtalk/                       # 机器人 Feign+Service
        │   ├── mybatis/{,handler,typehandler}/ # MybatisPlusConfiguration+DataCollectionDBFieldHandler+6 JSONB/时间 Handler
        │   ├── async/config/                   # AsyncConfiguration
        │   └── security/config/                # SecurityConfiguration(permitAll 规则)
        ├── job/
        │   ├── trigger/                        # 7 Job（17 个 @Scheduled）
        │   ├── tagging/TagPlanExpireJob.java   # 1 个 @Scheduled
        │   └── aop/                            # ScheduledTaskLockAspect+RunOnEveryNode(未使用)
        ├── mq/
        │   ├── consumer/                       # TriggerKafkaUpstreamConsumer+ClipStandardizeCallbackConsumer
        │   ├── producer/DataLakeEventProducer.java
        │   └── message/                        # TriggerUploadCompletedMessage + trigger/(上行报文+配置trigger项) + tagging/(CLIP回调)
        └── util/BosUtil.java                   # BOS/STS 客户端封装
    └── src/main/resources/
        ├── application.yaml + application-{local,ali-adc-dev,ali-adc-test,ali-adc-online}.yaml
        ├── logback-spring.xml                  # 主日志+车辆心跳状态独立日志(SLS采集)
        ├── mapper/tagging/*.xml                # 4 个自定义 SQL
        ├── schema/trigger-def.schema.json      # 规则定义 draft-07 结构校验
        └── sql/tagging/dc_tag_schema.sql       # tagging 域 7 表 DDL（DBA 手动执行）
    └── src/test/java/.../service/tagging/      # 7 测试类 + resources/tagging 夹具
```

Java 文件总数 324（主源码 317 + 测试 7）。

## 5. 启动方式

```bash
mvn -pl adc-data-collection-server -am compile        # 编译（README）
mvn -pl adc-data-collection-server -am package -DskipTests
java -jar adc-data-collection-server/target/adc-data-collection-server.jar   # 默认 local profile，端口 8080
```

启动类 `J/DataCollectionApplication.java`：@EnableScheduling、@EnableFeignClients（本服务 + **com.deepway.adc.datamini.api**）、@MapperScan（dal.postgresql + dal.mapper 两套包）。配置加载链与前置依赖见 07。

## 6. 关键架构事实（速览，详见 02/05/06）

1. **车端直传 BOS**：本服务只签发前缀限定 STS 凭证（7200s），文件不经过服务端；上传状态经 Kafka 回执，丢失靠 BOS 反查补偿。
2. **入湖至少一次**：任务级原子发送（缺 oss_key 整体暂缓），成功才标记 dataLakeSent，失败靠 60s 补偿重发；下游按 taskId 幂等。
3. **合并判定靠共享表**：dm_trigger_data 由 adc-data-management 维护（同 PG 库），本服务只读 countByEventId，60s 轮询置 MERGED。
4. **配置下发串行单车**：同批次同阶段同一时刻只有一辆车 in-flight，ACK 驱动推进；离线/版本不匹配跳过；必达 Job 每分钟兜底 TIMEOUT 车辆。
5. **打标匹配责任边界**：只删/写 mining 中 source=DC_MANUAL/DC_HISTORY_MANUAL 的结果行，不碰 AI/挖掘来源；先删后写+clip 级 Redisson 锁保证幂等。
6. **打标台无平台登录态**：访问码（8 位）+stationToken（Redis 8h 滑动）双层鉴权，经 adc-open 网关暴露外网；防爆破 5 次锁 15min。
7. **Kafka 上行吞异常不重投**：可靠性靠 messageId 去重锁 + 18 个定时补偿任务，而非 MQ 重试。
8. **策略快照随事件**：上传规则引擎在事件上报时匹配一次，快照落 trigger_event.upload_rule_policy，后续建任务/补偿/重传读快照不重新匹配。

## 7. 文档导航

| 文档 | 内容 |
|---|---|
| [AGENT.md](AGENT.md) | 入口：模块地图/关键事实/路径约定 |
| [01-overview.md](01-overview.md) | 本文：定位/技术栈/包结构/启动 |
| [02-architecture.md](02-architecture.md) | 分层架构+mermaid+基础设施 |
| [03-data-model.md](03-data-model.md) | 24 DO/表/字段语义/枚举状态机/ER |
| [04-api.md](04-api.md) | 70 管理端点+11 RPC+出站 Feign 契约 |
| [05-business-flows.md](05-business-flows.md) | 6 条核心流：方法级调用链+时序图+事务边界 |
| [06-data-flows.md](06-data-flows.md) | MQ/Kafka/18 定时任务/BOS/SLS/Redis 键/跨项目契约 |
| [07-config-deploy.md](07-config-deploy.md) | 配置加载链/profile/配置项/日志/排障/遗留风险 |
| [08-glossary.md](08-glossary.md) | 术语表（带代码锚点） |
