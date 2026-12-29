# 02 — 架构（adc-data-collection）

> 路径约定见 [AGENT.md](AGENT.md)。

## 1. 分层架构

```mermaid
flowchart TB
    subgraph 接入层
        C1[管理端 Controller<br/>/admin-api/collection/**<br/>10 Controller 70 端点]
        C2[RPC 实现 TagStationApiImpl<br/>/rpc-api/collection/tagging-station<br/>经 adc-open 网关暴露外网]
        C3[Kafka 上行消费者<br/>TriggerKafkaUpstreamConsumer]
        C4[RocketMQ 消费者<br/>ClipStandardizeCallbackConsumer]
        C5[18 个 @Scheduled Job<br/>+ ScheduledTaskLockAspect 集群锁]
    end
    subgraph 业务层
        S1[trigger 域服务群<br/>TriggerEventService/TriggerUploadService/<br/>TriggerReleaseService/TriggerConfigService/<br/>UploadRuleEnginePolicyService/…]
        S2[tagging 域服务群<br/>TagStationService/TagPlanService/<br/>TagClipService/TagRecordService/…]
        S3[support 组件<br/>ClipMatchEngine/ClipNoParser/<br/>TagResultRpcManager/TagTreeRpcManager/<br/>TagClipBatchTaskManager/TagClipMatchLockManager]
    end
    subgraph 数据层
        R1[repository/tagging 7 仓储<br/>+ query 6 Query 对象]
        M1[dal/postgresql/trigger 16 Mapper<br/>dal/mapper/tagging 7 Mapper<br/>MyBatis-Plus + 4 自定义 XML]
        M2[dal/redis/tagging 4 Redis DAO<br/>StringRedisTemplate]
        DO[24 DO：trigger 16 + tagging 7 + system 1]
    end
    subgraph 基础设施 framework/
        F1[kafka: Producer+DownlinkPublisher+TopicProperties]
        F2[bos: BosClientConfig+BosProperties / util BosUtil]
        F3[datalake: DataLakeProperties / mq DataLakeEventProducer]
        F4[pingcode: Feign+TokenManager+Redis 反向缓存]
        F5[driveraudio/dingtalk: Feign 客户端]
        F6[mybatis: JSONB TypeHandler×6 + DataCollectionDBFieldHandler]
        F7[trigger config: TriggerProperties/TriggerKafkaProperties @RefreshScope]
        F8[security/async: SecurityConfiguration/AsyncConfiguration]
    end
    subgraph 外部
        PG[(PostgreSQL 单数据源<br/>含共享表 dm_trigger_data/system_users)]
        RD[(Redis/Redisson)]
        KF[Kafka 车端 7 topic]
        RMQ[RocketMQ adc_dm_data_lake_event_*]
        BOS[(百度 BOS+STS)]
        SLS[(阿里云 SLS)]
        MI[adc-data-mining Feign]
        PC[PingCode REST]
        DA[语音平台/钉钉]
    end
    C1 --> S1 & S2
    C2 --> S2
    C3 --> S1
    C4 --> S2
    C5 --> S1 & S2
    S2 --> S3
    S1 --> M1
    S2 --> R1 --> M1
    S2 --> M2
    S3 --> MI
    M1 --> DO --> PG
    M2 --> RD
    S1 --> F1 --> KF
    S1 --> F2 --> BOS
    S1 --> F3 --> RMQ
    S1 --> F4 --> PC
    S1 --> F5 --> DA
    S1 --> SLS
    M1 -.JSONB/时间填充.-> F6
```

**分层约定**：
- Controller 只做参数校验/委派（VO ↔ DTO 经 MapStruct/BeanUtils）；业务在 Service；tagging 域多一层 Repository（封装 Query 对象与 Mapper），trigger 域 Service 直接注入 Mapper。
- **两套 Mapper 包并存**：`dal/postgresql/trigger`（历史命名，实际 PG）与 `dal/mapper/tagging`，@MapperScan 同时扫描；DO 全部在 `dal/dataobject/{trigger,tagging,system}`。
- **DO 风格分裂**：tagging DO 继承框架 BaseDO（creator/updater 自动填充）+ @KeySequence 序列主键；trigger DO 为纯 POJO，靠 `J/framework/mybatis/handler/DataCollectionDBFieldHandler.java` 按字段名兜底填充 createTime/updateTime，且 **updateFill 强制刷新 updateTime**（框架默认仅 null 时填充，先 select 再 update 会带旧值——类注释明确此差异）。
- JSONB 映射：`@TableName(autoResultMap=true)` + `@TableField(typeHandler=PostgresJsonb*TypeHandler.class)` 显式声明（`J/framework/mybatis/typehandler/` 6 个：Map/List/StringList/CategoryPath/LocalDateTime 等），不依赖包扫描（base-package 配置遗留指向错误包，见 07）。

## 2. 关键架构机制

### 2.1 并发控制（Redisson 锁矩阵）

| 锁 | 粒度 | 参数 | 场景 |
|---|---|---|---|
| kafka-message:lock:{messageId} | 消息 | wait6s/lease30s | 上行幂等 |
| event:lock:{eventId} | 事件 | wait6s/lease30s | 事件上报互斥 |
| pingcode:event:{eventId} | 事件 | wait2s/lease30s | 建单互斥（竞争失败轮询等待结果） |
| upload-task:create:lock:{eventId} | 事件 | wait6s/lease30s | 建任务互斥，**解锁注册在事务 afterCompletion** |
| upload-task:status:lock:{taskId} | 任务 | wait6s/lease-1(看门狗) | 状态回执互斥，事务后解锁 |
| config-release:advance:{releaseBatch} | 批次 | wait2s/lease30s | 发布串行推进 |
| vehicle-heartbeat:lock:{vin} | 车辆 | — | 心跳 upsert |
| collection:tagging:clip:match:{clipId} | CLIP | wait30s/看门狗 | 匹配互斥（回调/重匹配/批量共用） |
| collection:tagging:clip:batch:running + owner:{taskId} | 全局/任务 | — | 批量任务集群单实例 |
| lock:scheduled:{类}#{方法} | 任务方法 | **wait0**/lease55s | 定时任务集群互斥（抢不到立即跳过） |

键前缀：trigger 域 `adc:data-collection:trigger:`（TriggerRedisKeyConstants）；tagging 域 `dc:tag:*` 与 `collection:tagging:*`（TagClipMatchPolicyEnum）。

### 2.2 可靠性设计（补偿优先于重试）

- **Kafka 上行**：消费者吞异常不重投 → messageId 去重 + 状态机 CAS + 7 个上传补偿 Job（BOS 反查/任务修复/事件修复/入湖重发/合并轮询/过期标记/配额对账）。
- **RocketMQ 入湖**：发送失败不标记 dataLakeSent → 60s 补偿重发（至少一次）；task 级原子（缺 oss_key 整体暂缓）。
- **RocketMQ CLIP 回调**：锁类错误无条件重投；业务错误≤16 次后终止（台账 FAILED 可手动重匹配）；幂等=台账状态检查+先删后写。
- **配置下发**：ACK 超时 30s → 按记录级重试策略 RETRY_PENDING → 必达 Job 每分钟兜底（每车最新 TIMEOUT 记录，在线+版本匹配才重发）。
- **状态修正防翻转**：repair 只允许往终态修正（EXPIRED/FAILED 不回退 UPLOADING）；乐观条件 eq(旧状态)；MERGED 为事件级终态不受任务聚合影响；REJECTED_UPLOAD 只允许被 COMPLETED/MERGED/FAILED 覆盖。

### 2.3 事务边界原则

- 事件上报**无外层事务**（含 PingCode HTTP/轮询/MQ，长事务占连接）；建上传任务单事务（任务+文件+事件状态+配额用量同生共死）。
- 跨服务写入（mining 标签结果）**无分布式事务**：clip 级锁 + 台账状态 + 先删后写幂等；失败台账 FAILED 由 MQ 重投/手动重匹配修复。
- 打标台单条操作靠单 SQL 原子（HSETNX/SETNX/GREATEST/LEAST 原子 UPDATE），无显式事务。

### 2.4 多租户与鉴权

- 租户恒默认 1：Kafka 消费 runWithDefaultTenant、定时任务切面设 TenantContextHolder；dc_tag_plan/dc_tag_plan_item 无 tenant_id 列（ignore-tables）。
- 管理端走平台 OAuth2（adc-portal token）；外网打标台 permitAll+访问码/stationToken 双层；面板与批量匹配 @PermitAll（面板另 @TenantIgnore）。
- 操作人：管理端 TriggerOperatorResolver（登录用户名→昵称→system 兜底，查共享表 system_users）；外网=访问码绑定 tagger；MQ/Job=system。

## 3. 基础设施清单

| 设施 | 组件/配置类 | 用途 |
|---|---|---|
| PostgreSQL | adc-spring-boot-starter-mybatis；连接串 Nacos | 唯一 JDBC 数据源；24 表（2 张共享只读） |
| Redis | adc-spring-boot-starter-redis（Redisson）+ StringRedisTemplate | 锁/会话/幂等/打点/进度/反向缓存/计数 |
| Kafka | spring-kafka；TriggerKafkaProperties（7 topic）+ KafkaTopicProperties（通用 map） | 车端双向协议通道 |
| RocketMQ v5 | rocketmq-v5-client-spring-boot-starter 2.3.6；DataLakeProperties | 入湖通知（生产）+ CLIP 回调（消费） |
| 百度 BOS | bce-java-sdk 0.10.424；BosClientConfig/BosProperties/BosUtil | STS 签发/预签名下载/对象反查 |
| 阿里云 SLS | aliyun-log 0.6.158；TriggerProperties.vehicleHeartbeatSls | 在离线日志查询（GetLogs）；写入经 logback 独立文件采集 |
| Nacos | spring-cloud-alibaba discovery+config | 注册+全部业务配置下发；@RefreshScope 热刷新 |
| PingCode | PingCodeFeignClient/AuthFeignClient/TokenManager | OAuth2 token 缓存+工单 REST |
| 语音平台/钉钉 | DriverAudioFeignClient/DingTalkRobotFeignClient | 语音记录分页/告警 webhook |
| 线程池 | AsyncConfiguration；TagClipBatchTaskManager 自建 coordinator(1)+workers(4,队列500,AbortPolicy) | 异步与批量匹配 |
| 接口文档 | springdoc+knife4j（/v3/api-docs、/swagger-ui） | |
| 监控 | spring-boot-starter-actuator；SkyWalking appender 已注释停用 | |

## 4. 与相邻系统的架构关系

```mermaid
flowchart LR
    V[车端] <-->|Kafka 7topic| DC[adc-data-collection]
    V -->|STS直传| BOS[(BOS)]
    DC -->|RocketMQ trigger-upload-completed| DM[adc-data-management]
    DM -->|合并写 dm_trigger_data 同库| PG[(PG)]
    DC -->|只读 countByEventId| PG
    DM -->|RocketMQ clip-standardize-callback| DC
    DC -->|Feign TagResultApi/TagTreeApi| MI[adc-data-mining]
    MI -->|infra_tag_result| MPG[(mining PG)]
    OPEN[adc-open网关] -->|tagging-station RPC| DC
    T[外网打标人员] --> OPEN
    FE[adc-portal-admin 管理端] -->|/admin-api/collection/**| DC
    DC -->|REST| PC[PingCode]
    DC -->|Feign| DA[语音平台]
    DC -->|webhook| DT[钉钉]
    DC <-->|GetLogs/文件采集| SLS[(SLS)]
```

- **adc-data-management**：入湖消息消费方+合并执行方；共享 dm_trigger_data 表；CLIP 标准化回调生产方（经流水线）。
- **adc-data-mining**：标签结果存储方（infra_tag_result，本服务只写 DC_MANUAL/DC_HISTORY_MANUAL 来源）+标签树提供方；Maven 契约 jar 显式钉版 1.0-SNAPSHOT。
- **adc-portal**：管理端前端+用户表（system_users 共享）+OAuth2 token 颁发。
- **adc-open**：外网打标台 RPC 转发网关。
