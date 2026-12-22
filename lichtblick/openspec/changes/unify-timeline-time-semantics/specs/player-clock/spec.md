## Purpose

约束实时 Bridge 模式下 canonical clock（唯一可信播放时钟）的推进资格与防护规则，防止异常业务时间污染全局播放时间轴。

## ADDED Requirements

### Requirement: canonical clock 仅接受有效定位业务时间

只有同时满足以下条件的消息 MAY 推进 canonical clock：被识别为本车定位消息，且业务时间通过 missing/zero/malformed/incompatible-domain 等单消息结构与时间域检查。`/v2v/localization/output` MUST 永不推进 canonical clock。未通过结构/时间域检查的定位消息 MUST NOT 推进时钟，其消息本身仍按当前时钟正常分发展示。canonical 状态迁移 MUST NOT 先经过通用 500ms future / 5s stale 分类门。

canonical clock 已建立时，定位消息的质量与前跳/回退 MUST 相对“处理该消息前”的 canonical clock 快照判定；系统 MUST NOT 先用本条定位消息推进时钟，再以更新后的值作为该消息自身的比较基准。

#### Scenario: 正常网络间隔后的定位继续推进

- **WHEN** 两条已接受定位消息的业务时间前进 2 秒，两次到达之间也实际经过约 2 秒（即使超过通用 500ms future 容忍）
- **THEN** canonical clock 正常推进，不因通用单消息 future 分类冻结

#### Scenario: 他车定位不影响本车时钟

- **WHEN** `/v2v/localization/output` 消息到达
- **THEN** canonical clock 不受该消息影响

#### Scenario: 首条定位建立 canonical clock

- **WHEN** canonical clock 尚未建立，收到首条结构有效、非零且属于本车的定位业务时间
- **THEN** 系统使用该时间建立 canonical clock，不对它执行相对既有 canonical clock 的 future/stale 判定；后续消息均以更新前快照判定

#### Scenario: 已建立时钟后的前跳按旧值判定

- **WHEN** canonical clock 为 100.0s，下一条本车定位业务时间为 130.0s
- **THEN** 系统以 100.0s 为比较基准识别并拒绝该前跳，不能因先更新到 130.0s 而把该消息判为 valid

### Requirement: 业务时间回退处置保持现状

定位业务时间相对已有 canonical clock 回退不足 1 秒时 MUST 忽略；回退达到 1 秒 MUST 视为重播，触发 seek 计数递增与当前帧缓存清空。该阈值 MUST 登记于集中时间策略。

#### Scenario: 小幅回退被忽略

- **WHEN** 定位业务时间比 canonical clock 回退 0.5 秒
- **THEN** canonical clock 保持不变，不触发 seek

#### Scenario: 大幅回退视为重播

- **WHEN** 定位业务时间比 canonical clock 回退 2 秒
- **THEN** seek 计数递增，当前帧缓存被清空，canonical clock 更新为新时间

### Requirement: 大幅前跳拦截

定位业务时间相对已有 canonical clock 的前进量 MUST 先扣除自上一条已接受定位以来的单调到达耗时；剩余无法由实际经过时间解释的前跳超过集中策略配置的阈值（默认 5 秒）时，系统 MUST 拒绝其推进 canonical clock 并产生诊断告警。后续正常推进、回退重播或连接重建 MUST 清除告警。

#### Scenario: 单条未来时间被拦截

- **WHEN** canonical clock 为 100.0s，1 秒后到达一条业务时间为 130.0s 的定位消息（无法解释的前跳约 29 秒）
- **THEN** canonical clock 保持 100.0s，产生时间异常诊断告警

#### Scenario: 长网络停顿不误判

- **WHEN** canonical clock 为 100.0s，26 秒后到达业务时间为 130.0s 的定位消息
- **THEN** 扣除到达间隔后剩余前跳为 4 秒，canonical clock 接受推进并清除既有前跳告警
