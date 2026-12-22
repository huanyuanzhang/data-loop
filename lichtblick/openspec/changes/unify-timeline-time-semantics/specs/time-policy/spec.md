## Purpose

将散落在播放器、3D 渲染与消息 converter 中的时间阈值收敛为单一集中策略，每条规则显式声明其比较的时间域，并提供 topic 时间分类与可选的周期感知过期判定，消除固定阈值对低频 topic 的误判。

## ADDED Requirements

### Requirement: 集中阈值注册

所有与消息新鲜度和顺序诊断相关的阈值（通用 topic 过期、局部缓存 TTL、layer 退役、残影 decay、预测/挂车超时、实时时钟回退与前跳阈值、业务时间 future/stale/乱序容忍）MUST 定义在单一集中配置中；新增任何时间阈值 MUST 登记到该配置，不得在消费模块内私有定义重复常量。

#### Scenario: 修改一处阈值全局生效

- **WHEN** 维护者修改集中配置中的某一阈值
- **THEN** 所有引用该阈值的模块行为同步变化，无需多处修改

#### Scenario: 集中等值迁移不改变行为

- **WHEN** 集中配置按现有常量原值迁移（1s / 500ms / 300ms / 200ms 等）且未启用任何新策略
- **THEN** 各模块行为与迁移前一致

### Requirement: 时间域声明

集中配置中的每条时间规则 MUST 声明其比较的时间域：`timelineTime`（currentTime 与 receiveTime）或 `eventTime`（业务时间）。声明为 `eventTime` 的规则 MUST 仅在参与比较的业务时间质量为 valid 时生效，否则回退 `timelineTime` 基准。

#### Scenario: 业务时间域规则遇到无效时间

- **WHEN** 一条 SensorFrame 消息的 `header.stamp` 质量为 stale，而其所在规则声明为 `eventTime` 域
- **THEN** 该规则的比较基准回退为播放时间轴时间，不使用坏业务时间触发删除或隐藏

### Requirement: topic 时间分类

系统 MUST 支持 topic 时间分类：`realtime`（持续高频动态）、`low-rate`（低频动态）、`event`（事件/一次性）、`static`（静态参数类）。分类来源为显式登记表与 schema/topic 名称规则；`static` 与 `event` 类 topic MUST 豁免通用过期隐藏；`low-rate` 类 MUST 使用不小于其登记周期的过期阈值。

#### Scenario: 秒级低频动态 topic 不闪隐

- **WHEN** 一个平均间隔约 1 秒、最大间隔略大于 1 秒的动态 topic（如队队形状态）被分类为 `low-rate`
- **THEN** 通用过期判定不因其正常发布间隔而隐藏该 topic 的最后画面

#### Scenario: 未分类 topic 沿用默认

- **WHEN** 一个 topic 未登记分类
- **THEN** 其通用过期行为与现状一致（默认 realtime 阈值）

### Requirement: 周期感知过期（可选启用）

周期感知过期启用时，topic 的通用过期阈值 MUST 不小于 `max(默认下限, 观测发布间隔 × 配置倍数)`，观测间隔基于该 topic 消息 `receiveTime` 差值的滑动统计；该能力 MUST 默认关闭，开启不影响显式登记的分类与阈值。

#### Scenario: 突发间隔不误判

- **WHEN** 某 topic 平均为高频但存在约 1 秒的突发静默，周期感知过期已启用
- **THEN** 该 topic 在突发静默期间不被隐藏，恢复后统计窗口平滑收敛
