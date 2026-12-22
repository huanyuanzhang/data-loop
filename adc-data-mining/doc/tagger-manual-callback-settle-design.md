# 手动发起的打标回调入账方案

## 背景与目标

`PipelineCallbackConsumer` 现有链路要求回调的 `(pipeline_id, pipeline_run_id)` 能在
`tagger_pipeline_run_ref` 中查到本系统发起登记，才允许入账。查不到时返回 false，
消息由消费者存入 `tagger_pending_event` 隔离等待重放，最终超窗 quarantine 留人工。

存在不经 tagger 管理平台、直接在流水线平台手动发起的打标任务，其运行结果回调
同样会进入 callback topic。此类回调携带真实的 (clip, tagger, version) 执行事实，
目标是将其中**成功结果**入账为 clip 运行 tagger 的记录与最新 status，失败结果不入账。

## 方案总览

手动回调**不直接在消费链路入账**，复用现有 pending_event 隔离-重放机制做缓冲，
超窗后才按手动结果入账。该缓冲天然覆盖"回调先于发起落库"的乱序场景
（新 run 的回调先隔离等待，run_ref 落库后由重放走正常链路），无需额外判别。

```
Consumer（不变）→ handleCallback 查不到 run_ref → 存 pending_event
                                        ↓ replayReadyEvents 周期重试
run_ref 已登记 → 正常入账链路（不变）
run_ref 未登记且未超等待窗口 → release 重试（不变，覆盖乱序）
run_ref 未登记且已超等待窗口 → 【新增】settleManualResult 手动入账
                                  → 事务内双检 run_ref：已登记（发起事务晚于窗口判定提交）→ 转正常链路
                                    （两链路共用幂等键，手动先行入账会占掉正常回调的幂等槽，
                                    致 run 计数永远收不齐、只能等巡检超时兜底）
                                  → 成功终结：markDone
                                  → tagger_code 未登记：quarantine 留人工（登记后授权重放，幂等键防重）
```

## 入账规则（用户确认版）

1. **同版本在途冲突丢弃**：tagger 管理中已有正在执行的版本（`attempt_status = DISPATCHED`），
   且与回调版本相同，回调丢弃。
2. **无信息增益丢弃**：已有达成版本（`achieved_version`），且回调版本 ≤ 达成版本，回调丢弃。
3. **其余接受**：无任何记录（从未执行过），或回调版本 > 达成版本（含在途版本不同的场景），
   使用回调结果入账。
4. **失败不入账**：手动 run 的失败结果（ALREADY_TAGGED / EMPTY_SESSION 视同成功除外）
   不写 history、不更新 status。

规则 2 与规则 3 归一为"回调版本 > achieved（或无 achieved 行）则接受"，即现有
`shouldAdvanceAchieved` 的单调前进语义；规则 1 是额外的并发冲突守卫。

## 变更点

### 1. PipelineCallbackService 新增 `settleManualResult(msg)`

`@Transactional(rollbackFor = Exception.class)`，一条消息一个事务（重放重试安全）。
逐 result 处理：

**前置校验（复用现有语义）**

- `selectByCode` 未登记 → P1 日志 + 返回 false（整条留人工。与正常链路"跳过继续"不同：
  手动无 run_ref 佐证，宁留人工；人工登记 tagger 后授权重放，幂等键防双计）
- pipeline 绑定校验（放宽，用户确认版）：手动发起可能由非当前绑定 pipeline 执行（人工在其他
  流水线跑该 tagger），结果仍可信 → 不一致仅 WARN 留证 + **照常入账**，实际执行 pipeline
  照实落 history；过期结果由版本单调守卫（规则 1/2）兜底。正常链路 `settleTaggerResult`
  已同步为同口径放行（改绑/解绑 WARN 仍入账）：正常回调有 run_ref 发起事实佐证，拒收反而
  会导致 run 永不收齐 → 巡检超时兜底重打
- 幂等查重 `countByIdempotency(pipelineRunId, clipNo, taggerId)` → 跳过

**结果筛选（核心差异：失败不入账）**

- 平台报成功（SUCCEEDED / SUCCESS）：版本取 `results[].tagger_version`（实际运行版本），
  缺失回退 `inputs.taggers[].version`（发起报文回带），再缺失 → WARN 跳过
- `ALREADY_TAGGED` / `EMPTY_SESSION` → 视同成功（版本口径同上，errorCode 留证语义保留）
- 其余失败 → 不入账，INFO 日志
- `results` 为空时走 `buildItemFailedResults` 兜底 → 全为失败 → 无事可做，返回 true 终结

**规则判定**（`selectByClipNoAndTaggerIdForUpdate` 锁行后内存判定）

1. `attemptStatus = DISPATCHED` 且 `attemptVersion == 回调版本` → 丢弃
2. `achievedVersion != null` 且 `版本 ≤ achievedVersion`（TaggerVersionCompare）→ 丢弃
3. 其余 → 接受

**接受路径入账**

- history 追加：
  - `trigger_type = BACKFILL`、`trigger_mode = MANUAL`（复用现有枚举组合表达"手动补漏"，
    两列均 NOT NULL；BACKFILL 当前仅 P2 作业预留，history 侧 trigger_type 无查询过滤，无影响）
  - `batchId / sourceTaskId / dispatchedAt = null`（无本系统发起事实）
  - `taggerVersion`（声明版本）= 回退取到的 inputs 版本，`actualCodeVersion` = 平台实际版本
  - 其余字段（clipNo / taggerId / pipelineId / taggerCode / pipelineRunId / execStatus /
    errorCode / startedAt / finishedAt / durationMs）照实
- 收敛：
  - 无行 → 等价 `buildNewStatus` 一次写齐 A/B 两组（achieved + attempt，
    `attemptRunId` = 手动 runId，成功 `failCount = 0`）
  - 有行 → `advanceAchieved` 推进 A 组；B 组复用 `shouldConverge` 判定后
    `updateConverged`（成功时 `failCount = 0`）
- 缺口消解 manual 变体：**仅 CLOSE**（achieved ≥ target 删行），显式绕开 MARK_FAILED
  分支（手动从未承接缺口，失败也不记到缺口上）
- 不 `markCallbackReceived`、不 `settleIfComplete`（无 run_ref，无 run/batch/task 结算）

### 2. TaggerPendingEventService replay 路由扩展

`replay()` 的 PIPELINE_CALLBACK 分支：`handleCallback` 返回 false 时先判等待窗口
（把 `waitOrQuarantine` 中的过期判定提取为 `isExpired(event, config)` 复用）：

- 未过期 → 原有 release 重试（覆盖回调先于 run_ref 落库的乱序）
- 已过期 → 调 `settleManualResult(message)`：
  - 返回 true → `markDone`
  - 返回 false → `quarantine`（理由：run_ref 未登记且 tagger_code 未登记）

**授权重放窗口刷新语义（按事件类型区分）**：`replayQuarantined` 对 PIPELINE_CALLBACK
不刷新 `first_received_at`（人工授权即视为确认手动发起，下次调度直接满足过期判定转手动
入账；若刷新，默认 24h 等待窗口内永远走不到手动入账）；其余类型（CLIP_CREATED）保留
刷新（`first_received_at = NOW()`），避免 clip 未落库时立即再隔离。

### 3. 无枚举 / 无 DDL 变更

`TaggerTriggerTypeEnum.BACKFILL` 与 `TaggerTriggerModeEnum.MANUAL` 均已存在，
`trigger_type` 在全部 SQL 中只插入不过滤（已 grep 核实），schema 注释无需改动。

## 边界交互（已评估）

- **与在途 run 的交互**：手动成功覆盖 B 组 attempt（`attemptRunId` 变为手动 runId）后，
  系统 run 超时兜底的 `selectByRunIdAndDispatched` 按系统 runId 查不到该行，不会误置
  FAILED；此时缺口已被手动闭环，无副作用
- **版本单调保证**：手动旧版本成功不会使 achieved 倒退；高于在途 attempt 版本的手动
  成功入账后，系统同版本回调晚到也不会倒退（`shouldConverge` 同版本已 SUCCESS 终局）
- **幂等**：手动 run 的 runId 与系统发起的 runId 同为平台 instance_code 命名空间，
  `(pipelineRunId, clipNo, taggerId)` 幂等键天然防重放双计
- **规则 1 的代价**：在途系统 run 同版本执行中，手动同版本成功被丢弃；若系统 run 最终
  失败，该次真实成功丢失（并发概率低，保守取舍，已确认接受）

## 测试计划

新增 `PipelineCallbackServiceManualSettleTest`：

- 规则 1：DISPATCHED + 同版本 → 丢弃，无 history / status 变更
- 规则 2：版本 ≤ achievedVersion → 丢弃
- 规则 3（无记录）：接受，status 行 A/B 两组一次写齐，attemptRunId 为手动 runId
- 规则 3（有记录）：接受，achieved 推进 + attempt 收敛
- 缺口消解：achieved ≥ target → 删行；未达标 → 不 MARK_FAILED、缺口保持原状
- 失败结果不入账；ALREADY_TAGGED / EMPTY_SESSION 视同成功入账
- tagger_code 未登记 → 返回 false
- 幂等查重：重复消息跳过
- 版本全缺失（无 actual 且无 inputs 版本）→ WARN 跳过
- history 落值：triggerType=BACKFILL、triggerMode=MANUAL、batchId/sourceTaskId/dispatchedAt 为 null

`TaggerPendingEventServiceTest` 补 replay 路由三分支：run_ref 登记后正常入账 markDone /
超窗走手动入账 markDone / 超窗且 tagger 未登记 quarantine。
