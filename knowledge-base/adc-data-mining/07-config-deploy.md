# 07 — 配置与部署（adc-data-mining）

> 路径约定见 [AGENT.md](AGENT.md)。敏感值一律以占位符表示，不落真实密钥。

## 1. 配置加载链

**无 bootstrap.yml**，采用 Spring Boot 3 `spring.config.import`（`R/application.yml` L22-25）：

```
application.yml
  → optional:classpath:application-${profile}.yaml
  → optional:nacos:adc-data-mining-${profile}.yaml
```

- 默认 profile `local`（L7）；应用名 `adc-data-mining`；端口 8080；graceful shutdown（关闭阶段超时 30s）。
- **数据源连接串、Redis 地址、RocketMQ endpoints 等敏感连接配置均不在仓库内，由 Nacos 下发**（仓库 yaml 无 spring.datasource/spring.selectdb/rocketmq 连接段，grep 验证）。
- RestClient 超时 connect 5s / read 10s（钉钉告警用）；Jackson non_null、日期非时间戳；允许循环依赖与 Bean 覆盖（L31-33）。

### autoconfigure.exclude 六项（L34-51）

AdcSwaggerAutoConfiguration、Knife4jAutoConfiguration（与 springdoc 2.8.17 不兼容）、AdcMybatisAutoConfiguration、AdcDataSourceAutoConfiguration、AdcTranslateAutoConfiguration、MybatisPlusAutoConfiguration（自建双数据源，NPE 根因见 server pom 注释）。

### 框架业务配置

- `adc.web.admin-api.prefix: /admin-api/mining`（L69-70）
- `adc.tenant.enable: true`，ignore-urls：`/rpc-api/mining/**`、`/rpc-api/data/**`、captcha（L71-89）
- `adc.security.permit-all-urls`（L90-96）；access-log 关闭；springdoc + knife4j（L100-113）
- actuator 暴露 health,info,prometheus（L53-60）

## 2. 多环境 profile（4 份）

| 文件 | Nacos 地址 | namespace | 要点 |
|---|---|---|---|
| application-local.yaml | 127.0.0.1:8848 | 427 | **discovery/config 均 enabled:false**，本地不接 Nacos；业务包 DEBUG |
| application-dev.yaml | 阿里云 MSE（mse-21ecb6b0-nacos-ans.mse.aliyuncs.com:8848） | cd8d3aee-… | AK/SK 走 `${NACOS_ACCESS_KEY:<占位>}`/`${NACOS_SECRET_KEY:<占位>}`；Druid 日志 OFF |
| application-ali-adc-test.yaml | 同上 MSE | 96487482-… | INFO；同样 AK/SK 环境变量形式 |
| application-ali-adc-online.yaml | 同上 MSE | 4d36d83d-… | INFO；Spring Boot Admin Client 以 IP 注册 |

> ⚠️ **安全隐患**：dev/test/online 三份 yaml 中 NACOS_ACCESS_KEY/NACOS_SECRET_KEY 的**环境变量缺省值里硬编码了真实 AK/SK**（dev L16-17、test L21-22、online L28-29）。建议改为无缺省值的纯环境变量注入，并对历史提交做密钥轮换。本知识库不记录真实值。

## 3. 自定义业务配置 `dataclip.*`（L115-274，均支持 Nacos 动态刷新）

### query（查询引擎）

| 配置 | 默认值 | 说明 |
|---|---|---|
| query.engine.max-concurrent-queries | 50 | 查询线程池 core=max |
| query.engine.slow-query-threshold | 3000ms | 慢查询埋点 |
| query.engine.sql-trace | false | SQL 追踪开关 |
| query.sources | metadata/tagging 双源开关 | tagging.table-mode=COMBINE（v_tag_result_retrieval；FRAME 模式=v_tag_result_frame） |
| query.circuit-breaker | timeout 9000ms/失败阈值 5/冷却 30s | per-source 覆盖：metadata/tagging/dist-tag/dist-time/dist-quality/clip-tag-summary |
| query.clip-no-list.max-size | 10000 | 编号全量上限，达上限即停不报错 |
| query.distribution | batch-size 5000 / max-clip-ids 50000 | 分布统计分批 |
| query.tag-scope | 范围缓存 TTL 30000s；target-id 谓词裁剪开关；cross-domain-or-enabled=false；identity-tag-codes（5 个 tag_participant_type_*） | 标签范围/身份锚 |
| query.tag-stat | 排除目录 cate_clip_metric；质量标签目录；子树缓存 TTL 600s | 统计口径 |

### mining-task（挖掘任务）

| 配置 | 默认值 |
|---|---|
| page-size | 1000 |
| max-retry | 3 |
| stale-timeout | 600000ms（轮次心跳看护） |
| scheduler.fixed-delay / batch-size / max-dispatch-fail | 10000 / 5 / 3 |
| scheduler.lock-key | lock:scheduled:mining-task-dispatch |
| scheduler.daily-rerun-cron | 0 0 2 * * ?（每日 02:00，limit 1000） |
| mq.topic / tag / group / 消费线程 | adc-data-mining-task-test / task-execute / mining-task-executor-group-test / 4 |
| dingtalk.* | 凭据全部走环境变量 `${MINING_DINGTALK_WEBHOOK:}` 等 |

### tagger-management（自动打标）

| 配置 | 默认值 |
|---|---|
| 攒批 N / 窗口 T / 派发超时 | 5 / 1500s / 600s |
| accumulation-scheduler / patrol-scheduler | enabled=true（patrol fixed-delay 6000） |
| dispatch-recovery / pending-event / backfill / retry / error-notice | enabled=false（默认关） |
| error-notice 阈值 | 窗口失败≥10、连续 5 轮；fixed-delay 600000 |
| mq.clip-created | topic adc_dm_data_lake_event_test / tag clip-standardize-callback / 开关 false |
| mq.callback | topic adc_pipeline_test / tag clip-tagger-callback / 开关 false |
| platform.base-url | https://adc-gw-test.deepway-inc.com |
| platform.known-pipelines | 流水线元信息字典 |
| gap-import.parallelism | 缺口导入线程数 |

## 4. 日志

`R/logback-spring.xml`：
- 控制台 pattern 含 MDC `Skywalking-TraceID`（ARMS 探针写入）与 `requestId`。
- 仅 `ali-adc-test | ali-adc-online` profile 启用滚动文件 `/app/logs/${APP_NAME}.log`（10MB/份、保留 30 天、AsyncAppender queue 512），由阿里云 Logtail 采集入 SLS。
- 本地仅控制台。

## 5. 部署形态

**仓库内无 Dockerfile、nginx、deploy 脚本、CI 配置**（全仓 find 验证），部署由外部平台承接。可推断证据：

- 可执行 jar：finalName `adc-data-mining-server` + boot repackage（server pom L228-242）。
- 容器内日志路径 `/app/logs/` → Logtail → SLS。
- 线上注册 Spring Boot Admin（online yaml L8-13）；actuator prometheus 供监控抓取。
- ARMS/SkyWalking 探针注入 traceId。
- graceful shutdown 支持滚动发布。

## 6. 排障速查

| 症状 | 第一排查点 |
|---|---|
| 启动 NPE（keyGenerator） | 是否误恢复了 dynamic-datasource/框架自动装配（server pom L96-122、yml L34-51） |
| SelectDB 查询报表不存在 | 库名占位符装载期替换（SelectDBConfiguration L60-86）；spring.selectdb.schemas 配置；生产分库 vs 测试单库 |
| 标签查询超时/慢 | 是否带 create_time 窗口（分区裁剪）；时间窗解析 v_dwd_clip_tag_date 是否就绪；熔断器状态（actuator health） |
| 查询返回空集 | 严格一致性：任一源失败→空集；查 QueryMetricsRecorder/熔断配置 |
| 挖掘任务卡 RUNNING | 轮次心跳 stale-timeout 看护；dispatchFailCount；MQ 消费开关 |
| tagger 回调不入账 | run_ref 是否登记（乱序→pending_event 隔离）；callback_record 全量留证对照 history |
| 定时任务不执行 | yaml 开关（多数 tagger scheduler 默认 false）；Redisson 锁被其他节点持有 |
| 20007 错误 | 跨行域 OR 灰度开关 cross-domain-or-enabled=false |
| 10007 错误 | 缺 collectTime/dt（数仓分区未就绪，1==1 占位） |