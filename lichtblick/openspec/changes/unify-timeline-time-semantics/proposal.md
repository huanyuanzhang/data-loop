## Why

Lichtblick 当前把播放时间（`receiveTime`/`currentTime`）与业务时间（`header.stamp` 等）混用：`receiveTime` 语义过载，业务时间只有字段翻译没有有效性判定，缺失/零值/未来/过期的 fallback 分散在十几个 renderable 与 converter 中且互不一致（详见 `docs/features/timeline/README.md` 第 10 节问题清单）。实际后果包括：非 frame-lock TF 用 epoch 0 查询导致 `Missing transform`、SensorFrame 用坏业务时间做 TTL 导致障碍物闪隐、TrafficSignalStopLines 缺未来检查、固定 1s/500ms 阈值对低频 topic 误判断流。README 已完成现状审计并给出目标模型（第 11 节），本 change 将其落地为可实施、可验收的统一时间语义。

## What Changes

- **新增消息时间元数据**：`MessageEvent` 增加可选 `timeInfo`（`eventTime` / `eventTimeSource` / `eventTimeQuality` / `eventTimeComparable`）。FoxgloveWebSocketPlayer、DeserializingIterableSource、RosbridgePlayer、Ros1Player 与 VelodynePlayer 创建的事件统一计算元数据；UserScriptPlayer 根据脚本输出重新计算，schema converter 传播输入元数据。`receiveTime` 字段名不变，但其角色被明确限定为唯一播放时间轴（timelineTime）。
- **新增业务时间有效性判定**：`eventTimeQuality ∈ { valid, missing, zero, malformed, future, stale, incompatible-domain }`。判定规则：缺失字段→missing；`{sec:0,nsec:0}`→zero；非法数值/范围→malformed；已知跨时钟域→incompatible-domain；仅在时间域可比较时判定 future/stale（阈值集中可配）。保留现有字段归一化行为不变。
- **新增统一取时 API**：`getEffectiveEventTimeNs(event)` —— 仅当 quality 为 valid 时返回 eventTime，否则回退 `receiveTime`；TFMessage / MarkerArray 等多时间消息由 `getEffectiveEmbeddedTime()` 在共享时钟域判定后逐元素校验，converter 与 Renderer 原始 TF ingestion 必须使用同一规则。所有非 frame-lock TF 源时刻、按业务时间计的局部缓存 TTL、canonical clock 推进 MUST 经由统一规则取时，替换散落的 `header.stamp ?? event.receiveTime` 与 epoch-0 fallback。
- **新增集中时间策略模块**：`timePolicy.ts` 收敛全部散落阈值（通用 stale 1s、SensorFrame 300/500ms、LeadVehicle 500ms/1s/200ms、TrafficLight 500ms、canonical 回退 1s 等），每条声明比较的时间域（timelineTime / eventTime）；新增 topic 分类（realtime / low-rate / event / static）与可选的周期感知 stale（默认关闭，基于观测到的发布间隔自适应阈值）。
- **新增时间观测性**：MessagePipeline 内按 topic 统计发布间隔（EWMA）、eventTime 质量计数、业务时间乱序计数与仅限可比较时间域的 `receiveTime - eventTime` 差值分布；通过明确的结构化调试入口暴露每个 topic 的最近样本与聚合统计，先确认真实数据分布再收敛丢弃/容忍策略。乱序只诊断，不重排或丢弃消息。
- **修复已确认的不一致**（行为变更）：
  - PointCloud/LaserScan/CameraInfo/标准 renderable 的零时间/缺失时间不再以 epoch 0 查 TF，统一回退 `receiveTime`；
  - TrafficSignalStopLines 补齐未来检查（与 TrafficLights 对齐）；
  - SensorFrame layer 的 active 窗口与 retire 窗口统一为同一常量（普通 300ms / radar 500ms），并以播放时间轴保活；业务时间仅用于 Marker header，避免四个独立来源的时钟偏差触发相互删除；
  - TrafficControlAnchors / TollGates 改用显式 persistent 分类豁免通用 stale，移除"把派生对象 receiveTime 刷为 currentTime"的绕过手法；
  - Bridge canonical clock 使用独立状态迁移；前跳先扣除两次已接受消息间的单调到达耗时，无法由正常间隔解释的剩余前跳 >5s 才告警并拒绝推进；
  - converter 内第二套 LeadVehicle cache 同时保存 `receiveTimeNs` 与 `eventTimeNs`，TTL/未来判断严格使用播放轴；
  - stale 业务时间的显示抑制（2026-09-01 追加）：`receiveTime - eventTime > 5s` 且 topic 非 persistent 分类的消息在 3D 渲染中不显示内容，改为按 topic 限频的告警日志；消息在播放管线中仍正常传播，Plot / Raw Messages 等面板不受影响；由 `timePolicy.eventTime.suppressStaleDisplay` 开关控制。
- **Planning fence 改造**（`planningConverter`）：输出策略从每帧 `DELETEALL` 改为稳定 `namespace+id` 覆盖更新 + 精确 `DELETE`，object decision 300ms 保留改为按 `receiveTime`（播放时间轴）计时。
- **渲染帧协调**：明确 Bridge 消息按 `currentFrame` 批量进入 Renderer，不要求一条消息对应一帧；同一次 `startFrame` 使用单一 `currentTime` 快照，重复 RAF 请求合并，seek 即使时间值不变也强制刷新。普通 3D 维持约 30 FPS 上限，stale/TTL 在帧提交阶段统一判断。
- **明确范围边界**：本 change 不增加 `originstamp` 的消费/诊断入口，也不改造 Legacy Info Overlay；二者继续作为 timeline 长期文档中未处置的问题保留。

## Capabilities

### New Capabilities

- `message-time`: 消息业务时间（eventTime）的提取、结构/时间域质量判定、在 MessageEvent 上的元数据携带与跨 schema 转换传播，以及统一的有效取时回退 API。
- `time-policy`: 时间阈值的集中配置与时间域声明，topic 时间分类（realtime/low-rate/event/static）与可选的周期感知 stale。
- `player-clock`: 实时 Bridge canonical clock 的推进资格（仅 valid 业务时间）、回退与大幅前跳的拦截规则。
- `three-dee-time`: 3D 渲染与 converter 的取时行为，以及渲染帧的批量提交、时间快照和调度边界：非 frame-lock TF 源时刻、通用 stale、局部缓存 TTL 的时间基准一致性。
- `time-observability`: 按 topic 的时间统计（发布间隔、eventTime 质量、业务时间乱序、可比较时间差分布）与可查询诊断暴露。

### Modified Capabilities

（无 —— `openspec/specs/` 目前仅有 `openspec-workflow`，上述能力均为新建。）

## Impact

- **类型与公共 API**：`packages/suite/src/index.ts`（`MessageEvent` 新增可选 `timeInfo`）；`packages/suite-base/src/util/messageTime.ts`、`util/timePolicy.ts`（新模块）。可选字段向后兼容，无 BREAKING。
- **players**：`normalizeMessageTimestamps.ts`（提取+质量判定）、`FoxgloveWebSocketPlayer/index.ts`、`IterablePlayer/DeserializingIterableSource.ts`、`RosbridgePlayer.ts`、`Ros1Player.ts`、`VelodynePlayer.ts`（创建事件时计算 timeInfo），以及 `UserScriptPlayer/index.ts`（根据派生输出重新计算）。
- **3D**：`SceneExtension.ts` 及各 renderable（PointClouds、LaserScans、VelodyneScans、Cameras、TopicMarkers、Images、NN Occupancy 等）的 `messageTime` 来源统一；`staleTopics.ts` 阈值迁入 timePolicy；Renderer 的消息批量提交、RAF 合并、帧频边界和 seek 刷新行为按新增契约验收。
- **converters**：`obstacleConverters.ts`（SensorFrame 双时间 cache、Marker 取时）、`laneAndPathConverters.ts`（planning fence 输出策略）、`obstacleDecisionCache.ts`。
- **MessagePipeline**：新增 EventTimeStatsTracker；`MessageOrderTracker` 保持现有播放时间轴告警职责，业务时间乱序由新 tracker 独立诊断。
- **行为变化风险**：零/坏业务时间消息的 TF 查询时刻从 epoch 0 变为 receiveTime（修复性）；SensorFrame layer 窗口统一；StopLines 未来检查。均属修复确认过的缺陷，通过 timePolicy 配置可回退。
- **文档**：`docs/features/timeline/`（更新 README 现状与目标模型、新增 impl.md）。

## Documentation Target

- 目标目录：`docs/features/timeline/`（已存在，本 change 的动机来源）。
- 归档前更新：`README.md`（"尚未实现的目标模型"改为已实现描述、问题清单逐项标注已处置/明确留存、阈值表更新为集中配置）、新增 `impl.md`（timeInfo 数据流、timePolicy 键清单、各 renderable/converter 取时改造点、已知坑），适用时更新 `docs/INDEX.md` 该行描述。
- 验收标准（须体现在长期文档）：eventTime 质量与时间域判定规则、业务时间乱序的诊断边界、统一回退 API 的使用范围、五处行为修复的 before/after、可查询观测性入口，以及 `originstamp`/Legacy Info Overlay 未处置的范围声明。
- 归档前 MUST 通过 `bash scripts/check-feature-docs.sh timeline`。
