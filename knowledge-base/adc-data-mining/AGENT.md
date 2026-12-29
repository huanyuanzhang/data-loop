# AGENT.md — adc-data-mining 知识库入口（AI Agent 必读）

> 本文件是其他 AI Agent 理解本项目的**唯一入口**。先读本文件，再按需跳转专题文档。
> 所有结论均基于真实代码勘探，引用路径可跳转验证。

## 1. 项目一句话定位

**adc-data-mining 是自动驾驶数据闭环中的「数据挖掘与标签中枢」微服务**：管理标签树（版本化发布）、存储/查询海量标签结果（PG 两亿+行分区表）、提供 clip 多源条件检索引擎、执行挖掘任务（MQ 链式分页）、管理 tagger 自动打标器全生命周期（缺口账本→攒批派发→流水线平台→回调结算→对账重试）。

- 服务名（Nacos）：`adc-data-mining`
- 包根：`com.deepway.adc.datamini`
- 技术栈：Java 17 / Spring Boot 3.5.x / Spring Cloud Alibaba（Nacos）/ MyBatis-Plus（PG）+ 纯 MyBatis（SelectDB）/ RocketMQ v5 / Redisson / OpenFeign
- HTTP 前缀：管理端 `/admin-api/mining`，RPC `/rpc-api/mining`（内网免鉴权）

## 2. 路径约定（全知识库通用）

项目根：`/Users/deepway/self-test/data-loop/adc-data-mining`

| 缩写 | 展开 |
|---|---|
| `J` | `adc-data-mining-server/src/main/java/com/deepway/adc/datamini` |
| `R` | `adc-data-mining-server/src/main/resources` |
| `A` | `adc-data-mining-api/src/main/java/com/deepway/adc/datamini` |

例：`J/service/impl/ClipTagSummaryServiceImpl.java` = 完整绝对路径拼接。行号以勘探时快照为准，可能随代码演进漂移，定位以类名/方法名为准。

## 3. 文档导航（按需读取）

| 文档 | 内容 | 什么时候读 |
|---|---|---|
| [01-overview.md](01-overview.md) | 定位、模块/包结构、技术栈版本、启动方式 | 初次接触项目 |
| [02-architecture.md](02-architecture.md) | 分层架构、双数据源决策、并发防护三件套、线程池、熔断 | 改代码前理解架构约束 |
| [03-data-model.md](03-data-model.md) | 35 个 DO/表、Mapper 核心 SQL、枚举状态机、ER 关系 | 涉及 DB/实体/状态字段 |
| [04-api.md](04-api.md) | 24 Controller / 92 管理端点 + 5 RPC 端点全清单、VO 结构、权限 | 对接接口/改 Controller |
| [05-business-flows.md](05-business-flows.md) | 6 大核心业务流逐步调用链 + 时序图 + 事务边界 | 理解/修改业务逻辑 |
| [06-data-flows.md](06-data-flows.md) | MQ topic、9 定时任务、Feign 出入站、PG/SelectDB 读写分工 | 排查异步链路/数据去向 |
| [07-config-deploy.md](07-config-deploy.md) | 配置加载链、4 环境 profile、dataclip.* 全配置项、日志部署 | 改配置/排障/部署 |
| [08-glossary.md](08-glossary.md) | 领域术语表（clip/tagger/gap/攒批/身份锚/行域…） | 遇到不懂的黑话 |

## 4. 模块地图（速查）

```
adc-data-mining/
├── adc-data-mining-api/      # 对外 Feign 契约 jar（发布到公司 Nexus）
│   └── A/api/tag/            # TagResultApi、TagTreeApi + DTO + TagResultSourceEnum
├── adc-data-mining-server/   # 业务主体（523 Java 文件）
│   └── J/
│       ├── DataMiningApplication.java   # 启动类
│       ├── controller/admin/  # 18+6 个 Controller；controller/vo/ 125 个 VO
│       ├── service/impl/      # 16 个核心 Service 实现
│       ├── service/support/   # 查询引擎 QueryEngine/Executor/Merger、MiningTaskExecutor、窗口锁
│       ├── service/adapter/   # metadata/tagging 查询构建器、TagFormRouter、TagScopeRegistry
│       ├── service/tagger/    # 22 个打标管理域服务 + platform/HttpPipelinePlatformClient
│       ├── repository/        # 34 个仓储（Service 不直接触 Mapper）
│       ├── dal/mapper/        # PG 25+7 接口；dal/mapper/selectdb/ 6 接口
│       ├── dal/dataobject/    # 35 DO（tag/ 6 个 MP 注解式，其余纯 POJO+XML）
│       ├── enums/             # 50 枚举（ErrorCodeConstants 30xxx、TaggerErrorCodes 31xxx）
│       ├── config/            # 双数据源、6 线程池、Security、钉钉 Feign 注册
│       ├── framework/         # 全局异常、自研熔断器、@Scheduled 锁切面、SqlRenderer
│       ├── job/               # 9 个 @Scheduled 定时任务（无 XXL-Job）
│       ├── mq/                # 1 生产者 + 3 消费者（RocketMQ v5）
│       ├── manager/dingtalk/  # 钉钉通知（token 缓存 + 工作通知 + 群机器人）
│       └── api/tag/           # RPC 实现 TagResultApiImpl、TagTreeApiImpl
├── doc/                       # 8 篇设计文档（与代码高度一致，见 05 文档附录）
└── pom.xml                    # 聚合 POM，版本由公司 BOM adc-dependencies 决定
```

## 5. 十条关键架构事实（改代码前必知）

1. **双数据源自建**：PG（Hikari+MyBatis-Plus，事务业务）+ SelectDB（Druid+纯 MyBatis，MySQL 协议，只读数仓）。框架自动装配被显式排除（`R/application.yml` L34-51、server pom L96-122），勿恢复。
2. **SelectDB 库名占位符在 XML 装载期替换**（`J/config/SelectDBConfiguration.java` L60-86），`${dbs.dws/ads/dwd}` 不是运行期变量。
3. **infra_tag_result 按 create_time 分区、两亿+行**：一切查询必须带 create_time 有限窗口触发分区裁剪；时间窗由数仓 `v_dwd_clip_tag_date` 日期串在 Java 侧收敛（`J/service/support/TagCreateTimeWindowResolver.java`），SQL 内绝不做日期运算。
4. **并发防护三件套**：PG advisory lock（`TagModifyRecordMapper.lockTargetKey`）+ 行锁 FOR UPDATE + 状态 CAS；跨节点用 Redisson。锁顺序恒为「咨询锁 → 行锁」防死锁。
5. **独立事务 Bean 模式**：`TaggerTaskStateTxService`、`TaggerJobLifecycleService`、`MiningTaskExecutionTxServiceImpl` 等用 REQUIRES_NEW 独立 Bean 规避同类自调用 AOP 失效；`confirmBatch` 用 TransactionTemplate 逐条独立事务（部分成功语义）。
6. **挖掘任务链式驱动**：@Scheduled 派发首条 MQ 消息 → 消费者执行一页 → 发续页消息自驱动；幂等靠「结果表唯一索引 + 状态/轮次校验 + 收尾 CAS」三重保障，不寄托于分布式锁。
7. **tagger 缺口账本（gap）是派生索引可重建**；history 是 append-only 真相源；status 行内双维度（达成态 achieved 单调不减 / 尝试态 attempt 事件驱动不可重建）。
8. **查询引擎严格一致性**：任一数据源超时/失败 → 整体报错或空集，不做查库降级；源级自研熔断器（`J/framework/observability/`）。
9. **定时任务锁仅降噪**：`ScheduledTaskLockAspect` 给所有 @Scheduled 加 Redisson tryLock(0s,55s)，正确性另靠 DB CAS。
10. **敏感连接配置全部由 Nacos 下发**，仓库 yaml 无 JDBC/Redis/MQ 连接串；dev/test/online profile 中 NACOS AK/SK 环境变量缺省值含硬编码真实密钥（安全隐患，见 07 文档）。

## 6. 核心领域概念速览（详见 08-glossary.md）

- **clip**：一段自动驾驶采集数据片段，业务键 `clip_no`（PG `dm_clip` 与数仓 clip_id 同值）。
- **标签树版本**：草稿=基线快照+净变更（JSONB），发布后不可变；全局至多一个 `is_active=1`。
- **标签结果**：(entity, tagCode, tagValue, targetId, 时间区间, source) 多维行；taggerKey 必填。
- **tagger**：自动打标器（如 weather），绑定 pipeline-platform 流水线；版本 ACTIVE 唯一。
- **gap（缺口）**：clip 应打未打/版本落后/失败的待办索引，UK(clip_no, tagger_id)，闭环即删行。
- **攒批窗口**：实时缺口攒够 N=5 或超时 T=1500s 触发派发，Redisson 窗口锁互斥。
- **run_ref / settle**：一次派发批次对应 1:N 流水线 run；回调收齐 clipCount 才结算。

## 7. 与其他项目的关系（详见 ../CROSS-PROJECT-MAP.md）

- **上游**：adc-data-management/采集链路产生 clip 与标准化事件（MQ `adc_dm_data_lake_event_*`）；数仓（SelectDB）由外部 ETL 产出视图。
- **下游/旁路**：pipeline-platform（Feign/HTTP 发起打标 run，MQ `adc_pipeline_*` 回调）；adc-portal（OAuth2 token 校验、权限/租户/字典 CommonApi）；其他服务经 `adc-data-mining-api` jar 写标签结果/拉标签树。
- **前端**：adc-portal-admin / adc-open-frontend 消费 `/admin-api/mining/**`。