# 01 — 项目总览（adc-data-mining）

> 路径约定见 [AGENT.md](AGENT.md)：`J`=server Java 根包，`R`=server resources，`A`=api Java 根包。

## 1. 业务定位

adc-data-mining（数据挖掘服务）是自动驾驶数据闭环的**标签与检索中枢**，承担五大职责：

| 职责域 | 说明 | 核心入口 |
|---|---|---|
| 标签树管理 | 目录/标签定义的版本化编辑→提交审核→发布→回滚，全局唯一上线版本 | `J/controller/admin/tag/TagVersionController.java` |
| 标签结果存储与查询 | 两亿+行分区表的写入、游标翻页、按实体删查；人工修改两段式确认 | `J/controller/admin/tag/TagResultController.java`、`TagModifyRecordController.java` |
| Clip 条件检索 | metadata+tagging 双源并行查询引擎、分布统计、标签汇总/帧明细/目标物 | `J/controller/admin/ClipQueryController.java`、`ClipDetailController.java` |
| 挖掘任务 | 条件快照固化为任务，MQ 链式分页执行，跨轮去重，相对时间任务每日续跑 | `J/controller/admin/MiningTaskController.java` |
| Tagger 自动打标 | 打标器建档/版本/范围管理，实时缺口账本→攒批派发流水线→回调结算→对账/重试/告警 | `J/controller/admin/Tagger*Controller.java`（12 个） |

## 2. 技术栈与版本

| 组件 | 版本 | 备注 |
|---|---|---|
| Java | 17 | 根 pom L23 |
| Spring Boot | 3.5.x（BOM 口径 3.5.14） | 根 pom 属性 3.5.9 仅用于编译/打包插件 |
| Spring Cloud / Alibaba | 2025.0.1 / 2025.0.0.0 | 由公司 BOM `adc-dependencies:2026.06-SNAPSHOT` 管理 |
| MyBatis / MyBatis-Plus | 3.5.19 / 3.5.16 | PG 用 MP，SelectDB 用纯 MyBatis |
| PostgreSQL 驱动 | compile  scope | `PostgreSqlJsonbTypeHandler` 编译期用 PGobject |
| MySQL 驱动 + Druid | runtime / 1.2.28 | SelectDB 走 MySQL 协议 |
| Redisson | 4.4.0 | 分布式锁 |
| RocketMQ | v5 client starter 2.3.6 | 显式版本（BOM 管理的是 v4） |
| OpenFeign + feign-okhttp | Spring Cloud 口径 | 出站调用 |
| pipeline-platform-client | 0.0.2-SNAPSHOT | 流水线平台 Feign 契约 jar |
| springdoc / knife4j | 2.8.17 / 4.5.0 | knife4j 自动装配被排除（不兼容） |
| 可观测 | micrometer-prometheus + logstash-logback 8.0 | ARMS/SkyWalking traceId 注入 MDC |

**版本治理**：根 pom 导入公司 BOM `com.deepway.adc:adc-dependencies`，几乎所有第三方版本由 BOM 决定；flatten-maven-plugin 统一 `${revision}=1.0-SNAPSHOT`。

## 3. Maven 模块结构

```
adc-data-mining (pom, 聚合)
├── adc-data-mining-api (jar)     # 对外 RPC 契约：Feign 接口 + DTO + 共享枚举
│   依赖: adc-framework-common, openfeign(optional), validation(optional)
│   发布: 公司 Nexus (nexus.deepway-inc.com)，其他服务引 jar 获得 Feign 客户端
└── adc-data-mining-server (jar)  # 业务主体，spring-boot repackage
    依赖: api, adc-framework-common,
          公司 starter: security / biz-tenant / rpc / mybatis(5项排除),
          nacos-discovery + nacos-config, postgresql, mysql-connector-j,
          druid, redisson, rocketmq-v5, pipeline-platform-client, feign-okhttp
```

关键排除（server pom L96-122，注释详述动机）：mybatis starter 中排除 dynamic-datasource（自建双数据源，框架 keyGenerator 依赖 `spring.datasource.dynamic.primary` 会 NPE）、mybatis-plus-join、mysql-connector-j（自行声明）、easy-trans starter（保留 anno，BaseDO 实现 TransPojo）。

## 4. 包结构与职责（server 共 523 Java 文件）

| 包（`J/` 下） | 文件数 | 职责 |
|---|---|---|
| `controller` | 149 | `admin/` 18 Controller + `admin/tag/` 6；`vo/` 125 个 VO（clip/distribution/mining/quickcondition/share/tag/tagger 子包） |
| `service` | 127 | `impl/` 16 实现；`support/` 30（查询引擎、MiningTaskExecutor、快照缓存、窗口锁）；`adapter/` 17（查询构建器、TagFormRouter、TagScopeRegistry）；`tagger/` 22（打标域服务+平台客户端）；`engine/QueryTimeEstimator` |
| `repository` | 43 | Mapper 薄封装（Service 不直接触 Mapper）；`tag/` 8、`selectdb/` 5、`query/tag/` 7 查询对象 |
| `dal` | 87 | `mapper/`(PG 25) + `mapper/tag/`(7) + `mapper/selectdb/`(6)；`dataobject/` 35 DO；`redis/` 2；`typehandler/` 1 |
| `enums` | 50 | 错误码、状态机、条件操作符等 |
| `config` | 18 | 双数据源、MP 装配、Security、钉钉、6 线程池中的 4 个 |
| `framework` | 17 | 异常 3、全局异常处理、可观测 4（自研熔断）、调度 3（锁切面）、util 4、validation 2 |
| `job` | 9 | 全部 @Scheduled 定时任务 |
| `mq` | 7 | consumer 3 / message 3 / producer 1 |
| `manager` | 8 | 钉钉通知 4 + dto |
| `convert` | 4 | 标签树装配/转换/diff 计算 |
| `api` | 3 | RPC 实现（TagResultApiImpl、TagTreeApiImpl） |

## 5. 启动类

`J/DataMiningApplication.java`（L9-19）：
- `@SpringBootApplication` + `@EnableScheduling` + `@EnablePipelinePlatformClients`（来自 pipeline-platform-client jar，内部注册 `PipelineRunRemoteClient` Feign）。
- **未开全局 `@EnableFeignClients`**（被注释）；钉钉两个直连 URL 客户端由 `J/config/DingTalkConfiguration.java` L14-16 显式注册；框架 CommonApi 客户端由 rpc starter 自动注册。

## 6. 本地启动方式

1. JDK 17 + Maven；依赖公司 Nexus（adc-framework-common、公司 starter、pipeline-platform-client、BOM）。
2. 默认 profile `local`（`R/application.yml` L7）：`application-local.yaml` 中 Nacos discovery/config 均 `enabled:false`，本地不接 Nacos。
3. 本地需自备：PG（业务库+序列）、SelectDB（或兼容 MySQL 协议的数仓）、Redis；连接串在 local yaml/Nacos 下发。
4. MQ 消费开关本地默认 false（`clip-created-enabled`、`callback-enabled`），无 MQ 也可启动；挖掘任务 MQ topic 为 test 后缀。
5. 打包：`mvn package` → `adc-data-mining-server.jar`（finalName 固定，boot repackage）。
6. 端口 8080，graceful shutdown（关闭阶段超时 30s）。

## 7. 已有文档资产

- `doc/` 8 篇设计文档（clip-query-module-design、clip-tag-summary-design、clip-target-list-design、dist-tag-warehouse-plan、tag-cross-row-and-semantics、tag-filter-or-combine-design、tagger-error-notice-design、tagger-manual-callback-settle-design）——与代码高度一致，逐篇要点与代码对应见 [05-business-flows.md](05-business-flows.md) 附录。
- `adc-data-mining-deep-dive/`：交互式 HTML 深度讲解（学习用）。
- `R/sql/`：10 个建表/迁移 SQL 存档（tagger-p0/p1p2、tag-management、mining-quick-condition 等）。
- README.md 仅 7 行模块说明。