# AGENT.md — adc-data-collection 知识库入口

> **项目一句话**：数据闭环的「数据采集」服务——车端触发规则/配置发布 + 事件上报与上传决策（BOS STS 直传）+ 数据入湖通知（→adc-data-management），以及外网打标台 + CLIP 匹配引擎（→adc-data-mining 标签结果，来源 DC_MANUAL/DC_HISTORY_MANUAL）。
> 本知识库基于源码深度勘探撰写（2026-12-29），所有结论挂真实文件路径；行号为快照，定位以类名/方法名为准。

## 路径缩写约定（全部文档通用）

| 缩写 | 展开 |
|---|---|
| 项目根 | `/Users/deepway/self-test/data-loop/adc-data-collection` |
| `J/` | `adc-data-collection-server/src/main/java/com/deepway/adc/data/collection/` |
| `R/` | `adc-data-collection-server/src/main/resources/` |
| `A/` | `adc-data-collection-api/src/main/java/com/deepway/adc/data/collection/` |
| `KB/` | `/Users/deepway/self-test/data-loop/knowledge-base/`（本知识库根；兄弟项目 KB/adc-data-mining/ 等） |

示例：`J/service/trigger/TriggerUploadService.java` = 项目根下 server 模块的上传服务（2178 行，trigger 域最大类）。

## 模块地图

```
adc-data-collection（Java 17 / Spring Boot 3.5.9 / revision 2026.10-SNAPSHOT）
├── adc-data-collection-api      对外契约：TagStationApi(11 RPC 端点)+15 DTO+ApiConstants
└── adc-data-collection-server   服务本体（317 主源码 Java + 7 测试）
    ├── controller/admin         管理端 10 Controller / 70 端点（框架自动加 /admin-api 前缀）
    │   ├── trigger/             TriggerController(40)+UploadRuleEngineController(6)
    │   └── tagging/             计划/访问码/CLIP/面板/记录/作业/车辆 7 Controller(23)
    ├── api/tagging              TagStationApiImpl（/rpc-api/collection/tagging-station，经 adc-open 网关暴露外网）
    ├── service/trigger          20 文件：事件/上传/发布/配置/规则引擎/心跳/语音/告警/SLS/PingCode
    ├── service/tagging          8 服务 + support 6 组件（ClipMatchEngine/ClipNoParser/TagResultRpcManager/
    │                            TagTreeRpcManager/TagClipBatchTaskManager/TagClipMatchLockManager）
    ├── dal                      24 DO（trigger16+tagging7+system1）；两套 Mapper 包（postgresql/trigger + mapper/tagging）；
    │                            4 Redis DAO；repository/tagging 7 仓储
    ├── framework                bos/kafka/datalake/pingcode/driveraudio/dingtalk/mybatis/trigger-config/security/async
    ├── job                      8 Job 类 / 18 个 @Scheduled + ScheduledTaskLockAspect（集群锁 wait0/lease55s）
    ├── mq                       RocketMQ：DataLakeEventProducer(入湖) + ClipStandardizeCallbackConsumer(回调)；
    │                            Kafka：TriggerKafkaUpstreamConsumer(车端上行 4 topic)
    └── resources                application.yaml+4 profile / logback / 4 mapper XML / trigger-def.schema.json / dc_tag_schema.sql
```

## 关键架构事实（改代码前必读）

1. **两大业务域**：trigger（车端触发采集，PG 15 张 trigger_* 表）与 tagging（打标台+CLIP 匹配，7 张 dc_tag_* 表）。单 PG 数据源；**共享表只读**：dm_trigger_data（adc-data-management 维护，合并判定）、system_users（portal 用户，操作人解析）。
2. **车端直传 BOS**：本服务只签发前缀限定 STS（7200s，secret 不落库）；上传状态 Kafka 回执；**消费者吞异常不重投**，可靠性靠 messageId 去重锁 + 7 个上传补偿 Job（BOS 反查/状态修复/入湖重发/合并轮询/过期/配额对账）。
3. **入湖契约**：RocketMQ topic `adc_dm_data_lake_event_{env}`（默认 test），tag `trigger-upload-completed`，消息含 ossPath=bos://bucket/key；**task 级原子**（任一文件缺 oss_key 整体暂缓），发送成功才标记 dataLakeSent，失败 60s 补偿重发（至少一次，下游按 taskId 幂等）。
4. **CLIP 回调契约**：同 topic tag `clip-standardize-callback`（可配），clip_standardize 流水线 pipeline_item_finished；**item_key 权威+三处交叉校验**；锁类错误（31180/81/82）无条件重投，其余≤16 次。
5. **mining 写入责任边界**：Feign TagResultApi，**只删/写 source=DC_MANUAL/DC_HISTORY_MANUAL**（OWNED_SOURCES），entityType=CLIP、entityId=clip 全名、taggerKey=source 编码占位、tagTreeVersion=计划快照；**先删后写+clip 级 Redisson 锁**保证幂等；详情查询只查最近匹配季度分区。契约 jar `adc-data-mining-api:1.0-SNAPSHOT` 显式钉版。
6. **配置下发串行单车**：同批次同阶段同一时刻一辆车 in-flight，ACK 驱动推进；离线/版本不匹配跳过（TIMEOUT+固定文案，**文案被必达清理逻辑依赖不可改**）；必达 Job 每分钟兜底每车最新 TIMEOUT 记录；回滚按每车发布时快照、一次性不重试。
7. **策略快照随事件**：上传规则引擎三段漏斗（triggerId 引用→车型 JSONB 包含→周期+版本范围）在事件上报时匹配一次，快照落 trigger_event.upload_rule_policy；建任务/补偿/重传读快照不重新匹配；未命中→默认策略（vehicle_body+front_camera）。
8. **状态机防翻转**：失败优先（任一文件 FAILED→任务 FAILED）；MERGED 事件级终态；REJECTED_UPLOAD 只允许被 COMPLETED/MERGED/FAILED 覆盖；EXPIRED 恢复仅两入口（auth ack/重签 STS）；repair 乐观 eq(旧状态) 只往终态修正。
9. **打标台无平台登录态**：访问码（8 位）+stationToken（Redis 8h 滑动）双层；防爆破 5 次锁 15min；打点是易失 Redis 态（HSETNX）；记录服务端盖章≤24h；**只有已筛选（status=2）记录参与匹配**；匹配四步：粗筛（毫秒正重叠）→交集→分组合并覆盖段（空档拆行不外扩）→每段一行（主贡献=重叠最长，并列取 id 最小）。
10. **DO 风格分裂**：tagging 继承 BaseDO+@KeySequence；trigger 纯 POJO+DataCollectionDBFieldHandler（**updateFill 强制刷新 updateTime**）；JSONB 靠 @TableField 显式 typeHandler（base-package 配置遗留指向 data.management 错误包，未致故障）。
11. **定时任务治理**：ScheduledTaskLockAspect 拦截全部 @Scheduled，Redisson wait0（抢不到跳过）/lease55s，执行前设默认租户 1；@RunOnEveryNode 豁免注解存在但未使用。
12. **已知遗留/风险**：ali profile Nacos AK/SK 内嵌真实默认值（需轮换）；xxl.job/protobuf 插件/StarRocks ignore-tables/ws-auth-tokens 均为无代码遗留；TriggerService/Impl 两个空文件；BosEventVO/ContentVO 未使用；README 健康检查路径缺 /admin-api 前缀。详见 07 §8。

## 文档导航

| 文档 | 内容 | 何时读 |
|---|---|---|
| [01-overview.md](01-overview.md) | 定位/技术栈版本/模块包结构/启动方式 | 初识项目 |
| [02-architecture.md](02-architecture.md) | 分层架构 mermaid/锁矩阵/可靠性设计/事务原则/基础设施/相邻系统 | 改架构/加组件 |
| [03-data-model.md](03-data-model.md) | 24 DO/表/字段语义/枚举状态机/ER/自定义 SQL | 改表/写查询 |
| [04-api.md](04-api.md) | 70 管理端点+11 RPC+出站 Feign 契约/鉴权租户 | 加接口/对接 |
| [05-business-flows.md](05-business-flows.md) | **6 条核心流**：事件上报→STS 授权 / 回执→入湖→合并→责任人 / 配置发布→ACK→必达 / 打标台全链路 / CLIP 回调→匹配→写 mining / 手动与批量重匹配；方法级调用链+时序图+事务边界+数据去向 | 改业务逻辑前必读 |
| [06-data-flows.md](06-data-flows.md) | MQ/Kafka 协议与 topic/18 定时任务清单/BOS/SLS/数据源分工/Redis 键全清单/**跨项目契约汇总 12 条** | 排查数据流向/加消息 |
| [07-config-deploy.md](07-config-deploy.md) | 配置加载链/4 profile/配置项默认值/日志/构建启动/排障表/遗留风险 | 部署/排障/改配置 |
| [08-glossary.md](08-glossary.md) | 术语表（trigger/tagging/通用，每条带代码锚点） | 名词不懂时查 |

## 跨项目契约速查（全局图谱用，详见 06 §9）

- **→ adc-data-management/数仓**：RocketMQ `adc_dm_data_lake_event_*:trigger-upload-completed`（TriggerUploadCompletedMessage，ossPath=bos://…）；共享表 dm_trigger_data 只读。
- **← adc-data-management/pipeline**：同 topic `:clip-standardize-callback`（ClipStandardizeCallbackMessage，item_key 权威）。
- **→ adc-data-mining**：Feign `/rpc-api/mining/tag-result/{create,delete-by-entity,list-by-entity}`（source=DC_MANUAL/DC_HISTORY_MANUAL）+ `/rpc-api/mining/tag-tree/list-descendant-tag-codes`；Maven adc-data-mining-api:1.0-SNAPSHOT。
- **↔ 车端**：Kafka 上行 4 topic（serviceId 54/55/56/57）/下行 3 topic（4/5/6）；BOS STS 直传。
- **→ 外部**：PingCode（建单/责任人）、驾驶员语音平台、钉钉 webhook、阿里云 SLS；adc-open 网关转发外网打标台 RPC。

## 使用约定

- 只读知识库，不改项目源码；敏感值（AK/SK/token/密码）在文档中一律 `<PLACEHOLDER>`。
- 引用格式：`J/...`/`R/...`/`A/...` 缩写 + 类名.方法名(行号快照)。
- 项目内 docs/ 为空，README.md 仅模块/编译/健康检查三段；本知识库为首份系统文档。
- 兄弟项目知识库：`KB/adc-data-mining/`（标签结果/标签树/挖掘）、`KB/adc-data-management/`（入湖/合并/数仓，如存在）。
