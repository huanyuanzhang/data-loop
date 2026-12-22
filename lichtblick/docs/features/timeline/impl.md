# 时间语义实现

> 总体说明见 [README.md](./README.md)。

## 数据流

四个解码归一化入口（Iterable、ROS1、Rosbridge、Foxglove WebSocket）在反序列化后计算 `MessageTimeInfo`。VelodynePlayer 直接创建事件：其顶层 header stamp 与 `receiveTime` 来自同一次 `Date.now()` 采样，按 generated 同域计算。UserScriptPlayer 创建派生事件：继承输入 `eventTimeComparable` 结论，但针对脚本输出消息重新提取和判定，避免脚本改写 stamp 后继续沿用输入 quality；输入缺少域结论时保守按不可比较处理。提取优先级是 topic 特例、`common_header.timestamp_sec`、`header.timestamp_sec`、`header.stamp`，否则回退播放时间。质量为 valid 时，`getEffectiveEventTime*()` 返回业务时间；其余质量返回 `receiveTime`。未经过内置 producer 的外部事件仍按公共类型兼容规则处理：缺失元数据时回退 `receiveTime`。

已知坑：`header.stamp` 有两种子秒字段名——ROS1 风格 `nsec` 与 ROS2 `builtin_interfaces/Time` 的 `nanosec`（DeepWay 的 radar/lidar/camera 传感器消息与 v2v 全系是后者）。三层防御：① `normalizeMessageTimestampsInPlace` 在 4 个入口为顶层 stamp **补写 `nsec` 字段并保留 `nanosec`**（最小改动，解码后结构不变；直读 `stamp.nsec` 与 `toNanoSec()` 的下游可用，双读漏斗优先取 `nsec`）；② 渲染侧各 `normalize*` 漏斗的 `normalizeTime()` 双字段兼容（覆盖 MarkerArray/TF 的**内嵌** header，顶层补写够不到的位置）；③ 播放器侧 `readTime()` 双字段兼容（质量提取，且防御绕过归一化的外部事件生产者）。生产代码中剩余的 8 处 `toNanoSec(header.stamp)` 直读全部位于已归一化对象上。

Foxglove WebSocket 对定位候选先只做单消息结构/时间域校验，再进入 `getCanonicalClockTransition()`：首条有效定位 bootstrap；小回退不推进；大回退触发 seek；向前时以 `performance.now()` 记录两次已接受候选的单调到达间隔，用“业务时间前进量 - 实际经过量”与 5 秒阈值比较。异常前跳拒绝并限频告警，后续正常推进或 seek 会清掉告警。不能先套用通用 500ms future / 5s stale 分类，否则网络间隔和重播回退都会在状态机之前被挡掉。

## 消息时间基准开关（2026-09-04）

`AppSetting.MESSAGE_TIME_BASIS` 存储 `business | receive`，由 `PlayerManager` 在创建数据源时透传。默认值为 `business`，旧配置和非法值都回退到该值。设置页与 AppBar 的 `MessageTimeBasisToggle` 共用 `useAppConfigurationValue`，由应用配置后端持久化并通过 change listener 双向同步，刷新页面不会丢失选择。

`PlayerManager` 同时保存当前成功打开的数据源参数及其实际使用的时间基准。设置变化且已有数据源时，会立即用新基准重建 Player：文件复用已取得的 `File` 对象，连接复用原参数，sample 直接重新初始化；这个内部重建不会重新请求文件句柄权限，也不会重复写入最近记录。`MessagePipelineProvider` 在 Player 替换后负责关闭旧实例并清理其状态。

`receive` 模式在所有内置离线 `IterablePlayer`、Foxglove WebSocket、Rosbridge 和 ROS1 实时入口执行同一策略：

- 文件播放器沿用容器记录索引生成的 `MessageEvent.receiveTime`；ebag 对应 Index Record 的 sec/nsec。
- 实时播放器在消息回调入口采样一次 `Date.now()`，同一事件的 `receiveTime`、`timeInfo.eventTime` 和顶层有效 `header.stamp` 使用该样本。
- `computeMessageTimeInfo()` 不提取 topic override、`common_header.timestamp_sec` 或原始 stamp，直接生成 `receive-time-fallback / missing / eventTimeComparable=false`。因此 `getEffectiveEventTime*()` 和 `getEffectiveEmbeddedTime()` 都回退 `receiveTime`，`shouldSuppressStaleEvent()` 不会触发 5 秒业务 stale 抑制。
- `normalizeMessageTimestampsInPlace()` 只把顶层 `header.stamp` 改为 `receiveTime`，原 stamp 首次保存到 `header.originstamp`；`common_header.timestamp_sec` 和 `common_header.stamp` 保留为原始诊断值。
- 实时播放器忽略 `/clock`、Foxglove TIME 帧和定位 canonical clock 对播放时钟的驱动，防止业务时间重新进入接收时间轴。

三个 `DeserializingIterableSource` 实例（前台播放、范围查询、BlockLoader 预加载）必须使用相同模式，否则 seek/backfill 或缓存命中后会出现时间语义不一致。Image Mode 初始化和后续更新均通过 `getEffectiveEventTimeNs()` 写入 renderable，不能再直接读取图片原始 stamp。

## 策略与观测性

`util/timePolicy.ts` 定义通用 stale、SensorFrame、LeadVehicle、交通信号、toll、planning fence 与 canonical 的时间基准和阈值，并提供 topic 分类及时间域可比较性。`EventTimeStatsTracker` 以最近 100 条消息为同一滑窗统计 receiveTime 间隔均值/最大值、同域 delta 中位数/最大值、质量分布和乱序；质量计数、乱序计数与最近乱序摘要都会在样本被淘汰时同步移除。seek 会重置统计，不影响消息顺序。invalid 与乱序各自限频，避免一种告警压住另一种。

时间域可比较性（`areTimeDomainsComparable`）只认 `file` / `canonical` / `generated` / `clock`（ROS `/clock`，与设备业务时间同域）；bridge 的 `server` 时钟与浏览器 `wall` 时钟都不参与 future/stale 比较——实时桥在未建立 canonical clock（无本车定位）时，消息按 `incompatible-domain` 处理，`comparisonTime` 不再回退到 server/wall 时钟，避免把设备业务时间与 PC 时钟相减误判 stale 后整片抑制非 persistent topic。

canonical clock 有过期判定（`timePolicy.canonicalClock.staleTimeoutNs`，默认 1s）：定位断流超过该窗口后 `#getCurrentTime()` 回退 server/wall clock，`timeInfo` 的 `clockSource` 与 `comparisonTime` 同步回退（不再用过期 canonical 比较），playhead 不再冻结；旧 canonical 值保留供下一条定位消息做恢复转移。

## stale 显示抑制（2026-09-01）

`receiveTime - eventTime > timePolicy.eventTime.staleToleranceNs`（5s）且 topic 非 persistent 分类（static/event 豁免）的消息，在 3D 中不显示：

- 判定函数：`util/messageTime.ts` 的 `shouldSuppressStaleEvent(event)`，受 `timePolicy.eventTime.suppressStaleDisplay`（默认开启）控制；仅作用于 `stale` 质量，其它质量继续走回退显示。
- 门的位置：`Renderer.addMessageEvent`（面板 currentFrame 逐条路径）与 `Renderer.addMessageEventBatch`（allFrames cursor 批量路径）入口统一拦截，被抑制消息不进入订阅队列、不参与 frame_id 抓取。schema converter 输出的事件已传播输入 `timeInfo`，转换后的消息同样受控。
- 告警（双通道）：① console——Renderer 模块级按 topic 60 秒限频的 `log.warn`，内容含 topic、`receiveTimeNs`、`eventTimeNs` 与差值；限频表是模块级单例，多个 3D 面板实例共享，不会按面板重复刷屏。② 界面——`EventTimeStatsTracker` 维护同一判定的按 topic 抑制窗口（100 条），被抑制消息 ≥10 条且占比 ≥20% 时产生 warn 级 `PlayerAlert`，经 MessagePipeline 注入 `PlayerState.alerts`（与 `MessageOrderTracker` 同模式），在应用告警面板可见；条件持续期间随每次 playerState 发布保持，消退或 seek 后消失。tracker 与 Renderer 复用 `shouldSuppressStaleEvent`，告警与抑制行为永远一致。
- 边界：消息在 MessagePipeline 正常传播，Plot / Raw Messages 等非 3D 面板不受影响。消息级抑制只依据顶层 `timeInfo`；`/tf` 顶层提取为 missing，不能用它代表包内所有 transform，因此不会整包抑制。TFMessage / FrameTransform(s) 改在 Renderer 原始订阅入口逐元素校验，零值、畸形、future、stale 或跨域 stamp 在进入 TransformTree 前回退该事件 `receiveTime`；同包有效 stamp 保留。其它带单一顶层业务时间的文件回放消息若 logTime 与业务 stamp 系统性偏差超过 5s，仍会整条抑制，此时可关闭开关或调大阈值恢复。

## 消费者审计

| 消费者                                                                                                              | 处理                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PointCloud、LaserScan、Velodyne、Camera、Image、Pose/PoseArray、Grid、Occupancy、Polygon、NN Occupancy、SceneEntity | `messageTime` 通过 `getEffectiveEventTimeNs()` 写入；播放时间仍保留在 `receiveTime`。                                                                                                                                                                                                                                                                                        |
| 自定义 Marker converters                                                                                            | 输出 Marker header 使用 `getEffectiveEventTime()`；planning fence 采用稳定 id、300ms lifetime 与精确 DELETE。PNC、radar、calibration、CameraInfo 不再直读未经验证的 header stamp。                                                                                                                                                                                           |
| TF / FrameTransform(s) / MarkerArray 多时间元素                                                                     | `getEffectiveEmbeddedTime()` 先要求已知同域，再逐元素兼容 nsec/nanosec、拒绝零/畸形/future/stale，失败回退该事件 receiveTime；覆盖 converter、Renderer 原始 TF ingestion 与 Marker handler，per-marker 结果贯通到 `RenderableMarker.userData.messageTime`（非 frame-lock TF 查询时刻）。`Markers.addMarkerArray`（内部派生 renderable 专用 API）按 producer-validated 直通。 |
| SensorFrame / LeadVehicle converter cache                                                                           | SensorFrame 的 layer 保留有效业务时间作为 Marker header，另保存 `receiveTimeNs` / `lastReceivedTimeNs`；对象 TTL、layer active/retire 与精确 DELETE 只使用播放轴，因此 lidar/radar/lod/fuod 的业务时钟偏差不会闪烁。LeadVehicle 同时保存 `eventTimeNs` 与 `receiveTimeNs`，TTL/未来检查只使用后者。                                                                          |
| FrontFourDRadar                                                                                                     | Marker stamp 由调用方经 `getEffectiveEventTime()` 计算；500ms 超时在 `timePolicy.frontRadar`（超时清空的合成消息用播放轴）。                                                                                                                                                                                                                                                 |
| TopicMarkers（topic 级）                                                                                            | 保持接收时间语义（代码内有注释说明是有意设计）；Marker 生命周期与通用 stale 仍由播放轴驱动；per-marker 业务时间见上行。                                                                                                                                                                                                                                                      |
| 静态初始化哨兵                                                                                                      | `0n` / `-1n` 仅用于未接收消息的对象，不代表动态业务时间。                                                                                                                                                                                                                                                                                                                    |

## 已知验证边界

定向 TypeScript 检查与 OpenSpec 校验覆盖代码一致性。2026-09-01 已用 `dump/pnc`（E2521 录制，95576 条）完成真实数据验证：阈值校准核对（copmm 1s 周期确认、`/psc/state_output` 据实测归入 low-rate、stale 抑制门 0 误杀、`/v2v/pnc/planning` 生产端毫秒/秒单位 bug 被质量门正确拦截），分布记录在 change 目录 `real-data-validation.md`（分析脚本 `real-data-analysis.ts` 可复跑）。剩余：含"决策清空"场景的 planning 回放画面对照需运行应用观察——本段数据每条 planning 都含决策，lifetime 到期路径未被数据覆盖。
