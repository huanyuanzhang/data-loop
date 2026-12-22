## Purpose

为时间系统提供可观测性：按 topic 统计发布间隔与业务时间质量，暴露 timelineTime 与 eventTime 的差值分布，使时间问题的定位依赖数据而非猜测，并为后续收紧丢弃/容忍策略提供依据。

## ADDED Requirements

### Requirement: 按 topic 的时间统计

系统 MUST 按 topic 维护时间统计，至少包含：基于 `receiveTime` 差值的发布间隔滑动统计（均值与最大值）、`eventTimeQuality` 各质量的计数分布、有效业务时间的乱序计数，以及仅针对可比较时间域的 `receiveTime - eventTime` 差值分布（中位数与最大值）。统计 MUST 在 seek 后重置或标记断点，避免把 seek 前后的间隔或顺序变化计入。

#### Scenario: 播放一段数据后查询统计

- **WHEN** 某 topic 已连续接收 100 条消息
- **THEN** 可查询其间隔统计、质量分布与时间差分布，反映该 topic 的真实时间特征

#### Scenario: seek 不污染间隔统计

- **WHEN** 用户反向 seek 后继续播放
- **THEN** 该 topic 的间隔统计不把 seek 造成的时间跳变计为发布间隔

#### Scenario: 不可比较时间差不进入延迟分布

- **WHEN** 一条消息的 `eventTimeQuality` 为 `incompatible-domain`
- **THEN** 系统增加相应质量计数，但不把 `receiveTime - eventTime` 写入延迟分布

#### Scenario: 业务时间乱序只诊断

- **WHEN** 同一 topic 的有效业务时间相对上一条有效样本倒退且超过容忍阈值
- **THEN** 系统增加该 topic 的乱序计数并保留最近异常摘要，消息的播放顺序和投递不受影响

### Requirement: 无效业务时间的诊断告警

当一个 topic 在滑动窗口内非 valid 质量（missing/zero/malformed/future/stale/incompatible-domain）占比超过阈值时，系统 MUST 产生限频的诊断告警（console warning 级别），内容包含 topic、主导质量类型，以及仅在时间域可比较时提供的差值摘要。告警 MUST NOT 阻断或丢弃消息。

#### Scenario: 全零时间 topic 被发现

- **WHEN** 某 topic 的消息 `header.stamp` 持续为零
- **THEN** 产生一条限频告警，指出该 topic 业务时间不可用，画面行为已回退播放时间轴

### Requirement: stale 显示抑制的界面告警

当某 topic 在滑动窗口内被抑制显示（业务时间落后播放轴超过 stale 容忍且非 persistent 分类）的消息占比与样本数超过阈值（默认 ≥10 条且 ≥20%）时，系统 MUST 通过 `PlayerState.alerts` 产生 severity 为 warn 的界面可见告警，说明该 topic 的 3D 内容因业务时间过期被隐藏；条件持续期间告警保持可见，条件消退或 seek 重置后告警消失。告警 MUST NOT 阻断或丢弃消息。

#### Scenario: 持续过期的 topic 出现在告警面板

- **WHEN** 某非 persistent topic 的消息业务时间持续落后播放轴超过 5 秒，达到告警阈值
- **THEN** 界面告警面板出现 warn 级告警（含 topic 与占比摘要），且该 topic 在 3D 中不显示

#### Scenario: 恢复后告警消失

- **WHEN** 该 topic 恢复正常业务时间，窗口内被抑制消息占比跌破阈值
- **THEN** 界面告警不再随 playerState 发布，自然消失

#### Scenario: persistent topic 不产生界面告警

- **WHEN** static/event 分类的消息同样带有 stale 业务时间
- **THEN** 不产生界面告警（其内容本就不受显示抑制）

### Requirement: 逐消息时间信息可查

系统 MUST 通过 MessagePipeline 调试状态提供可查询的结构化时间诊断；每个 topic 至少暴露最近样本的 `timelineTime`（receiveTime）、`eventTime`、来源、质量、时间域可比较性、可比较时的差值，以及发布间隔/质量/乱序聚合统计。维护者 MUST 能在不修改代码或临时增加日志的情况下读取该状态。

#### Scenario: 排查单条消息的时间行为

- **WHEN** 维护者需要确认某条消息为何错位或被判定无效
- **THEN** 通过结构化调试状态获得该 topic 最近消息的时间角色、来源、质量、可比较差值与乱序摘要，无需在代码中临时加日志
