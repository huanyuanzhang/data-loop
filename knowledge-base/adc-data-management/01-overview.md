# 01 — 项目总览（adc-data-management）

> 路径约定见 [AGENT.md](AGENT.md)。行号为勘探快照，定位以类名/方法名为准。

## 1. 定位与业务域

adc-data-management 是数据闭环的**数据管理服务**，也是 clip-viewer（cloud_viewer 前端）的后端。业务域按数据生命周期划分：

| 域 | 职责 | 核心代码 |
|---|---|---|
| 入湖（bos/rawdata/slice/trigger） | BOS 事件 webhook → MQ → raw/slice/trigger 三域登记；ebag master/slave 配对切 clip | `J/service/bos/`、`J/service/rawdata/`、`J/service/slice/`、`J/service/trigger/` |
| clip 生命周期 | 切分回调建 clip → 触发标准化 → 标准化回调登记产物/帧索引 → 质检/生命周期管理 | `J/service/clip/ClipServiceImpl.java`、`J/mq/consumer/strategy/` |
| 标注 GT | 标注平台回传 labelStatus、GT 产物登记/拷贝/撤销 | `J/service/clip/ClipServiceImpl.java`（annotationCallback 等） |
| 数据集 | 创建（MANUAL/MINING/GT/ANNOTATION）、挖掘导入、版本发布、Parquet 资产、仿真预热、跨云同步 | `J/service/dataset/` |
| viz 可视化 | clip 索引/成员字节/预签名直连 BOS、topic 帧读取、文件树、STS、标签树透传 | `J/service/viz/`、`J/controller/admin/viz/` |
| datajob 边缘作业 | PingCode 事件 → req job → 按数据位置分发 → WebSocket 下发边缘 agent → 状态跟进 | `J/service/datajob/` |
| 历史数仓 | StarRocks 外部只读表（PingCode-BOS 映射、切片全量） | `J/dal/dataobject/history/`、`J/service/history/` |

## 2. Maven 模块

聚合 POM：`pom.xml`（revision `2026.05-SNAPSHOT`，公司 BOM `adc-dependencies` `2026.06-SNAPSHOT` 统一版本）。

### adc-data-management-api（对外契约 jar，7 个 Java 文件）

| 文件 | 说明 |
|---|---|
| `A/api/clip/ClipApi.java` | Feign 契约：`POST /rpc-api/data/clip/list-by-ping-codes`（单次 ≤1000 个 pingCode） |
| `A/dto/ClipDTO.java`、`A/dto/ClipListByPingCodeReqDTO.java`、`A/dto/IdStatusDTO.java` | 传输对象 |
| `A/enums/ApiConstants.java` | `PREFIX = /rpc-api/data` |
| `A/enums/ErrorCodeConstants.java` | 错误码段 `1_001_000/001/002/003/005` |
| `A/request/PingCodeWebhookReq.java` | PingCode webhook 请求体 |

### adc-data-management-server（业务主体，约 498 Java 文件）

顶层包（`J/`）：`api`（RPC 实现）、`controller`、`convert`（MapStruct）、`dal`、`enums`、`framework`、`infrastructure`、`job`、`mq`、`repository`、`service`、`util`。

- `controller/admin/`：bos、clip、dataset（含 sync 子包）、layout、pingcode（AutoSliceController）、rawdata、slice、trigger、viz（5 个 Controller）+ vo。
- `controller/rpc/clip/ClipRpcController.java`：实现 ClipApi，`@TenantIgnore`。
- `service/`：bos、clip、datajob、dataset、dto、history、layout、pipeline、rawdata、slice、trigger、viz。
- `framework/`：biz（DataBizProperties）、bos（BosClientConfig/BosProperties）、datalake（DataLakeProperties/DataLakeTenantResolver）、dingtalk（告警）、mybatis（StoragePathInterceptor/PostgresJsonbStringListTypeHandler/PostgresLocalDateTimeTypeHandler）、pingcode（PingCodeFeignClient/TokenManager）、rpc（5 个 Feign 客户端）、scheduling（ScheduledTaskLockAspect/@RunOnEveryNode）、security（SecurityConfiguration）、storage（ObjectStorageProperties）、trace（TraceIdFilter/TraceIdAspect）、viz。
- `dal/dataobject/`：clip(5)、dataset(8)、rawdata(2)、slice(1)、trigger(1)、viz(1)、layout(1)、history(2)；`dal/mysql/` 对应 Mapper；`dal/redis/RedisKeyConstants.java`。
- `mq/`：consumer（DataLakeEventConsumer + strategy/ 11 策略 + Factory）、producer（DataLakeEventProducer）、message。
- `job/`：9 个 Job 类 + aop/ + params/。
- `util/`：BosUtil（百度 BOS 主存储工具）、ObjectStorageUtilFactory/ObjectStorageUtil/BosObjectStorageUtil/OssUtil/S3Util（跨云）、StoragePathUtil、TimeUtils、VehicleNoUtils、FileSizeUtils、PingCodeUtils。

## 3. 技术栈与版本（server pom.xml）

| 组件 | 版本/说明 |
|---|---|
| Java | 17 |
| Spring Boot | 3.5.9 |
| Spring Cloud Alibaba | Nacos discovery + config（BOM 管理） |
| MyBatis-Plus | PG 单数据源；id-type NONE（智能：@KeySequence 序列 / 自增）；逻辑删 1/0 |
| RocketMQ | v5 spring-boot-starter 2.3.6 |
| Redisson | 分布式锁 / RAtomicLong / Redis Hash |
| OpenFeign | okhttp 连接池；`@EnableFeignClients` 扫 `framework.pingcode`、`framework.rpc` |
| WebSocket | 边缘 agent 通道 `/ws/v1/data-slice-agent` |
| spring-retry | `@EnableRetry`；标准化触发/相机有损/切片触发 @Retryable |
| parquet-avro | 1.13.1（数据集资产 Parquet 写） |
| hadoop-common | 3.3.6（排除 mapreduce 等重依赖，仅本地文件 OutputFile 所需） |
| scrimage-webp | 4.3.5（viz 图片 WebP 压缩） |
| aliyun-sdk-oss | 3.17.4（跨云目标） |
| aws-sdk-s3 | 2.57.10（跨云目标） |
| bce-java-sdk | 0.10.424（百度 BOS 主存储） |
| pipeline-platform-client | 0.0.2-SNAPSHOT（流水线平台契约） |
| adc-portal-system-api | portal 用户 RPC 契约 |
| lombok / mapstruct | 1.18.42 / 1.6.3 |
| Caffeine | viz TopicFrameCache 本地缓存 |

## 4. 启动方式

- 启动类：`J/DataManagementApplication.java`
  - `@EnableRetry`、`@EnableScheduling`、`@EnableFeignClients(basePackages = {framework.pingcode, framework.rpc})`
- 端口：`8080`（`R/application.yaml`）
- 默认 profile：`local`；配置导入链 `spring.config.import: optional:classpath:application-local.yaml + nacos:adc-data-management-{profile}.yaml`（详见 07）。
- 本地启动依赖：PG、Redis、RocketMQ、Nacos（local profile 可绕过 Nacos 用本地 yaml）、BOS 凭证。
- 构建：`mvn -pl adc-data-management-server -am package`（版本由公司 BOM 决定，需可访问公司 Nexus）。
- 调度线程池：`SchedulingConfiguration` poolSize=5（`J/framework/scheduling/`）。

## 5. 仓库内文档现状

- `README.md`：仅 1 行，无实质内容。
- `.trae/documents/viz-index-rt-optimization.md`：viz 索引 RT 治理**设计计划**（P0 缓存/单飞/限流/流式，P1 compact 预生成）——**尚未实现**（代码中无 IndexResponseCache/CompactIndexGenerator）。
- `DatasetSyncServiceImpl` javadoc 引用的 `docs/dataset-cross-cloud-sync-design.md` 等设计文档**在仓库中不存在**（全仓仅上述 2 个 md），跨云同步设计以代码与本知识库 05/06 为准。