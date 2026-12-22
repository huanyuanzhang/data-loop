## Purpose

约束 3D 渲染与消息 converter 在取用时间时的行为一致性：非 frame-lock TF 的源时刻、通用过期、局部缓存 TTL 的时间基准，以及已确认缺陷（零时间 fallback、窗口不一致、未来检查缺失、派生对象绕过过期、planning fence 双轨生命周期）的收敛。

## ADDED Requirements

### Requirement: 非 frame-lock TF 源时刻统一

非 frame-lock 渲染物体的 TF 查询时刻 MUST 取自统一的有效业务时间规则（valid 时为 eventTime，否则为 receiveTime）。点云、LaserScan、Velodyne、CameraInfo、图像及 Foxglove 带 timestamp 的 renderable MUST NOT 以 epoch 0 或未经验证的消息时间字段查询 TF。

#### Scenario: 零时间点云

- **WHEN** 一条 `header.stamp` 为 `{sec:0, nsec:0}` 的 PointCloud2 在非 frame-lock 模式渲染
- **THEN** TF 查询时刻为该消息 `receiveTime`，不再出现因 epoch 0 引起的 `Missing transform` 或错位

#### Scenario: 静态占位值不参与查询

- **WHEN** 某静态 renderable（坐标系、URDF、Grid 等）的 messageTime 仍为初始化占位值（0 或 -1）
- **THEN** 该占位值不用于 TF 查询时间选择，静态对象按现有 frame 语义渲染

### Requirement: 通用过期仅使用播放时间轴

通用 topic 过期判定 MUST 仅比较 `currentTime` 与 renderable 的 `receiveTime`，MUST NOT 使用业务时间；豁免（参数、标定、`/robot_description`、CameraInfo 等 persistent topic）MUST 基于集中策略中的 topic 分类/规则，而非局部硬编码或运行时刷新手法。

#### Scenario: 派生对象不得绕过过期

- **WHEN** 交通锚点、收费站等派生 renderable 的输入长期不更新
- **THEN** 其显示与隐藏由 topic 分类与显式阈值决定，而非通过将自身 `receiveTime` 刷为 `currentTime` 绕过通用过期

#### Scenario: 状态类派生输入有上限

- **WHEN** 收费通行状态（toll access）类会随时间变化的输入超过集中策略配置的最大年龄（默认 5 秒）
- **THEN** 对应状态显示被移除；静态几何类派生对象（锚点、门架几何）按 persistent 分类不受通用过期影响

### Requirement: stale 业务时间显示抑制

当消息的 `eventTimeQuality` 为 `stale`（业务时间落后播放时间轴超过 stale 容忍阈值，默认 5s）且其 topic 不属于 persistent 分类（static/event）时，3D 渲染 MUST NOT 显示该消息内容：消息 MUST 在进入渲染订阅队列与 frame 抓取之前被跳过（覆盖面板 currentFrame 逐条路径与 allFrames cursor 批量路径），且 MUST 产生按 topic 限频的告警日志（包含 topic 与时间差信息）。persistent 分类的 topic MUST 豁免该抑制；`stale` 以外的质量（missing/zero/malformed/future/incompatible-domain）MUST 保持统一回退取时并正常显示。该抑制 MUST 受集中时间策略开关控制，可整体关闭；消息在播放管线中的传播 MUST NOT 受影响。

#### Scenario: stale 消息不显示

- **WHEN** 一条非 persistent topic 消息的业务时间落后其 `receiveTime` 超过 stale 容忍阈值（默认 5s）
- **THEN** 3D 画面不出现该消息的任何内容，console 输出包含 topic 与时间差的限频告警

#### Scenario: persistent topic 豁免

- **WHEN** 一条 static/event 分类的消息同样带有 `stale` 业务时间
- **THEN** 该消息仍按统一回退规则显示，不触发显示抑制

#### Scenario: 其它非 valid 质量不受影响

- **WHEN** 消息质量为 zero/future/malformed/missing/incompatible-domain
- **THEN** 该消息继续以回退的 `receiveTime` 取时并正常渲染，不产生显示抑制

#### Scenario: 抑制不影响管线传播

- **WHEN** 一条消息因 stale 被抑制 3D 显示
- **THEN** 该消息仍进入 MessagePipeline 并可被 Raw Messages / Plot 等非 3D 面板正常消费

#### Scenario: TFMessage 使用逐元素质量门

- **WHEN** `/tf` 顶层业务时间提取为 missing，但其 transforms 含有不同的有效与无效内嵌 stamp
- **THEN** Renderer 不以顶层质量整包抑制，而是在 TransformTree ingestion 前逐元素校验；无效元素回退该消息 `receiveTime`，有效元素保留自身 stamp

### Requirement: 局部缓存 TTL 时间基准统一

按时间保留/淘汰的局部缓存（SensorFrame 对象与 layer、障碍物决策缓存、预测前车、挂车历史、点云残影）MUST 通过集中策略声明其时间基准：默认 `timelineTime`；声明为 `eventTime` 域的规则仅在参与时间质量为 valid 时使用业务时间，否则回退 `timelineTime`。点云残影的"保留多久"继续使用 `receiveTime`，历史帧位姿对齐继续使用各自有效业务时间。

SensorFrame MUST 保留有效业务时间作为每个 source layer 的 Marker header 时间，同时将对象 TTL、layer active/retire 和精确 DELETE 一律按 `receiveTimeNs` 比较。不同 source 的业务时间偏差或乱序 MUST NOT 令另一个仍在播放轴内持续到达的 source 被删除。

LeadVehicle prediction、PSC 与 trailer cache MUST 同时保存 `receiveTimeNs` 与 `eventTimeNs`；prediction/trailer 的未来、排序与 TTL 判断 MUST 使用 `receiveTimeNs`，Marker/TF 与业务对齐 MAY 使用 `eventTimeNs`。字段名称 MUST 与实际时间语义一致。

#### Scenario: SensorFrame 坏业务时间不误删

- **WHEN** SensorFrame 消息的 `header.stamp` 质量为 zero/future/stale
- **THEN** 其对象 TTL、layer 退役与未来判断回退以 `receiveTime` 为基准，不因坏时间触发整批 Marker DELETE

#### Scenario: 四源业务时间偏差不闪烁

- **WHEN** `/perception/em/inner/obstacles` 的 lidar、radar、lod、fuod 在 300ms 内持续按播放时间轴到达，但任意两路有效业务时间相差超过 300ms
- **THEN** 四路 layer 均保持 active，converter MUST NOT 因业务时间差发送任一路的 Marker DELETE

#### Scenario: 预测前车超时保持播放时间轴

- **WHEN** 前车预测消息停止更新超过 500ms（以 `currentTime - receiveTime` 判定）
- **THEN** 前车模型被清空，与业务时间是否异常无关

### Requirement: SensorFrame layer 窗口一致

同一 source layer 的 active 判定窗口与 retire（精确 DELETE）窗口 MUST 使用同一播放时间轴阈值（普通 source 300ms、radar 500ms），MUST NOT 出现同一 layer 在一个阶段被视为有效、在另一阶段被视为应删除的区间。

#### Scenario: layer 处于 400ms 龄期

- **WHEN** 一个普通 source layer 距最近更新 400ms
- **THEN** 该 layer 既不参与 active 重绘，也已被 retire 流程发送精确 DELETE，两阶段状态一致

### Requirement: 交通类派生层的未来保护一致

红绿灯类派生层（独立灯态层与停车线颜色层）MUST 拒绝使用 `receiveTime > currentTime` 的输入；两层的未来处理 MUST 一致。

#### Scenario: 未来灯态输入

- **WHEN** 一条 traffic light 消息的 `receiveTime` 大于当前 `currentTime`（如反向 seek 后）
- **THEN** 独立灯态层与停车线颜色层均不使用该输入绘制灯态颜色

### Requirement: planning fence 生命周期单轨化

planning object decision（虚拟 fence、图标、fallback label）的保留时长（默认 300ms）MUST 以播放时间轴计时；其清除 MUST 通过稳定 `namespace + id` 的精确删除或显式 Marker lifetime 完成，MUST NOT 再依赖"每帧 DELETEALL + converter 内缓存回填"的双轨机制。业务时间仅用于 fence 的 TF 对齐。

#### Scenario: 决策短暂缺失期间 fence 保留

- **WHEN** 当前 planning 消息不含 object decision，且距上一条含决策消息不超过保留时长
- **THEN** fence / icon / fallback label 继续显示（由 Marker lifetime 或稳定 id 覆盖实现），无需下一条消息触发重画

#### Scenario: 超过保留时长后 fence 消失

- **WHEN** 距上一条含决策消息超过保留时长且无新决策
- **THEN** 对应 Marker 自行过期或被精确删除，画面不再显示该 fence，且不依赖后续消息的 DELETEALL

### Requirement: 渲染帧批量提交与时间快照一致

3D 渲染 MUST 将同一 `currentFrame` 批次内的消息先加入 topic/schema 队列，再在一次渲染提交中批量处理；单条消息到达 MUST NOT 强制对应单独一帧。一次 `startFrame` 到 `endFrame` 之间 MUST 使用同一个播放时间 `currentTime` 快照，所有队列处理、stale/TTL 判断、frame-lock TF 与 renderable 更新 MUST 基于该快照。

#### Scenario: Bridge 突发消息合并为一帧

- **WHEN** 多条 Bridge 消息在同一个渲染调度窗口内到达
- **THEN** 消息可以批量进入 Renderer，并最多触发一个待处理的 animation frame 请求；渲染时一次性处理该批次，不要求一条消息对应一帧

#### Scenario: 一帧内时间快照一致

- **WHEN** 一次 Renderer frame 开始处理多个 topic
- **THEN** 所有 topic 的 `startFrame`、stale/TTL、frame-lock TF 与对象更新都使用同一个 `currentTime`，不得在帧内重新读取不同时间

### Requirement: 渲染请求合并与帧频边界

Renderer MUST 合并同一浏览器刷新周期内的重复渲染请求；普通 3D 模式的实际渲染间隔 MUST 不低于集中渲染策略规定的约 30 FPS 边界，Image 模式 MAY 使用不同边界。没有消息、时间或状态变化时，系统 MUST NOT 仅为时间语义而持续重绘。

#### Scenario: 重复 RAF 请求合并

- **WHEN** 消息、配置和相机变化在同一浏览器帧内分别请求渲染
- **THEN** Renderer 只保留一个待执行的 RAF 请求，并在该请求中完成一次场景绘制

#### Scenario: 无变化不持续重绘

- **WHEN** Bridge 没有新消息、`currentTime` 未变化且相机/配置未变化
- **THEN** 3D 不因空闲轮询持续产生渲染帧

### Requirement: seek 强制刷新

发生 seek 时，Renderer MUST 清理或重建受影响的队列、未来状态和 allFrames cursor，并至少提交一次渲染；即使 seek 前后 `currentTime` 数值相同，只要 seek 信号发生也 MUST 刷新。

#### Scenario: 时间值不变的 seek

- **WHEN** 订阅变化触发 seek-backfill，但 seek 前后 `currentTime` 相同
- **THEN** Renderer 仍处理 seek 状态并提交至少一帧，不得因时间值未变化而跳过刷新

#### Scenario: 帧提交阶段统一过期判断

- **WHEN** 一帧中同时存在新消息、旧 renderable 和局部缓存
- **THEN** stale、Marker/Entity lifetime、SensorFrame TTL 等判断都在该帧的统一 `currentTime` 快照下完成，不在消息到达回调中提前删除
