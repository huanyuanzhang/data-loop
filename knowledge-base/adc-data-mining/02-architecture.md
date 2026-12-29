# 02 — 架构设计（adc-data-mining）

> 路径约定见 [AGENT.md](AGENT.md)。

## 1. 分层架构总览

```mermaid
flowchart TB
    subgraph 入口层
        C[Controller 24个<br/>/admin-api/mining/**]
        RPC[RPC实现 TagResultApiImpl/TagTreeApiImpl<br/>/rpc-api/mining/**]
        MQC[MQ消费者×3]
        JOB[定时任务×9 @Scheduled]
    end
    subgraph 业务层
        S[service/impl 16个]
        TG[service/tagger 22个]
        SUP[service/support<br/>QueryEngine/MiningTaskExecutor/窗口锁]
        AD[service/adapter<br/>查询构建器/TagFormRouter]
    end
    subgraph 仓储层
        REPO[repository 34个<br/>Service不直接触Mapper]
    end
    subgraph 数据访问层
        PGM[dal/mapper PG 32接口<br/>MyBatis-Plus + XML]
        SDM[dal/mapper/selectdb 6接口<br/>纯MyBatis + XML]
    end
    subgraph 存储
        PG[(PostgreSQL 主库<br/>事务业务/账本/分区明细)]
        SD[(SelectDB 数仓<br/>只读OLAP视图)]
        RD[(Redis<br/>快照缓存/锁/计数器)]
    end
    subgraph 外部
        PP[pipeline-platform<br/>Feign/HTTP 发起run]
        PORTAL[adc-portal<br/>OAuth2/权限/租户 CommonApi]
        DING[钉钉 API<br/>token/工作通知/群机器人]
        RMQ[RocketMQ v5]
    end
    C --> S & TG
    RPC --> S
    MQC --> TG & SUP
    JOB --> TG & SUP
    S & TG --> SUP & AD
    S & TG & SUP --> REPO
    AD --> REPO
    REPO --> PGM --> PG
    REPO --> SDM --> SD
    TG --> PP
    S -.token校验.-> PORTAL
    TG --> DING
    SUP --> RMQ
    S & TG --> RD
```

**分层铁律**：Controller → Service → Repository → Mapper。Repository 是单 Mapper 薄封装（34 个类逐一验证）；复杂 Wrapper 组装集中在 `J/repository/query/tag/` 查询对象。

## 2. 双数据源架构（本项目最特殊的决策）

### 2.1 为什么自建而不用框架/dynamic-datasource

- 框架 `AdcMybatisAutoConfiguration`/`AdcDataSourceAutoConfiguration`/`MybatisPlusAutoConfiguration` 被显式排除（`R/application.yml` L34-51）。
- mybatis starter 排除 dynamic-datasource：框架 keyGenerator 依赖 `spring.datasource.dynamic.primary`，自建双源下会 NPE（server pom L96-122 注释）。
- 两套 SqlSessionFactory 完全隔离，Mapper 按包路由。

### 2.2 PG 主源（`J/config/DataSourceConfiguration.java`）

| Bean | 要点 |
|---|---|
| `pgDataSource` | HikariCP，绑定 `spring.datasource`，@Primary（L40-45） |
| `pgSqlSessionFactory` | MybatisSqlSessionFactoryBean（MP），加载 `classpath:mapper/pg/*.xml`（L47-59） |
| `@MapperScan("J/dal/mapper")` | REGEX excludeFilters 排除 `dal.mapper.selectdb.*`，防误绑（L27-37） |
| `pgTransactionManager` | @Primary（L61-65），所有 @Transactional 默认绑它 |

MP 装配（`J/config/MybatisPlusConfiguration.java`）：
- 分页插件 DbType **写死 POSTGRE_SQL**（防双源方言探测错，L31-36）；
- DefaultDBFieldHandler 自动填充 createTime/updateTime/creator/updater；
- GlobalConfig：`IdType.INPUT` + `PostgreKeyGenerator`（标签表 id 无 DEFAULT，靠 DO `@KeySequence` 取 PG 序列）、逻辑删除 1/0。
- JSONB：`J/dal/typehandler/PostgreSqlJsonbTypeHandler.java`（PGobject ↔ 对象）。

### 2.3 SelectDB 源（`J/config/SelectDBConfiguration.java`）

| Bean | 要点 |
|---|---|
| `selectDBDataSource` | DruidDataSource，绑定 `spring.selectdb`，MySQL 协议（L32-36） |
| `selectDBSqlSessionFactory` | **纯 MyBatis** SqlSessionFactoryBean（L38-49） |
| 库名替换 | XML **装载期**用 PropertyParser 替换 `${dbs.dws}/${dbs.ads}/${dbs.dwd}`（L60-86）。注释详述坑：MyBatis 3.5.6+ 运行期 variables 会静默置空 |
| 库名配置 | `J/config/SelectDbSchemaProperties.java`，前缀 `spring.selectdb.schemas`；**仅生产按数仓分层分库，其余环境单库** |

### 2.4 读写分工原则

- **PG**：一切需要 ACID 的状态——标签树/定义/结果明细/修改记录、mining_task 三表、tagger 全族账本、clip 基础信息。需要 advisory lock、FOR UPDATE、CAS、唯一索引幂等。
- **SelectDB**：大规模扫描/聚合——标签检索宽表、分布统计、时间窗日期串、clip 元数据、数据集 semi-join、打标进度、实体范围。只读，无写事务。
- **演进**：标签明细点查已从数仓 `dwd_tag_result_di` 迁至 PG `infra_tag_result`（`R/application.yml` L165 注释）；分组清单仍走数仓。汇总流因此是「PG 明细 + SelectDB 分组 + SelectDB 时间窗」三源拼装。

## 3. 并发防护体系（三件套 + 跨节点锁）

| 机制 | 实现 | 用在哪 |
|---|---|---|
| PG 事务级咨询锁 | `TagModifyRecordMapper` 注解 SQL `pg_advisory_xact_lock(hashtextextended(key,0))`；**返回类型必须 String**（PG void 经 pgjdbc 读为空串，声明 void 抛 ExecutorException，L21-24 踩坑注释） | 标签修改提交/确认串行化同目标键；多键去重升序加锁防死锁 |
| 行锁 FOR UPDATE | `TagModifyRecordRepository.selectByIdForUpdate`、`TaggerClipTagStatusMapper.selectByClipNoAndTaggerIdForUpdate`、`TagTreeVersionRepository.selectLatestByStatusesForUpdate` | 锁顺序恒为「咨询锁 → 行锁」 |
| 状态 CAS | `MiningTaskMapper.updateToRunning`、`TaggerTaggingTaskMapper.updateStatusCas`、`TaggerClipTagGapMapper.claim`（task_id IS NULL 原子认领）、`closeReadyWindow` | 防重唯一屏障，不寄托于分布式锁 |
| Redisson 窗口强锁 | `J/service/support/TaggerAccumulateWindowLock.java`：key `lock:tagger:accumulate-window`，200ms 自旋、30s 租期、10s 总时限超时抛异常 | 「缺口归入」与「关窗发起」互斥 |
| Redisson 调度降噪锁 | `J/framework/scheduling/aop/ScheduledTaskLockAspect.java`：拦截所有 @Scheduled，tryLock 等待 0s/租期 55s，key `lock:scheduled:<类全名>#<方法名>`；`@RunOnEveryNode` 可跳过 | 多节点只跑一份；**正确性另靠 DB CAS** |
| 独立事务 Bean | REQUIRES_NEW 独立 Bean（TaggerTaskStateTxService 等）规避自调用 AOP 失效；TransactionTemplate 逐条独立事务（confirmBatch 部分成功） | 见 05 文档 |

## 4. 线程池（6 个）

| Bean | 参数 | 位置 | 设计意图 |
|---|---|---|---|
| `query-executor` | core=max=50，queue=100，MDC 透传 TaskDecorator，**队列满抛 too_many_requests 快速失败** | `J/config/QueryExecutorConfiguration.java` L20-64 | 查询并行+熔断隔离 |
| `taskScheduler` | pool 5，CallerRuns，关闭等待 60s | `J/framework/scheduling/SchedulingConfiguration.java` L21-30 | @Scheduled 执行 |
| `tagResultPrepareExecutor` | min(CPU,8)，queue 64，CallerRuns | `J/config/tag/TagResultExecutorConfiguration.java` L21-35 | 标签写入前并行准备 |
| `tagResultPersistenceExecutor` | 固定 2 线程，queue 20，Abort | 同上 L37-49 | 给连接池留余量 |
| `tagUsageRegistryExecutor` | 1 线程，queue 2048，**满则丢弃+WARN**（靠对账补登记，绝不用 CallerRuns） | `J/config/tag/TagUsageRegistryExecutorConfiguration.java` L20-33 | 使用登记可丢可补 |
| `taggerGapImportExecutor` | 线程数=配置 parallelism，queue 200，CallerRuns | `J/config/TaggerGapImportExecutorConfiguration.java` L19-31 | 缺口批量导入 |

## 5. 查询引擎架构（service/support + adapter）

```mermaid
flowchart LR
    REQ[ClipQueryReqVO<br/>metadataFilter+tagFilter] --> QE[QueryEngineImpl.execute]
    QE --> V[条件值校验/预检<br/>缺collectTime→10007]
    V --> F[TagFilterFolder<br/>协议校验+左结合折叠]
    F --> R[TagFormRouter<br/>行域拆分/跨域OR校验/路由]
    R --> P[QueryPlanBuilder<br/>结构即路由]
    P --> M[MetadataSourceAdapter<br/>→MetadataQueryBuilder]
    P --> T[TaggingSourceAdapter<br/>→TaggingQueryBuilder/CombineTagQueryBuilder]
    M & T --> X[QueryExecutor<br/>CompletableFuture并行<br/>+CircuitBreaker源级熔断]
    X --> MG[ResultMerger<br/>clipId交集+排序+分页<br/>严格一致性:任一源失败→空集/报错]
    MG --> FT[ClipDetailFetcher<br/>PG基础+SelectDB元数据+标签]
```

- 自研熔断：`J/framework/observability/CircuitBreaker.java` + `CircuitBreakerRegistry.java`，按查询源配置 timeout/失败阈值/冷却（`R/application.yml` L133-170，per-source 覆盖 metadata/tagging/dist-tag/dist-time/dist-quality/clip-tag-summary）。
- 指标：`QueryMetricsRecorder`（Micrometer）+ `QueryEngineHealthIndicator`（actuator health）。
- 标签条件语义：身份锚跨行 AND（HAVING SUM>0）、WHERE OR 仅预过滤、行域（clip/target/frame）拆分、dt 未就绪 `1==1` 占位——详见 05 文档与 `doc/tag-cross-row-and-semantics.md`。

## 6. 安全 / 多租户 / RPC

- **认证**：`adc-spring-boot-starter-security`（OAuth2），token 校验经 `OAuth2TokenCommonApi` Feign 调 **adc-portal**。本地定制 `J/config/SecurityConfiguration.java`：放行 swagger/webjars、`/druid/**`、`/actuator/**`、`/rpc-api/data/**`。
- **多租户**：`adc-spring-boot-starter-biz-tenant`，`adc.tenant.enable=true`；ignore-urls 含 `/rpc-api/mining/**`、`/rpc-api/data/**`。tag 域 6 DO 全部 `@TenantIgnore`（表无 tenant_id 列）。
- **RPC 通道**：`/rpc-api/mining/**` 在 tenant 与 security 双双放行 = 内网免鉴权；api 模块 `A/enums/ApiConstants.java` 声明 NAME/PREFIX（框架只给 admin/app 自动加前缀，RPC 需自声明全路径）。
- **权限现状**：仅 tag 子包 6 Controller 挂 `@PreAuthorize`；TagModifyRecordController 权限点以 TODO 暂缓；Tagger 域与 Clip 查询域无方法级权限注解。

## 7. Feign 出站全景

| 客户端 | 目标 | 定义/注册 |
|---|---|---|
| `PipelineRunRemoteClient` | 服务名 `${pipeline-platform.client.service-name:pipeline-platform}`，path `/api/v1/pipelines` | 外部 jar；主类 `@EnablePipelinePlatformClients` 注册；使用方 `J/service/tagger/platform/HttpPipelinePlatformClient.java` |
| `DingTalkTokenFeignClient` | 直连 URL `https://api.dingtalk.com` | `J/manager/dingtalk/`，`DingTalkConfiguration` 显式注册 |
| `DingTalkOapiFeignClient` | 直连 URL `https://oapi.dingtalk.com` | 同上 |
| 框架 CommonApi（OAuth2Token/ApiErrorLog/Tenant/Permission/DictData） | 服务名 **adc-portal** | adc-framework-common jar，rpc starter 自动注册 |

平台派发三通道路由（`HttpPipelinePlatformClient.dispatch` L74）：local→stubDispatch 模拟；feignDispatch（服务发现）；httpDispatch（RestClient 直连 `{baseUrl}/pipeline/api/v1/pipelines/{pipelineId}/runs/parameters`）。

## 8. 可观测性

- Prometheus：actuator 暴露 health,info,prometheus；micrometer-registry-prometheus。
- 日志：logback-spring.xml，MDC 含 Skywalking-TraceID（ARMS 探针）与 requestId；test/online 滚动文件 `/app/logs/`（10MB×30天，AsyncAppender queue 512）→ 阿里云 Logtail → SLS。
- 全局异常：`J/framework/handler/GlobalExceptionHandler.java`；业务错误一律 HTTP 200 + `CommonResult.error(code,msg)`。
- 自研熔断器 + 查询指标 + 引擎健康指示器（见第 5 节）。