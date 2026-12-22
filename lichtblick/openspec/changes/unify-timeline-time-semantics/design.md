## Context

`docs/features/timeline/README.md` 已完成现状审计：`receiveTime` 语义过载（播放时间 + 部分实时收包近似）；业务时间仅有 `normalizeMessageTimestampsInPlace()` 的字段翻译（`timestamp_sec` → `header.stamp`，备份 `originstamp`），无有效性判定；缺失/零值/未来/过期的 fallback 分散在 3D renderable 与 converter 中且互不一致（PointCloud 回退 epoch 0、TopicMarkers 固定用 receiveTime、LeadVehicle 将零时间视为无效回退 receiveTime）；时间阈值散落在约 10 个文件的私有常量里，多处重复定义同一数值。已确认的缺陷：TrafficSignalStopLines 缺未来检查、SensorFrame layer 的 active(500ms)/retire(300ms) 窗口矛盾、TrafficControlAnchors/TollGates 用"刷新 receiveTime 为 currentTime"绕过通用 stale、planningConverter 每帧 DELETEALL 与 300ms 缓存双轨、canonical clock 无前跳拦截。

关键代码入口（本设计的落点）：

| 责任                | 位置                                                                                                                                                                                                                               |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MessageEvent` 定义 | `packages/suite/src/index.ts:138-177`（可选字段 `publishTime`、`originalMessageEvent` 已存在，证明可选扩展可行）                                                                                                                   |
| 归一化与 producer   | `normalizeMessageTimestamps.ts`；解码入口为 FoxgloveWebSocketPlayer、DeserializingIterableSource、RosbridgePlayer、Ros1Player，另覆盖 VelodynePlayer 直接生产与 UserScriptPlayer 派生输出                                          |
| 通用 stale          | `panels/ThreeDeeRender/staleTopics.ts:13,32-49`                                                                                                                                                                                    |
| TF 源时刻选择       | `SceneExtension.ts:250-251`（`frameLocked ? currentTime : messageTime`），messageTime 由各 renderable 写入                                                                                                                         |
| 散落阈值            | `obstacleConverters.ts:362-392`、`laneAndPathConverters.ts:545`、`TrafficControlShared.ts:75`、`TrafficSignalStopLines.ts:22`（重复定义）、`LeadVehicles.ts:34-35`、`FrontFourDRadar.ts:77`、`FoxgloveWebSocketPlayer/index.ts:91` |

## Goals / Non-Goals

**Goals:**

- 建立单一事实来源的业务时间元数据（eventTime / 来源 / 质量），消费方零成本获得判定结果。
- 一个统一取时 API 收敛所有"业务时间否则回退"的路径，消灭 epoch 0 与不一致 fallback。
- 阈值集中 + 时间域声明，使每条时间规则可审计。
- 修复已确认的五处行为缺陷。
- 先观测后收紧：统计先行，丢弃/容忍策略基于真实分布再决定。

**Non-Goals:**

- 不重命名 `receiveTime` / 不拆分播放器时间轴 API（110+ import 点，兼容代价远大于收益；用文档与类型注释收敛语义）。
- 不引入 `publishTime` 参与播放或时效逻辑。
- 不处理上游数据质量问题（track 跳变、近距杂波；README 10.4 已明确与时间问题分开归因）。
- 不实现真实网络断流监控（canonical clock 停住 ≠ 断连检测）。
- 不增加 `originstamp` 的消费、诊断或显示入口；继续保留现有备份兼容行为。
- 不改造 Legacy Info Overlay；其跨时钟域 delay/freshness 问题继续保留在 timeline 长期文档的问题清单中。
- 不在播放管线层按业务时间重排或丢弃消息；乱序仅进入统计与诊断，播放器顺序仍由 `receiveTime` 决定。3D 渲染层对 `stale` 质量、非 persistent topic 的显示抑制（D10）不改变消息在管线中的传播。
- 不将 `common_header.lidar_timestamp` 纳入取时来源（历史样例有接近 uint64 max 的坏值，需先校验，留作注册表的未来条目）。

## Decisions

### D1：元数据挂在 `MessageEvent` 可选字段，而非 WeakMap 或重命名字段

`MessageEvent` 增加单一可选字段：

```ts
type EventTimeSource =
  | "topic-override" // 注册表特例
  | "common_header.timestamp_sec"
  | "header.timestamp_sec"
  | "header.stamp" // 消息原生 stamp（未参与覆写）
  | "receive-time-fallback"; // 无业务时间时的回退
type EventTimeQuality =
  | "valid"
  | "missing"
  | "zero"
  | "malformed"
  | "future"
  | "stale"
  | "incompatible-domain";
type MessageTimeInfo = {
  eventTime: Time;
  eventTimeSource: EventTimeSource;
  eventTimeQuality: EventTimeQuality;
  eventTimeComparable?: boolean;
};
// MessageEvent 增加：timeInfo?: MessageTimeInfo
```

- 备选 A（三个平铺可选字段）：会出现"半填"状态（有 quality 无 eventTime），单一对象一次检查更安全。
- 备选 B（模块级 WeakMap 以 message 对象为键）：生命周期与事件脱钩、序列化/克隆丢失、难调试，否决。
- 备选 C（重命名 `receiveTime` → `timelineTime`）：破坏面过大且与上游 Foxglove 生态偏离，否决；改为在该字段 JSDoc 上明确"唯一播放时间轴"。
- “生产入口完整、公共类型可选”：4 个内置解码归一化入口、VelodynePlayer 直接生产事件与 UserScriptPlayer 派生输出 MUST 挂载完整 `timeInfo`；字段仅为外部扩展与历史测试构造器保持可选。统一 API 将缺失元数据视为 missing。
- 业务时间乱序不塞入 `EventTimeQuality`：它依赖同 topic 的历史与 seek 边界，不是单条消息可独立判断的固有质量。由 EventTimeStatsTracker 维护 `outOfOrderCount` 与最近异常摘要，避免在预加载/采样解码顺序中产生误判。
- `eventTimeComparable` 独立保存生产者时间轴与业务时间域的可比较结论。它对外保持可选以兼容历史事件，但内置生产者 MUST 填写；TFMessage / MarkerArray 等多时间消息共享该域结论并逐元素校验 stamp。顶层 `eventTimeQuality` 不能代表整包内所有元素，因此 `/tf` 不做基于内嵌 stamp 的整包显示抑制；converter 与 Renderer 原始 TF ingestion 都在元素进入 TransformTree 前把不可信 stamp 回退为该事件 `receiveTime`。

### D2：质量判定在归一化入口统一计算，比较基准为 `receiveTime`

在现有 4 个归一化调用点扩展：`normalizeMessageTimestampsInPlace` 保持字段翻译职责，新增同文件（或相邻模块）的业务时间候选提取与 `computeMessageTimeInfo(message, receiveTime, context)` 质量判定，由各调用点在构造 `MessageEvent` 时挂载 `timeInfo`。`context` 至少包含 player 当前时钟来源/可比较性；FoxgloveWebSocketPlayer 还传入处理本条消息前的 canonical clock 快照作为 `comparisonTime`。

VelodynePlayer 的顶层 `header.stamp` 与 `receiveTime` 来自同一次 `Date.now()` 采样，使用 generated 同域上下文计算。UserScriptPlayer 的输出可能改写业务时间字段，因此不复制输入 quality：它继承输入事件的时间域可比较结论，再针对脚本输出消息本身重新执行提取与质量判定；输入未提供域结论时保守按不可比较处理。

- 单一事实来源：消费方（renderable/converter/时钟）不各自判定，避免再次分裂。
- 文件回放中比较基准选 `receiveTime`（记录/播放时刻）；Bridge 已建立 canonical clock 时使用**更新前快照**，避免先推进后自证 valid 的循环；server clock 仅在已知同域时可比较。
- Bridge 走浏览器 wall-clock 且 topic 业务时间属于设备时钟域时，标记 `incompatible-domain`，不得计算 future/stale 或延迟分布；消息不丢弃，统一取时 API 回退 `receiveTime`。
- 首条本车定位是 canonical clock 的 bootstrap：先提取候选并只做 missing/zero/malformed 等结构检查，通过后建立 canonical；随后按现有行为以新 canonical 作为该事件最终 `receiveTime` 并完成 timeInfo。从第二条开始才相对更新前快照做 future/stale/前跳/回退判断。已有 canonical 时也先保留快照用于判定，接受推进后仍按现状取得最终 `receiveTime`，避免 P1 意外改变消息播放时间。
- 质量判定优先级：missing → zero → malformed → incompatible-domain → future → stale → valid，保证同一消息结论唯一且可测试。
- 提取优先级：topic 注册表覆盖 > `common_header.timestamp_sec` > `header.timestamp_sec` > 既有 `header.stamp` > 回退。比现状多认 `header.stamp` 为合法来源（现状：无 timestamp_sec 时 stamp 原样保留，但下游各自读取且不判质量）。
- 阈值默认值：future 容忍 500ms（与 SensorFrame 既有 future 容忍一致）、stale 容忍 5s（README 11.2 拟定值，覆盖 V2V 晚到 0.6–1.25s 的大余量）。
- 通用 future/stale 分类不作为 canonical 状态机的前置门。定位候选先完成 missing/zero/malformed/incompatible-domain 结构与时间域检查，再由 canonical 自己处理 bootstrap、回退、seek 与前跳；否则网络停顿会被 500ms future 规则误拒，超过 5s 的重播回退也会在 seek 逻辑前被判 stale。

### D3：统一取时 API 是唯一收敛点

新模块 `packages/suite-base/src/util/messageTime.ts`：

```ts
getEffectiveEventTimeNs(event: MessageEvent): bigint;   // valid→eventTime，否则→receiveTime
getEffectiveEventTime(event: MessageEvent): Time;
getEventTimeInfo(event: MessageEvent): MessageTimeInfo | undefined;
getEffectiveEmbeddedTime(event: MessageEvent, stamp: unknown): Time;
```

所有需要"有效业务时间"的位置改调它：`SceneExtension` 及各 renderable 的 messageTime 写入、converter 的 `stamp = header?.stamp ?? event.receiveTime` 模式、canonical clock 推进入口。注意 FoxgloveWebSocketPlayer 推进时钟用的是归一化返回值，改为仅在 quality=valid 时推进（等价于该 API 的 valid 分支，但时钟侧需要原始 quality 做前跳判断，故直接消费 timeInfo）。

### D4：阈值集中模块 `util/timePolicy.ts`，等值迁移 + 时间域声明

结构：按模块分组的常量 + 每条规则标注 `basis: "timelineTime" | "eventTime"`；topic 分类表（显式登记 + 名称/schema 规则）与周期感知 stale（默认关闭）。

- 第一批只做**等值搬迁**（不改数值），行为变化集中在明确列出的修复点，便于回归定位。
- 重复定义合并：`TRAILER_TIMEOUT_NS`（obstacleConverters 与 EgoVehicles 各一份）、`TRAFFIC_LIGHT_TIMEOUT_NS`（TrafficControlShared 导出与 TrafficSignalStopLines 本地各一份）。
- 周期感知 stale 公式：`threshold = max(默认下限, 观测间隔EWMA × 倍数)`，默认关闭；`low-rate`/`static`/`event` 分类的显式登记优先于自适应。

### D5：五处行为修复的具体取向

1. **零/缺失业务时间的 TF 回退**：PointClouds/LaserScans/VelodyneScans/Cameras/Images/标准 normalizer 的 `{sec:0,nsec:0}` fallback 与直接取 header.stamp，全部改为 `getEffectiveEventTimeNs(event)`。TopicMarkers 现状（固定 receiveTime）语义上等于"该类消息业务时间不参与 TF"，保持并加注释说明这是有意为之。
2. **SensorFrame 双时间 cache**：每个 source layer 与对象同时保留有效业务时间和 `receiveTimeNs`。业务时间只写入 Marker header，保证几何与业务数据对齐；对象 TTL、layer active/retire 与精确 DELETE 严格使用共享播放时间轴，不能让 lidar/radar/lod/fuod 的独立业务时钟相互淘汰。active 与 retire 共用普通 300ms、radar 500ms 的窗口，消除 300–500ms 矛盾区间；播放时间倒退时才重建该 source 的身份 cache。
3. **StopLines 未来检查**：补 `currentTime < receiveTime` 早退，与 TrafficLights 共用同一共享函数（合并重复常量）。
4. **Anchors/TollGates**：移除"派生对象 receiveTime 刷为 currentTime"；几何类按 persistent 分类豁免通用 stale；toll access 状态类加显式 max-age（默认 5s，timePolicy 可配）。
5. **canonical clock**：结构有效候选进入独立状态迁移。前进时计算 `unexpectedAdvance = eventAdvance - monotonicArrivalElapsed`，仅剩余前跳 > 5s（timePolicy `canonicalClock.forwardJumpToleranceNs`）时拒绝并限频告警；正常推进、回退重播或重连均可恢复并清除告警。

### D10：stale 业务时间的 3D 显示抑制（用户决策，2026-09-01）

`receiveTime - eventTime > staleToleranceNs`（默认 5s）且 topic 不属于 persistent 分类（static/event）的消息，在 3D 渲染中**不显示内容**，改为输出按 topic 限频（60s）的告警日志（含 topic、receiveTime、eventTime、差值）。理由：滞后超过 5s 的业务数据继续显示会误导诊断（画面呈现的是旧时刻的世界状态）；不显示比"回退 receiveTime 显示"更符合排障语义。

- 管线语义不变：消息仍在 MessagePipeline 正常传播，Plot / Raw Messages 等非 3D 面板不受影响；抑制只发生在 3D 渲染的消息入口。
- 门的位置：`Renderer.addMessageEvent`（面板 currentFrame 逐条路径）与 `Renderer.addMessageEventBatch`（allFrames cursor 批量路径）入口处统一判定，被抑制消息不进入订阅队列、不参与 frame_id 抓取。判定逻辑收敛为 `messageTime.ts` 的 `shouldSuppressStaleEvent(event)`（quality=stale 且 `!isTopicPersistent`）。
- 范围限定：仅抑制 `stale` 一种质量；missing/zero/malformed/future/incompatible-domain 维持统一回退取时并正常显示。`/tf_static` 等零 stamp 消息质量为 zero，天然不受影响。
- 告警双通道（2026-09-01 B 方案追加）：console 侧由 Renderer 输出按 topic 限频（60s）的 `log.warn`（含时间差）；界面侧由 `EventTimeStatsTracker` 以与 `MessageOrderTracker` 相同的模式把 warn 级 `PlayerAlert` 注入 `PlayerState.alerts`——条件为窗口（100 条）内被抑制消息 ≥10 条且占比 ≥20%，条件持续期间每次发布保持可见、消退或 seek 后消失。tracker 复用 `shouldSuppressStaleEvent` 同一判定，保证告警与抑制永远一致。
- 可回退：`timePolicy.eventTime.suppressStaleDisplay`（默认开启）整体关闭；阈值 `staleToleranceNs` 仍可单独调整。

### D6：planning fence 单轨化改造

`planningConverter` 输出策略从"每帧 DELETEALL + 300ms 缓存回填"改为：fence/icon/label 使用稳定 `namespace + id`（由 decision 对象标识派生）覆盖更新 + 显式 `lifetime: 300ms`；对象数量减少时发精确 DELETE 兜底。保留时长改以 `receiveTime` 计（Marker lifetime 本就以 `receiveTime + lifetime` 判过期，与 ThreeDee 既有机制天然一致），`header.stamp` 仅用于 TF 对齐。converter 内 `cachedObjectDecisionsByTopic` 随之删除。此改造独立成阶段（P4），回归面最大。

### D7：观测性落在 MessagePipeline

新增 `EventTimeStatsTracker`（与 `MessageOrderTracker` 同层）：按 topic 维护 100 条滑窗的 receiveTime 间隔均值/最大值、质量计数、有效 eventTime 的乱序计数/最近异常，以及仅针对可比较时间域的差值中位/最大值；`lastSeekTime` 变化时重置（复用 MessageOrderTracker 的 seek 信号）。invalid 与乱序使用独立限频时间，调试快照深复制，避免外部观察到后续突变。

结构化调试状态按 topic 暴露 `latestSample` 与 `aggregate`：前者包含 timelineTime/eventTime/source/quality/comparable/delta，后者包含 interval/qualityCounts/outOfOrderCount。console 只负责限频告警，结构化状态才是稳定的逐消息查询入口。Phase O2 只做数据面，不新增 UI 面板。

### D8：分阶段交付，每阶段可独立验收与回退

阶段划分见 Migration Plan。原则：基础设施零行为变化 → 观测 → 行为收敛（修复点逐个开关）→ 大改造（planning fence）→ 文档。行为修复尽量绑定 timePolicy 配置，出问题可单点回退值或关闭。

### D9：渲染帧协调独立于业务时间策略

消息时间语义决定“对象应使用哪个时间”，渲染帧协调决定“何时把队列提交到画面”。两者不合并为一个阈值：`timePolicy` 维护 stale/TTL/时间域规则，渲染器保留 RAF 合并与约 30 FPS 的调度边界。

- `currentFrame` 消息先入队，React effect 只置 `needsRender`，由 `queueAnimationFrame()` 合并重复请求。
- `#frameHandler` 在一次调用开始时固定 `currentTime`，先处理所有订阅队列，再执行每个 SceneExtension 的 `startFrame` 和最终 WebGL 绘制。
- 新消息、时间变化、allFrames 消费、配置/相机变化和 seek 都可置 `needsRender`；无变化时不做空转渲染。
- seek 是独立刷新信号，不能仅用 `currentTime` 数值是否变化判断是否需要重绘。
- 当前普通 3D 的 30 FPS 边界和 Image 模式差异属于现有调度兼容约束，不在本 change 中改成连续渲染。

## Risks / Trade-offs

- [零/坏 stamp 回退 receiveTime 改变现有画面位姿（原本 epoch 0 的对象出现在新位置）] → 属修复性变化；在真实 bag 上对照验证（P3 验收步骤），异常时可临时将对应 renderable 改回旧取值定位差异。
- [时间域注册错误把本可比较时间标成 incompatible-domain，或反之] → 注册表保守配置并由 P2 分布核对；incompatible-domain 不计算 future/stale，消息不丢弃且消费方回退 receiveTime。
- [首条定位时间本身异常但通过结构校验，仍可能建立错误 canonical clock] → bootstrap 不存在同域历史基准，无法可靠判定绝对 future/stale；保留告警与重连恢复路径，后续消息全部按更新前快照校验。
- [SensorFrame layer 窗口统一为 300ms 使部分 layer 比现状更早退役] → 现状两窗口本就矛盾（300–500ms 区间行为不可解释）；统一后行为可预测，且 radar 保持 500ms；阈值在 timePolicy 可调。
- [planningConverter 输出策略改造引入 Marker 残留或缺失回归] → 独立阶段 + 精确 DELETE 兜底 + 回放对照（有 decision→无 decision→超时 三序列）；失败可整段 revert。
- [`MessageEvent` 公共类型变更影响外部扩展] → 仅新增可选字段，编译层面向后兼容；测试构造器（MessageEventBuilder）补默认 timeInfo 保持向后兼容。
- [canonical clock 前跳拦截误伤正常网络停顿] → 以 `performance.now()` 的单调到达间隔扣除可解释前进量；只拦截剩余异常部分。真实设备突跳仍会先拒绝，时间自然追平、正常回退或重连后可恢复；阈值可配。
- [自适应 stale 误判（burst 静默）] → 默认关闭；启用时下限保护 + EWMA 平滑。
- [突发消息在单帧内批量处理导致中间状态不可见] → 这是有意的帧级合并；消息仍按 receiveTime 顺序逐条进入队列，最终画面只提交一次。需要逐消息观察时使用 Raw Messages/诊断统计，而非依赖 3D 每条消息一帧。
- [时间变化和消息变化分别触发重复绘制] → needsRender + RAF 单请求合并；增加突发消息、无变化空闲和同值 seek 的验收场景。
- [文件回放中 logTime 与业务 stamp 系统性偏差超过 5s 导致整包内容被抑制] → 该场景下数据本身不可信，抑制符合语义；若需临时恢复显示，关闭 `timePolicy.eventTime.suppressStaleDisplay` 或调大 `staleToleranceNs`；限频告警会明确提示正在抑制的 topic 与差值。
- [/tf 顶层提取为 missing，单个 `timeInfo` 无法代表所有 transform，若只依赖消息级抑制会让不可信内嵌 stamp 绕过质量门] → 不对整包 `/tf` 作伪精确的 stale 抑制；converter 与 Renderer 原始订阅路径逐 transform 校验，零值、畸形、future、stale 或跨域 stamp 在写入 TransformTree 前回退为事件 `receiveTime`，同包有效 transform 保留各自时间。

## Migration Plan

- **P1 基础设施（零行为变化）**：类型 + 提取/质量计算 + 时间域上下文 + 全部内置 producer 挂载 + `util/messageTime.ts` + `util/timePolicy.ts` 等值搬迁 + converter 转换链路传播 timeInfo。验收：定向 tsc + 轻量测试（提取优先级、结构异常、跨域、回退规则）；现有行为不变。
- **P2 观测性**：EventTimeStatsTracker + 业务时间乱序诊断 + 限频告警 + 明确的结构化调试状态；MessageOrderTracker 的播放时间轴职责不动。验收：真实 bag 回放查看统计合理性（含 dump/pnc 样例中 copmm ~1s 间隔、V2V 晚到分布）。
- **P3 行为收敛（逐修复点）**：TF 取时统一（D5.1）→ SensorFrame（D5.2）→ StopLines（D5.3）→ Anchors/TollGates（D5.4）→ canonical clock（D5.5）→ converter 缓存字段更名（`receiveTime`→`eventTimeNs`，纯语义清晰化）→ stale 显示抑制（D10，2026-09-01 追加）。每个修复点独立提交，可在 timePolicy 回退。
- **P4 planning fence 单轨化**（D6）。
- **P4 同步纳入渲染帧协调验收**（D9）：验证消息批量提交、统一 currentTime 快照、RAF 合并、30 FPS 边界、无变化不空转和同值 seek 强制刷新；不改变现有调度上限。
- **P5 文档同步**：`docs/features/timeline/` README 现状/目标合并、impl.md 新增、INDEX 更新，`bash scripts/check-feature-docs.sh timeline` 通过。
- 回滚策略：每阶段独立 commit；P3 各修复点可单独 revert；P1/P2 无行为面可安全保留。

## Open Questions

- toll access max-age 默认 5s 是否符合业务预期（README 10.2 标注"需单独确认"）——实现时与业务确认，仅改 timePolicy 值，不影响结构。
- future 容忍 500ms 是否覆盖所有**已确认同域**的雷达/相机时钟偏差——待 P2 统计数据确认后校准。
- `common_header.lidar_timestamp` 是否纳入取时注册表——待单位/时钟域/哨兵值校验结论，注册表机制已预留位。
