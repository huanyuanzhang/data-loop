## Purpose

为每条消息的业务/测量时间（eventTime）提供统一的提取、质量判定、元数据携带与有效取时契约，使播放时间轴（receiveTime/currentTime）与业务时间不再混淆，并为所有下游消费方提供单一的有效业务时间来源。

## ADDED Requirements

### Requirement: MessageEvent 携带业务时间元数据

由内置 player/数据源创建或派生并进入播放管线的每条 MessageEvent MUST 携带时间元数据 `timeInfo`，包含 `eventTime`（提取到或回退后的业务时间）、`eventTimeSource`（来源路径）、`eventTimeQuality`（质量，见下一 Requirement）与 `eventTimeComparable`（生产者时间轴与业务时间域是否已知可比较）。公共类型中的 `timeInfo` 与 `eventTimeComparable` 保持可选，以兼容外部扩展和历史测试构造器；消费方遇到缺失值时 MUST 保守回退 `receiveTime`。`receiveTime` 的角色 MUST 限定为播放时间轴时间，不得再被赋予"业务时间"含义。

#### Scenario: 内置入口必须挂载元数据

- **WHEN** 消息由 FoxgloveWebSocketPlayer、DeserializingIterableSource、RosbridgePlayer、Ros1Player 或 VelodynePlayer 创建为 MessageEvent
- **THEN** 该事件携带完整 `timeInfo`，不存在只填部分字段的状态

#### Scenario: UserScript 派生输出必须挂载元数据

- **WHEN** UserScriptPlayer 根据输入事件生成脚本输出 MessageEvent
- **THEN** 输出事件继承输入的时间域可比较结论，并根据输出消息自己的业务时间字段重新计算完整 `timeInfo`；输入域未知时保守标记为不可比较

#### Scenario: 外部事件未携带元数据

- **WHEN** 外部扩展或历史测试构造的 MessageEvent 没有 `timeInfo`
- **THEN** 消费方将其视为 missing 并使用 `receiveTime`，不得抛错或使用未经验证的消息内时间

#### Scenario: 消息携带 common_header.timestamp_sec

- **WHEN** 一条消息含有效的 `common_header.timestamp_sec`（大于 0 的有限数）
- **THEN** 该消息的 `timeInfo.eventTime` 等于换算后的该时间，`eventTimeSource` 标记为 `common_header.timestamp_sec`，`eventTimeQuality` 按有效性与阈值判定

#### Scenario: 消息只有既有 header.stamp

- **WHEN** 一条消息没有 `timestamp_sec` 类字段，但已有 `header.stamp`
- **THEN** `timeInfo.eventTime` 取该 `header.stamp`，`eventTimeSource` 标记为 `header.stamp`

#### Scenario: 消息无任何业务时间字段

- **WHEN** 一条消息既无可识别的 `timestamp_sec` 字段也无 `header.stamp`
- **THEN** `eventTimeQuality` 为 `missing`，`eventTime` 回退等于该消息的 `receiveTime`，`eventTimeSource` 标记为回退来源

#### Scenario: 特定 topic 的取时规则覆盖

- **WHEN** 某 topic/schema 在取时规则注册表中登记了专用提取规则（例如顶层 `timestamp_ns`）
- **THEN** 该 topic 的 `eventTime` 按注册规则提取并标记对应来源；未登记的 topic 走默认优先级（topic 覆盖 > `common_header.timestamp_sec` > `header.timestamp_sec` > `header.stamp` > 回退）

### Requirement: 业务时间质量判定

`eventTimeQuality` MUST 取值于 `{ valid, missing, zero, malformed, future, stale, incompatible-domain }`。系统 MUST 先判定字段是否缺失、零值或格式/范围非法，再判定时间域是否可比较；只有时间域可比较时，才以同一消息的 `eventTime` 与判定基准时间比较 future/stale（默认：future 容忍 500ms、stale 容忍 5s）。质量为非 valid 时消息本身 MUST 仍留在播放时间轴上正常传播，MUST NOT 在播放管线层（MessagePipeline 及非 3D 面板）被丢弃；其中 `stale` 质量且 topic 属于非 persistent 分类的消息，其 3D 渲染显示按 three-dee-time 能力的"stale 业务时间显示抑制"要求处理，其余非 valid 质量在消费方按统一回退规则取时并正常显示。

#### Scenario: 零业务时间

- **WHEN** 提取到的业务时间为 `{ sec: 0, nsec: 0 }`
- **THEN** `eventTimeQuality` 为 `zero`，该时间不得用于任何业务时间消费

#### Scenario: 非法业务时间

- **WHEN** 业务时间包含非有限数、负数或无法安全换算为项目 Time/纳秒表示的值
- **THEN** `eventTimeQuality` 为 `malformed`，消费方回退 `receiveTime`，处理过程不得抛出未捕获异常

#### Scenario: 已知跨时钟域

- **WHEN** player 的播放时间来自浏览器 wall clock，而 topic 注册规则表明业务时间属于不可与其直接比较的设备时钟域
- **THEN** `eventTimeQuality` 为 `incompatible-domain`，不得把二者差值解释为 future/stale 或有效延迟

#### Scenario: 未来业务时间

- **WHEN** `eventTime - receiveTime` 超过 future 容忍阈值（默认 500ms）
- **THEN** `eventTimeQuality` 为 `future`

#### Scenario: 过期业务时间

- **WHEN** `receiveTime - eventTime` 超过 stale 容忍阈值（默认 5s）
- **THEN** `eventTimeQuality` 为 `stale`；该消息在播放管线中正常传播，其 3D 显示抑制行为见 three-dee-time 能力

#### Scenario: 跨设备晚到但可容忍

- **WHEN** V2V topic 已在注册表中确认其业务时间与播放时间可比较，且业务时间比本车播放时间晚到约 0.6 至 1.25 秒（`receiveTime - eventTime` 在阈值内）
- **THEN** `eventTimeQuality` 仍为 `valid`

#### Scenario: 业务时间乱序不改变消息顺序

- **WHEN** 同一 topic 后到消息的有效 `eventTime` 早于该 topic 上一条有效业务时间且超过集中策略中的乱序容忍
- **THEN** MessageEvent 仍按 `receiveTime` 正常传播，乱序由观测层记录，不在归一化阶段重排或丢弃

### Requirement: 归一化兼容行为保持

引入时间元数据 MUST NOT 改变现有字段归一化行为：`common_header.timestamp_sec` 继续覆写 `header.stamp`、原有 `header.stamp` 继续备份到 `header.originstamp`、仅有 `common_header` 的消息继续补建最小 `header`。`timeInfo` 是权威元数据，消息字段层面的既有消费者 MUST 不受影响。

#### Scenario: 仅含 common_header 的消息

- **WHEN** 一条消息只有 `common_header.timestamp_sec` 而无 `header` 对象
- **THEN** 系统补建 `header` 并写入 `stamp`（不写入其他 header 字段），同时 `timeInfo` 按该时间生成

#### Scenario: 已有 header.stamp 的消息

- **WHEN** 一条消息已有 `header.stamp` 且将被 `timestamp_sec` 覆写
- **THEN** 原值备份至 `header.originstamp`（仅首次），覆写行为与现状一致

### Requirement: 元数据跨 schema 转换传播

消息经过 schema converter 产生输出事件时，输出事件 MUST 保留输入事件的时间元数据（`timeInfo` 或等价信息），保证转换前后取时判定一致。

#### Scenario: SensorFrame 转换为 MarkerArray

- **WHEN** 一条 `eventTimeQuality = stale` 的 SensorFrameMessage 被转换为 MarkerArray
- **THEN** 输出事件的时间元数据仍表明该业务时间无效，下游按统一回退规则取时

### Requirement: 统一的有效业务时间取用规则

任何需要业务时间的消费方（非 frame-lock TF 源时刻、按业务时间计的局部缓存、实时全局时钟推进）MUST 通过统一规则取"有效业务时间"：`eventTimeQuality = valid` 时取 `eventTime`，否则回退 `receiveTime`。任何路径 MUST NOT 将 epoch 0、未经验证的消息内时间字段或未声明基准的时间作为有效业务时间使用。

#### Scenario: 零时间点云的非 frame-lock TF

- **WHEN** 一条 `header.stamp` 为零的 PointCloud 在非 frame-lock 模式下渲染
- **THEN** TF 查询时刻为该消息的 `receiveTime`，而非 epoch 0

#### Scenario: 有效业务时间的非 frame-lock TF

- **WHEN** 一条 `eventTimeQuality = valid` 的障碍物消息在非 frame-lock 模式下渲染
- **THEN** TF 查询时刻为该消息的 `eventTime`

### Requirement: 多时间消息逐元素校验

TFMessage、MarkerArray 等一条事件内含多个业务时间的消息 MUST NOT 用单个顶层 `eventTime` 代表所有元素，也 MUST NOT 根据任一内嵌 stamp 对整包执行消息级 stale 抑制。系统 MUST 先读取事件的 `eventTimeComparable` 时间域结论，再对每个内嵌 stamp 独立执行结构、零值、future 与 stale 检查；缺失、畸形、零值、跨域、future 或 stale 的元素 MUST 回退该事件 `receiveTime`。该规则 MUST 同时覆盖 schema converter 和 Renderer 原始 TF/FrameTransform ingestion，未经校验的 stamp MUST NOT 写入 TransformTree。

#### Scenario: TFMessage 中包含零时间变换

- **WHEN** 一条已知同域的 TFMessage 中某个 transform stamp 为零
- **THEN** 该 transform 输出/查询时刻回退事件 `receiveTime`，同消息内其它有效 transform 仍按各自 stamp 处理

#### Scenario: 原始 TF topic 绕过 converter

- **WHEN** Renderer 直接订阅的 `/tf` 消息包含畸形或 stale transform stamp
- **THEN** Renderer 在调用 TransformTree 前逐 transform 回退不可信 stamp，同包有效 transform 不受影响，且不得用顶层 missing 质量跳过检查

#### Scenario: 多时间消息时钟域不可比较

- **WHEN** 一条 MarkerArray 来自 wall-clock 播放轴且业务 stamp 属于设备时钟域（`eventTimeComparable = false`）
- **THEN** 每个 Marker 的 TF 源时刻均回退事件 `receiveTime`，不得直接相减或使用原始 stamp
