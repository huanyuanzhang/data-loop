# Tagger 回调到达记录与失败监控告警设计

## 背景与目标

平台回调 `PipelineCallbackConsumer.consume()` 路由现状：

- **正常链路**（run_ref 已登记）：`handleCallback` 入账 history/status/gap，实时。
- **未登记 run_ref**（乱序或手动发起）：消息存 `tagger_pending_event` 隔离，
  重放路由判定——未超等待窗口（默认 24h）反复 release 重试，超窗才走
  `settleManualResult` 手动入账。

两个观测盲区：

1. **手动打标结果无法统计且实时性差**：手动 run 的成功结果最长延迟 24h
   （等待窗口）才入 history；失败结果 `settleManualResult` 明确**不入账**
   （不写 history、不更新 status），账本上彻底不可见。
2. **失败监控缺失**：history 只有正常链路的失败；手动失败、隔离中的失败
   都查不到，运维只能靠日志里不外发的 "P1 告警" 字样。

目标：**新增回调到达记录表，在 PipelineCallback 到达时（消费者入口）即记全量事实**，
解决统计与实时性；失败监控告警改为扫这张表。本阶段只做"记录 + 监控告警"，
**不涉及 failed 记录的处理**（重跑建议、存量池规模等留后续阶段）。

## 方案总览

```
PipelineCallbackConsumer.consume()
  ├─ 反序列化 + 必要字段校验（现状不变）
  ├─ 【新增】TaggerCallbackRecordService.record(msg)      ← 到达即记，独立事务
  │     逐 results[] 展开 / item 失败走 buildItemFailedResults 兜底
  │     归一 exec_status、error_code；批量 INSERT ON CONFLICT DO NOTHING
  └─ handleCallback / pendingEventService.saveCallback      ← 现有路由完全不变
```

- **记录挂载点在消费者入口**（`handleCallback` 之前）：无论后续走正常入账、
  pending_event 隔离还是 MQ 重试，到达事实都已落库；乱序/失败场景的证据不丢失。
- **独立事务**（record 在独立 Service Bean 上 `@Transactional`，与 handleCallback
  事务解耦）：记录成功后即使入账失败回滚，记录仍在；MQ 重投时靠唯一键去重。
  记录失败不阻断消费主链路（catch 记 ERROR 日志后继续）。
- **append-only，无状态机**：与 history（入账账本，有业务过滤）不同，本表是
  **到达事实全量真相源**（不做任何过滤：失败、未登记 tagger、手动 run 一律记录），
  不 UPDATE 不 DELETE（除保留期清理）。

## 新表：tagger_callback_record

一行 = 一次回调到达的一个 (run, clip, tagger) 结果。

```sql
CREATE TABLE tagger_callback_record (
    id              BIGSERIAL     PRIMARY KEY,
    pipeline_id     VARCHAR(64)   NOT NULL,
    pipeline_run_id VARCHAR(128)  NOT NULL,
    clip_no         VARCHAR(64)   NOT NULL,
    tagger_code     VARCHAR(128)  NOT NULL DEFAULT '',   -- results[].tagger 原样；无 results 无 inputs 兜底为 ''
    tagger_id       BIGINT,                             -- selectByCode 已定位的 ID；未登记为 NULL
    result_status   VARCHAR(32),                        -- 平台原始 status 原样留证
    exec_status     VARCHAR(16)   NOT NULL,             -- 归一：SUCCESS / FAILED（isPlatformSuccess）
    error_code      VARCHAR(64),                        -- resolveErrorCode 归一分类；成功为 NULL
    error_message   VARCHAR(1024),                      -- 原文截断留证
    actual_version  VARCHAR(32),                         -- results[].tagger_version 原样
    created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    CONSTRAINT uk_callback_record UNIQUE (pipeline_run_id, clip_no, tagger_code)
);

-- 窗口失败扫描（监控告警唯一入口查询）
CREATE INDEX idx_callback_record_failed_created
    ON tagger_callback_record (created_at)
    WHERE exec_status = 'FAILED';
-- 保留期清理
CREATE INDEX idx_callback_record_created ON tagger_callback_record (created_at);
```

- **唯一键去重**：`(pipeline_run_id, clip_no, tagger_code)` 吸收 MQ 短时重投与
  pending_event 重放经消费者的重复到达（重放路径不经消费者，本身不会双记）。
  `tagger_code NOT NULL DEFAULT ''`：无 results 且无 inputs.taggers 的 item 失败
  兜底为一行 `tagger_code=''`（PG 唯一约束对 NULL 不去重，须用哨兵值）。
- **DO 契约**：Lombok `@Data` class（项目实体规范，不用 record），
  字段与上表一一对应。

## 记录归一逻辑（到达时点）

逐 result 归一（纯逻辑便于单测）：

| 字段 | 取值 |
|---|---|
| `exec_status` | `isPlatformSuccess(result.status)` → SUCCESS，否则 FAILED（fail-closed）；**EMPTY_SESSION 视同成功**（对齐消费侧 classify） |
| `error_code` | 失败时 `resolveErrorCode(result.error)`；成功为 NULL（EMPTY_SESSION 视同成功仍留码留证） |
| `error_message` | `result.error` 截断 1024 原样留证 |
| `tagger_id` | `taggerRepository.selectByCode(result.tagger)` 定位；未登记 NULL（不告警不阻断，记录照常——登记态查证交给统计/告警层） |
| `actual_version` | `result.taggerVersion` 原样（无声明版本核对语义：本表只记事实不做 §6 防线②判定，那是账本的事） |

**EMPTY_SESSION 视同成功**：空 Session（未处理任何 Clip / 未输出任何标签结果）不构成
异常报错，消费侧 `classify` 已视同 SUCCESS，本表对齐——`exec_status=SUCCESS` 使其不计入
失败监控，但 `error_code=EMPTY_SESSION` 与 `error_message` 原文仍留证（`result_status`
保留平台原始结论）。**ALREADY_TAGGED 不在此列**，仍记平台原始失败结论（视同覆盖是账本语义）。

`results` 为空时复用 `PipelineCallbackService.buildItemFailedResults(msg)` 兜底构造
（status=failed 的 item 级失败按 inputs.taggers 展开为逐 tagger 失败行）；仍为空则
记一行 `tagger_code=''`、`exec_status='FAILED'`、error 取平台原始 error_message。

实现落点：`TaggerCallbackRecordService`（service/tagger 包，与
PipelineCallbackService 同包）：`isPlatformSuccess` / `resolveErrorCode` /
`buildItemFailedResults` 由 private 提升为包级可见直接复用，不复制逻辑。

## 失败监控告警（TaggerErrorNoticeScheduler）

调度与外发骨架不变（job 包调度器 + `@ConditionalOnProperty` 开关 +
`ScheduledTaskLockAspect` 分布式锁 + 钉钉群自定义机器人 webhook 外发
`TaggerDingTalkNotifier`，安全设置采用加签：URL 追加 timestamp 与
HmacSHA256(timestamp + "\n" + secret) 签名，webhook/secret 未配置或
发送失败降级日志）。数据口径全部换成新表，删除 gap 存量查询与
failed 处理建议部分（现阶段不涉及 failed 记录处理）。

```
TaggerErrorNoticeScheduler（@Scheduled，默认 10 分钟）
  └─ TaggerErrorNoticeService.scanOnce()（纯读 + 组装 + 外发，异常只记日志）
       ├─ 窗口查询：tagger_callback_record 近窗口 FAILED 行聚合
       │     （tagger / error_code × 数量 / 涉及 clip 数）
       ├─ 示例查询：每个 (tagger, error_code) 最近的最多 3 条去重 error_message（供快速确认失败内容）
       ├─ 判定分级（纯静态方法便于单测）：
       │     窗口失败总数 ≥ platform-fail-threshold → LEVEL_PLATFORM（疑似平台级故障）
       │     连续 continuous-rounds 轮窗口均有失败     → LEVEL_PERSISTENT（持续故障）
       │     窗口内有失败（未达上述阈值）             → LEVEL_SUMMARY（常规汇总）
       │     窗口无失败                               → 不发送
       ├─ 组装 markdown → TaggerDingTalkNotifier 发送
       └─ 顺带保留期清理：DELETE created_at < NOW() - retention-days（LIMIT 批量，异常只记日志）
```

窗口查询（唯一入口查询，命中局部索引）：

```sql
SELECT error_code, tagger_id, tagger_code,
       COUNT(*) AS fail_cnt, COUNT(DISTINCT clip_no) AS clip_cnt
FROM tagger_callback_record
WHERE exec_status = 'FAILED'
  AND created_at > NOW() - make_interval(secs => #{windowSec})
GROUP BY error_code, tagger_id, tagger_code;
```

（tagger_code 取记录行原样列，未登记也有值，免 join tagger 表。
另配 `COUNT(DISTINCT clip_no)` 窗口查询给出跨组去重的涉及 clip 总数。）

错误详情示例查询（每个 (tagger, error_code) 取最近的最多 3 条去重 error_message）：

```sql
SELECT tagger_code, error_code, error_message
FROM (
    SELECT tagger_code, error_code, error_message,
           ROW_NUMBER() OVER (PARTITION BY tagger_code, error_code ORDER BY MAX(id) DESC) AS rn
    FROM tagger_callback_record
    WHERE exec_status = 'FAILED'
      AND created_at > NOW() - make_interval(secs => #{windowSec})
      AND error_message IS NOT NULL AND error_message <> ''
    GROUP BY tagger_code, error_code, error_message
) t
WHERE rn <= #{sampleLimit};
```

（先按 `(tagger_code, error_code, error_message)` 去重再按最近出现取前 N，避免示例全是同一条；
`sampleLimit` 由服务层常量传入 = 3。）

- **窗口口径**：`created_at` 无状态滚动窗口（默认 `windowSec = fixedDelay + 60s`），
  重启窗口重叠的少量重复告警可接受，不引入水位线。
- **"频繁出现"判定**：Redis 计数器（`tagger:error-notice:continuous-rounds`，
  TTL = windowSec × 2），有失败 INCR、无失败清零；唯一新增运行时状态。
- **告警文案**：级别 + 失败总数 + 涉及 clip 数 + 按 tagger/error_code 分布
  （手动 run 失败一并计入总数，不再单独标记归属），每个分布行内嵌**错误详情**
  （每类 (tagger, 错误码) 最多 3 条去重 error_message，单条超 100 字符截断加省略号，
  折行为单行；不单独设错误详情段）。
  **不包含**重跑建议、存量池规模（后续阶段）。
- **任何失败都发**：阈值只用于升级文案（平台级/持续故障），不抑制发送，避免漏报。

## 配置项（TaggerProperties 新增嵌套 ErrorNotice）

```yaml
dataclip:
  tagger-management:
    error-notice:
      enabled: true
      fixed-delay: 300000          # 扫描间隔（默认 10 分钟）
      window-sec: 360              # 统计窗口（默认 fixedDelay + 60s 抖动余量）
      platform-fail-threshold: 20  # 窗口失败总数达该值判平台级故障
      continuous-rounds: 3         # 连续 N 轮有失败升级持续故障
      webhook: ''                  # 钉钉群机器人 webhook（含 access_token）；空则降级 ERROR 日志
      secret: ''                   # 机器人加签密钥（SEC 开头，安全设置选「加签」）；空则降级 ERROR 日志
      retention-days: 30           # 记录保留天数（0 = 不清理）
      cleanup-batch-size: 1000     # 单轮清理行数上限
```

## 变更点清单

| 项 | 说明 |
|---|---|
| DDL | 新表 `tagger_callback_record` + 两个索引（落 `sql/tagger-p0-schema.sql` 同级新增迁移脚本） |
| `TaggerCallbackRecordDO` | Lombok @Data class，字段见表 |
| `TaggerCallbackRecordMapper` + pg XML | 批量 `insertIgnore`（ON CONFLICT DO NOTHING）、窗口失败聚合、错误详情示例（每 (tagger, error_code) 最近 3 条去重）、保留期清理取批/删除 |
| `TaggerCallbackRecordRepository` | 委托层，方法沿用 Mapper 原名（项目约定） |
| `TaggerCallbackRecordService` | `record(msg)`：展开 + 归一（EMPTY_SESSION 视同成功）+ 批量插入，`@Transactional`，单条失败不抛出 |
| `PipelineCallbackService` | `isPlatformSuccess` / `resolveErrorCode` / `buildItemFailedResults` 提升包级可见（无逻辑变更） |
| `PipelineCallbackConsumer` | 校验后、路由前插入一行 `record(msg)` 调用（try-catch 包裹，失败只记日志） |
| `TaggerProperties` | 新增 `ErrorNotice` 嵌套配置 |
| `TaggerErrorNoticeScheduler` + `TaggerErrorNoticeService` | 扫描新表 + 分级 + 错误详情示例（单条 >100 截断）+ 清理 |
| `TaggerCallbackFailStatBO` / `TaggerCallbackFailSampleBO` | 窗口失败聚合行 / 错误详情示例行（Lombok @Data class） |
| `TaggerDingTalkNotifier` | 钉钉群自定义机器人 webhook 发送（markdown + 加签），独立于工作通知链路 |

## 边界与取舍（已评估）

- **记录与账本的关系**：本表不替代 history——入账过滤（幂等、版本核对、收敛
  规则）仍由账本承担；本表只记到达事实。两表口径差异（同一 run 记录数 ≠
  入账数）属预期：重复到达、未登记 tagger、手动失败等被账本过滤的项
  在本表均有留痕。
- **tagger_id 冗余定位的代价**：每条 result 一次 `selectByCode`（消息级多 result
  已按 tagger_code 去重后批量查），为统计层免 join；未登记 NULL 不阻断。
- **记录写入失败不阻断消费**：可观测性数据让位于主链路可用性，降级为日志。
- **不记录原始 JSON payload**：逐字段结构化已覆盖统计与排查需要，
  pending_event 已有完整 payload 留证，避免双份大字段。
- **保留期清理放告警调度器顺带执行**：避免单独作业；行数可配置，
  量级（每日 clips × taggers）按 30 天保留可控；后续量大再独立成作业。
- **无状态窗口**：重启重叠重复告警，分钟级，接受。

## 测试计划

- `TaggerCallbackRecordServiceTest`：
  - 正常展开：多 result 逐行记录、字段归一（status/error/version/tagger_id 定位）
  - 失败归一：`isPlatformSuccess` 边界（succeeded/SUCCESS/failed/未知值 fail-closed）、
    `resolveErrorCode` 关键词归一、EMPTY_SESSION 视同成功（留码留证）、ALREADY_TAGGED 仍记原始失败
  - item 失败兜底：无 results 走 `buildItemFailedResults`；无 inputs 记
    `tagger_code=''` 单行
  - 幂等：唯一键冲突静默跳过（MQ 重投）
  - 未登记 tagger_code：tagger_id NULL 照常记录
- `TaggerErrorNoticeServiceTest`：
  - 判定纯逻辑：无失败不发送 / 常规汇总 / 达阈值平台级 / 连续轮次升级
  - markdown 组装：分布段内嵌错误详情（按 (tagger, error_code) 分组 / 单条 >100 截断 / 折行）、无重跑建议段
  - Redis 连续轮次计数：有失败 INCR、无失败清零
- `TaggerDingTalkNotifierTest`：
  - 加签已知向量（独立实现计算钉死算法）、签名 URL 与 markdown 报文
  - errcode 非 0 / HTTP 异常降级日志不抛出、webhook/secret 缺失不发送、超长截断
- `PipelineCallbackConsumer` 联动：record 抛异常不阻断 handleCallback（mock 验证）
