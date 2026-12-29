# 07 — 配置与部署（adc-data-collection）

> 路径约定见 [AGENT.md](AGENT.md)。**敏感值一律占位符**（仓库 yaml 中存在的真实密钥在本文档以 `<PLACEHOLDER>` 表示，并标注风险）。

## 1. 配置加载链

```mermaid
flowchart TD
    A[application.yaml 基座<br/>R/application.yaml] --> B["spring.config.import:<br/>① optional:classpath:application-${profile}.yaml<br/>② optional:nacos:adc-data-collection-${profile}.yaml"]
    B --> C[profile yaml 提供 Nacos 连接<br/>server-addr/namespace/group/AK-SK]
    C --> D[Nacos 配置中心<br/>JDBC/Redis/Kafka/RocketMQ/BOS/PingCode 等全部业务连接串]
    D --> E["@ConfigurationProperties Bean<br/>@RefreshScope 热刷新(TriggerProperties/BosProperties/KafkaTopicProperties)"]
```

- 默认 profile：`local`（application.yaml L6）。
- **仓库内 yaml 不含任何 JDBC/Redis/MQ 连接串**——全部由 Nacos `adc-data-collection-{profile}.yaml` 下发；本地排障需先确认 Nacos 可达。
- `spring.main.allow-circular-references: true`（三层架构循环依赖，框架约定）。

## 2. Profile 一览（`R/application-{profile}.yaml`）

| profile | Nacos server-addr | namespace | 认证 | 用途 |
|---|---|---|---|---|
| local | `10.72.6.53:8848` | `4274844a-d7da-4e56-8b62-a849d974b987`（dev） | username/password=`<NACOS_USER>`/`<NACOS_PASSWORD>`（仓库明文默认凭证，建议改环境变量） | 本地开发 |
| ali-adc-dev | `mse-21ecb6b0-nacos-ans.mse.aliyuncs.com:8848` | `cd8d3aee-f0b1-4017-b854-8787a7a5ef98` | AK/SK=`${NACOS_ACCESS_KEY:<PLACEHOLDER>}`/`${NACOS_SECRET_KEY:<PLACEHOLDER>}` | 阿里云开发 |
| ali-adc-test | 同上 | `96487482-0f5f-432f-9306-050c833a5e52` | 同上 | 阿里云测试 |
| ali-adc-online | 同上 | `4d36d83d-335a-4bc3-984f-52dba0cafb1a` | 同上 | 阿里云生产 |

**安全风险（与 adc-data-mining 同款问题）**：三个 ali profile 的 `${NACOS_ACCESS_KEY:...}`/`${NACOS_SECRET_KEY:...}` **默认值内嵌真实阿里云 AK/SK**（application-ali-adc-dev.yaml L18-19 等）。环境变量未设置时直接生效，密钥已进 Git 历史。建议：移除默认值、轮换密钥、改用 RAM 角色/密钥管理。本文档不复述真实值。

## 3. 配置项清单（`adc.*` 自定义命名空间）

### 3.1 数据入湖 `adc.data-lake.*`（DataLakeProperties，`J/framework/datalake/config/DataLakeProperties.java`）

| 键 | 默认值 | 说明 |
|---|---|---|
| mq-topic | `adc_dm_data_lake_event_test` | RocketMQ topic（入湖生产+CLIP 回调消费共用） |
| mq-consumer-group | `CID-ADC-DC-GROUP-TEST` | CLIP 回调消费组 |
| mq-tag-slice-data-create/created | slice-data-create/created | 预留 tag（本服务无代码使用） |
| mq-tag-raw-data-create/created | raw-data-create/created | 预留 tag |
| mq-tag-trigger-upload-completed | trigger-upload-completed | 入湖通知 tag |
| mq-clip-tag | clip-standardize-callback（@Value 默认） | CLIP 回调 tag |
| mq-clip-tag-enabled | true | 回调消费开关 |
| mq-clip-tag-max-retry | 16 | 瞬时错误最大重投次数 |
| default-tenant-id | 1 | Kafka 消费/定时任务默认租户 |

### 3.2 车端 Kafka `adc.trigger-kafka.*`（TriggerKafkaProperties）

7 个 topic（config/event/upload 下行 + config/event/upload/heartbeat 上行）+ mq-consumer-group-upstream + mq-producer-enabled(默认 true)。**无代码默认值，必须 Nacos 配置**，否则上行监听 topics 为空、下行 publish 跳过。

### 3.3 Trigger 运行参数 `adc.trigger.*`（TriggerProperties，@RefreshScope）

| 键 | 默认值 | 说明 |
|---|---|---|
| config-delivery-ack-timeout-seconds | 30 | 配置下发 ACK 超时 |
| vehicle-heartbeat-sls.enabled | false | SLS 在离线查询开关 |
| vehicle-heartbeat-sls.endpoint/access-key-id/access-key-secret/project/logstore | 无（敏感占位） | 阿里云 SLS 连接 |
| vehicle-heartbeat-sls.default-query-hours | 168（7天） | 默认查询窗口 |
| vehicle-heartbeat-sls.default-line / reverse | 100 / true | 行数/倒序 |
| disk-alert.enabled | false | 磁盘告警开关 |
| disk-alert.threshold-percent | 无 | 告警阈值（%） |
| disk-alert.webhook-url | `<DINGTALK_WEBHOOK>` | 钉钉机器人 |
| disk-alert.vehicle-owners | {} | 车辆→负责人 map（@提及） |
| disk-alert.cooldown-seconds | 3600 | 同车告警冷却 |

### 3.4 BOS `adc.bos.*`（BosProperties，@RefreshScope）

| 键 | 默认值 | 说明 |
|---|---|---|
| endpoint | `https://bj.bcebos.com` | BOS 服务地址 |
| sts-endpoint | 无（Nacos 下发，典型 `http://sts.bj.baidubce.com`） | STS 签发地址。**注意 hosts/内网 DNS 坑：STS 与 BOS 域名解析需可达，签发失败先查此处** |
| access-key-id / secret-access-key | `<BOS_AK>`/`<BOS_SK>` | 主账号凭证（仅服务端持有，车端只拿 STS 临时凭证） |
| download-expiration-minutes | 60 | 预签名下载 URL 有效期 |
| trigger-bucket-name | `adc-data-back-test` | 触发上传 bucket |
| trigger-sts-duration-seconds | 7200 | STS 有效期 |
| trigger-upload-prefix-root | `back_data/trigger_data` | 上传前缀根 |
| trigger-sts-permissions | PutObject/AbortMultipartUpload/ListParts/CompleteMultipartUpload | STS ACL 权限集 |
| region | bj | 区域 |

### 3.5 PingCode `adc.pingcode.*`（PingCodeProperties）

| 键 | 默认值 | 说明 |
|---|---|---|
| base-url | `https://pingcode.deepway.com/open` | OpenAPI 基址 |
| grant-type | client_credentials | OAuth2 模式 |
| client-id / client-secret | `<PINGCODE_CLIENT_ID>`/`<PINGCODE_CLIENT_SECRET>` | 凭证（Nacos） |
| url-pattern | `https://pingcode.deepway.com/pjm/items/{id}?#{identifier}` | 工单链接模板 |
| project-id | 无 | 建单目标项目 |
| work-item-type-id | bug | 工单类型 |
| data-address-property-key | 无 | 「数据地址」自定义属性 key（语音地址回写） |
| sync-enabled | true | 事件自动建单总开关 |
| assignee-enabled | true | MERGED 后责任人分配开关 |
| owner-triggers | {} | **负责人→triggerId 列表**（代码 getTriggerOwnerMapping 反转为 triggerId→负责人；同 trigger 多人取配置序第一） |

### 3.6 驾驶员语音 `adc.driver-audio.*`（DriverAudioProperties）

base-url（无默认）、match-window-seconds=30（事件时间±窗口）、match-retention-days=1（只匹配近 1 天事件）、match-batch-size=100、dest-bucket（语音文件目标 bucket）。

### 3.7 通用 Kafka topic `adc.kafka.topics.*`（KafkaTopicProperties，@RefreshScope）

Map<String,String> 通用 topic 注册表（DataCollectionKafkaProducer 使用）。

### 3.8 框架/中间件（application.yaml）

| 段 | 关键项 | 说明 |
|---|---|---|
| server | port=8080 | |
| mybatis-plus | id-type=NONE（智能适配）、logic-delete-value=1/not-delete=0、type-aliases-package/type-handlers-package=`${adc.info.base-package}.…` | **adc.info.base-package=com.deepway.adc.data.management（L143，复制遗留指向错误包）**；实际 DO 在 data.collection 包。因 XML 用全限定类名、DO 显式 @TableField(typeHandler=…)，功能不受影响，但属待清理遗留 |
| mybatis-plus.encryptor | password=`<ENCRYPTOR_PASSWORD>`（L86-87 明文，敏感占位） | 字段加密器 |
| adc.datajob | ws-auth-tokens=[`<WS_TOKEN>`]（L148-149 明文，敏感占位） | datajob WebSocket 鉴权 token（本服务无对应代码，遗留） |
| adc.tenant | enable=true；ignore-urls=/rpc-api/collection/**；ignore-tables=dwd_pingcode_bos_map_hi/ods_bos_slice_full_di/dc_tag_plan/dc_tag_plan_item | 前两张 StarRocks 表为配置遗留（无 Mapper） |
| rocketmq.producer | group=adc-data-collection_PRODUCER | name-server 等由 Nacos 下发 |
| spring.kafka | producer acks=1/retries=3/JsonSerializer；consumer earliest/StringDeserializer；listener missing-topics-fatal=false | bootstrap-servers 由 Nacos 下发 |
| xxl.job | executor.appname/logpath/accessToken=default_token | **遗留配置：无 XXL-Job 依赖与代码，全部任务走 @Scheduled** |
| springdoc/knife4j | api-docs=/v3/api-docs、swagger-ui=/swagger-ui | 接口文档 |
| logging | file.path=/app/logs、file.name=${path}/adc-data-collection.log；level 含 `com.deepway.adc.data.management.dal.mysql: DEBUG`（**又一处复制遗留：包名指向 management 且 mysql 不存在**） | |
| easy-trans | is-enable-global=false | 全局翻译禁用 |

## 4. 日志（`R/logback-spring.xml`）

| Appender | 输出 | 滚动 | 说明 |
|---|---|---|---|
| STDOUT | 控制台 | — | root INFO |
| FILE（经 ASYNC 异步） | `${LOG_FILE}`=/app/logs/adc-data-collection.log | 10MB/份，保留 30 天 | 主日志 |
| VEHICLE_HEARTBEAT_STATUS_FILE | `${LOG_PATH:-${user.home}/logs}/vehicle-heartbeat-status.log` | 100MB/份，30 天 | logger `VEHICLE_HEARTBEAT_STATUS_LOG`（additivity=false），**%msg%n 纯 JSON 供 SLS 采集**；本地未配 LOG_PATH 时兜底 ~/logs |
| SKYWALKING | GRPCLogClientAppender | — | **已注释停用**（root 未引用） |

## 5. 构建与启动

```bash
# 编译（README.md）
mvn -pl adc-data-collection-server -am compile
# 打包（server pom spring-boot-maven-plugin repackage）
mvn -pl adc-data-collection-server -am package -DskipTests
# 启动（默认 local profile）
java -jar adc-data-collection-server/target/adc-data-collection-server.jar
# 指定环境
java -jar … --spring.profiles.active=ali-adc-test
```

- 启动类：`J/DataCollectionApplication.java`（@SpringBootApplication + @EnableScheduling + @EnableFeignClients{collection, **datamini.api**} + @MapperScan{dal.postgresql, dal.mapper}）。
- Java 17；revision=2026.10-SNAPSHOT；BOM adc-dependencies 2026.06-SNAPSHOT。
- **仓库无 Dockerfile/Jenkinsfile/启动脚本**——容器化部署由外部 CI/CD 承载（/app/logs 路径暗示容器挂载）。
- 依赖前置：Nacos（配置+注册）、PG、Redis、Kafka、RocketMQ v5、BOS/STS 可达；mining 服务在线（Feign 标签写入）。
- 测试：`adc-data-collection-server/src/test/java/.../service/tagging/` 7 个测试类（TagClipCallbackTest/IT、TagClipBatchMatchTest、TagClipBatchTaskManagerTest、TagClipConsumerLockTest、TagStationAuditTest/SqlTest）+ `src/test/resources/tagging/` 夹具。surefire 3.5.3。

## 6. 技术栈版本表

| 组件 | 版本 | 来源 |
|---|---|---|
| Java | 17 | 根 pom L23 |
| Spring Boot | 3.5.9 | 根 pom L30 |
| Spring Cloud Alibaba（Nacos discovery+config） | 由 adc-dependencies BOM 管理 | 根 pom L42-43 |
| adc-dependencies BOM | 2026.06-SNAPSHOT | 根 pom L33 |
| adc-data-mining-api | **1.0-SNAPSHOT（显式钉版，跨服务契约不用 ${revision}）** | 根 pom L35 / server pom L35-36 |
| MyBatis-Plus（adc-spring-boot-starter-mybatis） | BOM 管理 | server pom L44 |
| PostgreSQL driver | BOM 管理 | server pom L100 |
| RocketMQ v5 client starter | 2.3.6 | server pom L88-89 |
| spring-kafka | BOM 管理 | server pom L84 |
| Redisson（adc-spring-boot-starter-redis） | BOM 管理 | server pom |
| OpenFeign + feign-okhttp | BOM 管理 | server pom L74-78 |
| 百度 BOS bce-java-sdk | 0.10.424 | server pom L120-121 |
| 阿里云 SLS aliyun-log | 0.6.158 | server pom L113-114 |
| networknt json-schema-validator | 1.5.9 | server pom L106-107 |
| protobuf-java | 3.25.5 | server pom L53-54 |
| protobuf-maven-plugin | 0.6.1（**src/main/proto 不存在，插件空转，遗留**） | server pom L192-193 |
| Lombok / MapStruct | 1.18.42 / 1.6.3 | 根 pom L29-31 |
| springdoc + knife4j | BOM 管理 | server pom L68 |
| maven-compiler / surefire | 3.14.0 / 3.5.3 | 根 pom L26-27 |

## 7. 排障指南

| 症状 | 排查路径 |
|---|---|
| 启动即报 Nacos 连接失败 | profile yaml 的 server-addr/namespace；ali 环境检查 NACOS_ACCESS_KEY/SECRET_KEY 环境变量（未设时落到仓库内嵌默认值——本身是安全隐患） |
| 上行 Kafka 无消费 | Nacos 是否配齐 adc.trigger-kafka.mq-topic-*-upstream（无默认值，空则 topics 数组为空）；消费组 mq-consumer-group-upstream |
| 车端收不到下发 | adc.trigger-kafka.mq-producer-enabled 是否 false；下行 topic 配置；TriggerDownlinkPublisher 日志（重试 3 次后放弃） |
| 事件重复/丢失 | messageId 去重锁 `kafka-message:lock:*`；**消费者吞异常不重投**——丢失靠补偿 Job（BOS 反查/状态修复/入湖补偿）兜底，查 trigger_event_history |
| 上传任务卡 AUTHORIZED/UPLOADING | STS 是否过期（markExpiredTasks 60s 置 EXPIRED）；车端 auth ack 是否到达；手动 refresh-token-by-events 重签 |
| 文件 COMPLETED 但未入湖 | dataLakeSent 标记；任一文件缺 oss_key 会整体暂缓（L1604）；compensateDataLakeSendScheduled 60s 重发；查 RocketMQ topic/tag 与 producer group |
| 任务 COMPLETED 但事件不 MERGED | dm_trigger_data 是否有该 eventId（data-management 合并侧问题）；markDataMergedScheduled 只扫 7 天内任务 |
| STS 签发失败 | adc.bos.sts-endpoint 可达性（hosts/DNS）；AK/SK 权限；trigger-sts-permissions ACL |
| CLIP 回调不消费 | adc.data-lake.mq-clip-tag-enabled；tag 是否匹配（默认 clip-standardize-callback）；消费组与 data-management 侧是否冲突 |
| CLIP 台账 FAILED | match_error 字段（≤512）；多为 mining RPC 失败（31190）——查 mining 服务/Feign 超时；重投≤16 次后停止，需手动 rematch |
| 批量匹配提交 31177 | 全局锁被占（集群单任务）；查 Redis `collection:tagging:clip:batch:running`；进度 INTERRUPTED 表示执行实例重启，需按原条件重新提交 |
| 打标台登录锁定 | `dc:tag:station:login-fail:{code}` ≥5 次锁 15min；访问码过期/停用查 dc_tag_access_code |
| 打标记录时间异常 | 服务端盖章（客户端时刻仅存 client_ext 供偏差监控）；忘关打点>24h 截断；submit 时忘关打点直接废弃 |
| PingCode 未建单 | sync-enabled/project-id/priority(critical/high)/策略 allowsCreatePingcode；trigger_event_history pingCodeCreateFailed；token 失效查 PingCodeTokenManager |
| 责任人未分配 | assignee-enabled/owner-triggers 配置/Redis 成员反向缓存（10min 刷新）/事件须 MERGED |
| 定时任务多节点重复执行 | ScheduledTaskLockAspect 锁 `lock:scheduled:*`（wait0 抢不到即跳过）；Redis 不可用时任务会跳过而非重复 |
| 日志找不到 | 容器 /app/logs；本地 ~/logs（vehicle-heartbeat-status.log）；主日志 DEBUG 级别配置指向错误包（management.dal.mysql）不生效，需按实际包名 com.deepway.adc.data.collection 调整 |

## 8. 已知遗留/风险清单（勘探确证）

1. **Nacos AK/SK 内嵌默认值**（三个 ali profile）——密钥进 Git，需轮换+移除默认值。
2. `adc.info.base-package=com.deepway.adc.data.management`——复制自 data-management 的错误包名（影响 type-aliases/type-handlers 扫描路径，当前因显式声明未致故障）。
3. `logging.level.com.deepway.adc.data.management.dal.mysql: DEBUG`——同上遗留，且本服务无 mysql 包。
4. xxl.job 配置段存在但无依赖/代码——全部任务 @Scheduled。
5. protobuf-maven-plugin 配置但无 src/main/proto——空转。
6. tenant ignore-tables 含 StarRocks 外部表名但无 Mapper——配置遗留。
7. `adc.datajob.ws-auth-tokens`、`mybatis-plus.encryptor.password` 明文——敏感占位处理，建议移入 Nacos 加密配置。
8. README 健康检查路径 `/data/collection/health` 未含框架 `/admin-api` 前缀——以实际映射为准。
9. Kafka 上行消费者吞异常不重投——可靠性依赖补偿家族，新增消息类型时须同步设计补偿。
10. docs/ 目录为空（仅 .DS_Store）——本知识库为该项目首份系统文档。
