---
status: in-progress
owner: team
source_paths:
  - packages/suite/src/index.ts
  - packages/suite-base/src/players/IterablePlayer/Mcap/
  - packages/suite-base/src/players/IterablePlayer/Ebag/
  - packages/suite-base/src/players/IterablePlayer/DeserializingIterableSource.ts
  - packages/suite-base/src/players/IterablePlayer/IterablePlayer.ts
  - packages/suite-base/src/players/IterablePlayer/BlockLoader.ts
  - packages/suite-base/src/players/FoxgloveWebSocketPlayer/index.ts
  - packages/suite-base/src/players/VelodynePlayer.ts
  - packages/suite-base/src/players/UserScriptPlayer/
  - packages/suite-base/src/players/normalizeMessageTimestamps.ts
  - packages/suite-base/src/util/{messageTime,timePolicy}.ts
  - packages/suite-base/src/{AppSetting.ts,components/PlayerManager.tsx,context/PlayerSelectionContext.ts}
  - packages/suite-base/src/components/AppSettingsDialog/
  - packages/suite-base/src/components/AppBar/MessageTimeBasisToggle.tsx
  - packages/suite-base/src/dataSources/
  - packages/suite-base/src/players/{Ros1Player.ts,RosbridgePlayer.ts}
  - packages/suite-base/src/components/MessagePipeline/EventTimeStatsTracker.ts
  - packages/suite-base/src/components/MessagePipeline/MessageOrderTracker.ts
  - packages/suite-base/src/components/PanelExtensionAdapter/renderState.ts
  - packages/suite-base/src/panels/ThreeDeeRender/
  - packages/suite-base/src/panels/Plot/
  - packages/suite-base/src/util/time.ts
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/messageConverters/{pncConverters,radarConverter,calibrationConverter,sensorParamsCameraInfoConverter,tfConverter}.ts
last_updated: 2026-09-10
---

# 时间轴、业务时间与 3D 时效性

> 用户帮助文档：[时间轴与业务时间](../../user-guide/playback-and-timeline/timeline.md)

本文记录 Lichtblick 从 MCAP、ebag、Foxglove Bridge 接收消息后，时间如何进入播放器、如何被转换，以及时间在 3D 中如何参与播放、坐标变换和过期判断。实现细节见 [impl.md](./impl.md)，产品取舍见 [design.md](./design.md)。

## 0. 实现状态（2026-09-01）

已落地 `MessageTimeInfo`、全部内置 producer 的时间质量标注（四个解码归一化入口、Velodyne 直接生产、UserScript 派生输出）、统一取时 API、集中 `timePolicy`、按 topic 的时间统计，以及主要 3D renderable / converter 的业务时间回退。播放仍唯一依赖 `receiveTime`；无效业务时间不会再让非 frame-lock TF 落到 epoch 0。自 2026-09-01 起，`stale` 业务时间（落后播放轴超过 5 秒）的非 persistent topic 消息在 3D 中不显示，改为限频告警（见 11.2）。

`originstamp` 与 Legacy Info Overlay 是本 change 的明确非目标：前者继续仅保存原始值，后者仍有独立的跨域展示逻辑，均未在这里改动。

真实数据验证（2026-09-01）：已用 `dump/pnc`（E2521 录制，2 分钟 / 38 topic / 95576 条）完成阈值校准核对——copmm 1s 周期确认、`/psc/state_output` 据实测改归 low-rate、V2V 晚到 0.6–1.25s 假设未复现（实测 27–68ms）、stale 抑制门全量 0 误杀；分布记录见 change 目录 `real-data-validation.md`。剩余待办：含"决策清空"场景的 planning 回放画面对照。

2026-09-04 增加全局“消息时间基准”设置，并在首页顶部版本信息后提供同步 Switch。默认“业务时间”保持原行为；“落盘 / 到达时间”模式下，文件使用记录索引时间，实时连接使用客户端实际收包时间。该模式不读取 `common_header.timestamp_sec` 参与质量判定，顶层有效 `header.stamp` 统一改为 `receiveTime`，TF、3D 和 stale 判断因而落在同一时间轴；原始业务字段仍保留供 Raw Messages 排查。配置持久化到本地环境，设置页与顶部栏双向同步。自 2026-09-07 起，切换会复用当前文件或连接参数立即重建 Player，无需刷新页面或手动重连。

## 阅读导览

- 首次了解时间系统：先读“核心结论”“名词”和“总体数据流”。
- 排查消息为何尚未出现或已经消失：读“3D 消息进入与队列处理”“通用过期”和“局部时间规则”。
- 排查 TF 错位或 `Missing transform`：读“业务时间与坐标变换”和“业务时间 fallback”。
- 评估后续治理：读“当前问题清单”和“尚未实现的目标模型”。

## 核心结论

1. `receiveTime` 与 `currentTime` 构成**播放时间轴**，负责播放、排序、seek、`allFrames` 消费和通用 stale。
2. `header.stamp` 与 3D 中的 `messageTime` 表达**业务/测量时间**，主要用于非 frame-lock 的 TF 查询和少数业务缓存。
3. 播放时间与业务时间可能来自不同设备或时钟域；未经验证直接相减，结果可能没有物理意义。
4. 归一化现在产生 `MessageTimeInfo`，统一区分 missing、zero、malformed、incompatible-domain、future、stale 与 valid；无效业务时间使用播放时间作为消费 fallback。
5. 通用 stale、SensorFrame、LeadVehicle、交通信号与 canonical clock 的阈值已登记在 `timePolicy`，并明确比较的时间基准。
6. 仿真数据业务时间不可靠时，可切换到“落盘 / 到达时间”；此时业务字段仅作为原始诊断数据，不参与播放、TF、渲染或 5 秒 stale 判定。

## 1. 名词

当前消息对象为 `MessageEvent`，与本议题有关的字段如下：

| 名词                  | 当前字段              | 用途                                      | 需要注意的事实                                            |
| --------------------- | --------------------- | ----------------------------------------- | --------------------------------------------------------- |
| 播放时间 / 时间轴时间 | `receiveTime`         | 播放、seek、排序、通用过期判断            | 名字容易误解；它不总是浏览器实际收包时间                  |
| 当前播放位置          | `currentTime`         | 表示播放器或渲染器“现在走到哪里”          | 与 `receiveTime` 必须处于同一时间轴才能比较               |
| 业务时间 / 测量时间   | 通常是 `header.stamp` | 用于按数据产生时刻查询 TF、可作为图表横轴 | 有些 DeepWay 消息原始字段是 `common_header.timestamp_sec` |
| 原始业务时间          | `originstamp`         | 归一化前原有的 `header.stamp`             | 当前只保存，生产代码未消费                                |
| 发布时间              | `publishTime`         | 来源格式可提供的发布元数据                | 当前不参与本议题的播放、3D 或时效性逻辑                   |

本文后续不讨论 `publishTime`。

## 2. 总体数据流

交互式架构图见 [time-dataflow.html](./assets/time-dataflow.html)；其可追溯的 Archify 源文件为 [time-dataflow.json](./assets/time-dataflow.json)。图中以实线区分播放时间轴与业务时间的消费路径，虚线与注记保留时效性边界。

```text
MCAP / ebag / Foxglove Bridge
            |
            v
为 MessageEvent 指定 receiveTime（播放时间轴）
            |
            v
反序列化消息字节为对象
            |
            v
按全局设置归一化：业务 timestamp_sec 或 receiveTime 写入 header.stamp
            |
            +------------------------------+
            |                              |
            v                              v
播放器推进 currentTime                 3D 保存 messageTime
            |                              |
            v                              v
排序、seek、通用过期、allFrames       非 frame-lock 时按业务时间查 TF
```

`receiveTime` 和 `currentTime` 是同一条**播放时间轴**上的时间；通用时效性只应比较这一对。`header.stamp` 是消息的**业务时间**，它适合表达数据发生时刻，但必须先确认与 TF 时间轴处于同一时钟域。

## 3. 播放时间从哪里来

### MCAP

MCAP 的 `logTime` 被写入 `MessageEvent.receiveTime`。因此它决定：

- 回放文件的起止范围；
- IterablePlayer 的游标、seek、播放速度与消息排序；
- 3D `allFrames` 何时把消息交给 renderable；
- 3D 的通用 topic 时效性。

MCAP 的 `publishTime` 会一并保留，但当前没有生产消费者。Indexed MCAP 会对“chunk 起止时间都为零”的 chunk 报警，并只将其排除出范围计算；消息迭代并没有统一丢弃零或异常 `logTime`。Unindexed MCAP 则直接用所有消息的 `logTime` 计算范围。

### ebag

ebag 使用 Index Record 的 `sec/nsec` 作为每条消息的播放时间。当前实现把同一时间同时写进 `receiveTime` 和 `publishTime`，所以 ebag 中并没有独立的发布与接收时刻语义。

- 本地 eager 模式：完整读取 index，再从 index 计算起止时间。
- 远程 lazy 模式：打开时先用 ChunkInfo 的范围作为近似值；真正读取某个 chunk 时，才按需加载该 chunk 的 Index Record。读取一个 chunk 不会得到全文件的完整消息 index，起止范围也仍保持为 ChunkInfo 提供的近似值。

需要注意：ChunkInfo 的 packed-time 解码当前取低 32 位秒数，格式说明中秒数应为低 33 位。这是远期边界兼容风险；实际消息播放主要仍依赖 Index Record。

### Foxglove Bridge

Bridge 的 `receiveTime` 不是协议消息自带时间戳，而是收到消息时调用播放器的 `getCurrentTime()`：

1. 若已建立 canonical clock，使用该时钟；
2. 否则若服务端发布 `time` 事件，使用服务端时钟；
3. 否则在连接存在时使用浏览器 `Date.now()`。

canonical clock 只由被识别为**本车定位**的消息推进：`common_header.module_name === "localization"`、`common_header.common_frame_id === "imu_ins"`，或含 `local_localize_result`。`/v2v/localization/output` 被明确排除，避免其他车辆的定位时间改变本车全局时间轴。

```text
Bridge 消息到达
  -> 解码
  -> 若是本车定位且有业务时间：更新 canonical clock
  -> receiveTime = 当前 canonical / server / wall clock
  -> 分发给面板
```

#### canonical clock 是什么

canonical clock 是 Bridge 实时模式中的**唯一可信播放时钟**。它决定播放器的全局“现在”（`currentTime`），并间接决定 Bridge 消息写入的 `receiveTime`。

实时消息可能来自定位、雷达、相机、感知和 V2V；各自的业务时间可能存在固定延迟、乱序或不同设备时钟。若每条消息都用自己的业务时间推进全局 `currentTime`，时间轴会在不同 topic 间来回跳动，继而造成 3D 闪烁、错误过期或错误 seek。

当前规则是只相信本车定位消息的业务时间：

```text
定位业务时间 = 10.0s
  -> canonical clock = 10.0s

随后到达的雷达业务时间 = 9.7s
  -> 不把全局时间拉回 9.7s
  -> 消息 receiveTime 仍取当前 canonical clock = 10.0s
  -> 雷达自己的业务时间仍保留在 header.stamp

随后到达的 V2V 业务时间 = 8.9s
  -> 同样不改变 canonical clock
```

因此，canonical clock 解决的是“全局播放时间该听谁的”；它不等于所有消息的业务时间，也不会替代各 topic 的 `header.stamp`。`/v2v/localization/output` 被显式排除，避免其他车辆的定位时钟影响本车时间轴。

定位业务时间先做结构校验，再进入独立的 canonical 状态迁移：回退不足 1 秒被忽略；回退达到 1 秒视为重播，清空当前帧缓存并增加 seek 计数。前进方向会先扣除两次已接受定位之间的单调到达耗时，剩余无法由正常网络间隔解释的前跳超过 5 秒才拒绝并告警。这样既拦截设备时钟突跳，也不会因为一次超过 500ms 的正常网络停顿把 canonical 永久冻结；后续候选恢复正常后告警自动清除。

canonical clock 一旦建立，会在定位断流超过 `timePolicy.canonicalClock.staleTimeoutNs`（默认 1 秒）后被视为“过期”：`getCurrentTime()` 不再返回最后一次定位推进到的值，而是回退到 server / wall clock 推进播放时间轴，避免 playhead 冻结；`timeInfo` 的时钟来源与比较基准也同步回退，不再拿过期的 canonical 值参与 future/stale 判定。过期期间 canonical 旧值仍被保留，待下一条定位消息到达时用它计算恢复转移（前跳/回退），恢复后重新成为唯一可信时钟。

## 4. 业务时间如何归一化

MCAP、ebag 的消息在 `DeserializingIterableSource` 解码后，Bridge 的消息在 WebSocket 回调中解码后，都会调用 `normalizeMessageTimestampsInPlace()`。

它当前只做下面的字段适配：

```text
common_header.timestamp_sec 存在且 > 0
  -> 转为 { sec, nsec }
  -> 写入 header.stamp 和 common_header.stamp

否则 header.timestamp_sec 存在且 > 0
  -> 转为 { sec, nsec }
  -> 写入 header.stamp

否则
  -> 不做时间归一化
```

如果原先已有 `header.stamp`，会先复制到 `header.originstamp`，再以归一化后的业务时间覆写 `header.stamp`。这样做的目的，是让只认识 ROS 风格 `header.stamp` 的通用 3D、TF 和 converter 能够读取 DeepWay 消息的业务时间。

当消息只有 `common_header.timestamp_sec`、没有 `header` 对象时，归一化还会先补建一个标准的 `message.header = {}`，再写入 `header.stamp`。这不是补齐所有 ROS header 字段，而是提供通用 renderable 可读取的最小时间字段。

### “局部归一化”是什么意思

它只是有限的字段翻译，并没有解决所有 topic 的时间问题：

- 只支持两种 `timestamp_sec` 路径；
- 不按 topic/schema 建立时间字段规则；
- 不验证单位是否为秒；
- 不验证时间是否过期、未来、乱序或跨时钟域；
- 缺失时间时不提供统一 fallback。

当前没有读取 `common_header.lidar_timestamp`。这避免了把未经确认的字段误用于对齐，但也意味着以后若增加该字段，必须先校验单位、时钟域和哨兵值：历史样例中 LOD / FUOD 的该字段出现过接近 `uint64 max` 的坏值，不能直接当作“很远的未来时间”。

因此，某些 topic 根本不会获得正确的 `header.stamp`；而另一些 topic 若携带错误的 `timestamp_sec`，会把错误值扩散到 TF 和 3D 逻辑。

## 5. 播放器与 MessagePipeline

播放器使用 `receiveTime` 驱动回放。`currentTime` 表示当前播放到的时刻；文件播放器通常随播放速度推进，Bridge 则由上一节的时钟来源决定。

### 文件播放器的时间边界

`IterablePlayer` 从数据源获得 `startTime` 与 `endTime`，并把它们作为文件回放的合法范围：用户 seek、`playUntil()` 和内部读取窗口都会被限制在 `[startTime, endTime]`；播放走到 `endTime` 后自动停止。

首次加载时，若没有用户显式指定 seek 目标，播放器会先 seek 到 `startTime + 99ms`（仍会钳制在范围内），给订阅者准备少量初始消息。这是**首次启动的预读偏移**，不是每一次普通 seek 都会额外偏移 99ms；普通 seek 使用用户请求的时间，只做范围钳制。

MessagePipeline 中的 `MessageOrderTracker` 只做诊断：

- 当消息 `receiveTime` 与 `currentTime` 相差超过 1 秒时，延迟 1 秒后写 console warning；
- 当后到消息的 `receiveTime` 小于上一条处理消息时，产生 `Data went back in time` warning；
- 当 `lastSeekTime` 改变时，认为这是正常 seek，并重置跟踪状态。

这里的 `receiveTime ↔ currentTime` 比较只回答“播放器时间轴是否同步/是否乱序”，**不能**回答消息自身业务时间是否可信。它不会读取或比较 `common_header.timestamp_sec`，也不会丢弃、重排、修正或降级异常消息。因此当前的“延迟、未来、乱序”主要是**被记录**，而不是在此处统一处理。

## 6. 3D 消息进入与队列处理

### `allFrames` 是什么

`allFrames` 不是一张 3D 画面，也不是“所有 topic 的最后一帧”。它是 `PanelExtensionAdapter` 从播放器已经成功加载的预加载 cache blocks 中，为面板声明 `preload: true` 的订阅构建的、按 `receiveTime` 排序的**预加载历史消息列表**。3D 面板会消费这份列表，但列表不是由 3D Renderer 自己保存的。

`allFrames` 只代表当前可用的预加载历史，不保证一定覆盖文件的完整时间范围。IterablePlayer 的预加载缓存有容量上限；缓存满后会停止继续加载并产生 `cache-full` 告警，此时 `allFrames` 只包含已经加载成功的部分。实时 Bridge 通常也没有文件播放器这种完整的预加载历史。

例如某 topic 在回放中依次收到：

```text
第 1 秒：添加 Marker
第 2 秒：更新 Marker 位置
第 3 秒：删除 Marker
```

对应的 `allFrames` 是：

```text
[第 1 秒的添加消息, 第 2 秒的更新消息, 第 3 秒的删除消息]
```

当 `currentTime = 2.5 秒`，3D 只会依次处理前两条消息；第 3 秒的删除消息仍属于未来。这样 Marker 在 2.5 秒时仍能正确显示在更新后的位置。

正常向前播放时，它相当于 3D 的“按播放时间排序的事件日志”。向过去 seek 时，当前优化路径不会从头重放目标时刻之前的全部 `allFrames`：Renderer 会用二分查找把读取游标直接定位到最后一条 `receiveTime <= currentTime` 的消息，删除目标时刻之后的 TF，并清空 renderable；随后 renderable 主要由播放器的 seek backfill / `currentFrame` 重建，目标时刻之后的新消息再继续从 `allFrames` 读取。

### 何时把消息交给 3D

3D Renderer 的预加载消息 `allFrames` 按 `receiveTime` 排序。只要：

```text
message.receiveTime <= currentTime
```

消息才会交给 3D 扩展处理。回退 seek 时，Renderer 会清除当前时间之后的 transform、把 `allFrames` 游标直接定位到目标时刻，并丢弃 renderable；renderable 随后主要由 seek backfill / `currentFrame` 重建，避免保留“未来画面”。

这说明：`receiveTime` 决定消息能否进入当前画面；业务时间不直接决定播放顺序。

### 同一渲染帧内如何处理多条消息：`filterQueue`

当一批消息已经满足 `receiveTime <= currentTime` 时，Renderer 会把该订阅的消息队列交给对应 handler。它的默认行为是**不丢消息**：未声明 `filterQueue` 的订阅会逐条处理整个队列。只有订阅显式提供 `filterQueue` 时，才由该函数决定保留哪些消息。

最常见的过滤策略是 `onlyLastByTopicMessage`：同一个 topic 在本渲染帧内只保留最后一条，适用于 Pose、Grid、URDF 等只关心最终状态的对象。但这不是全局默认，也不是 `allFrames` 的定义：`allFrames` 决定回放到当前时刻前有哪些历史消息可供读取；`filterQueue` 决定某一轮渲染实际交给某个 renderable 的消息子集。

有些类型需要其他策略：图片会保留视频帧序列；点云、LaserScan 与 Velodyne 在开启 `decayTime` 时保留同一帧内的全部消息，以便建立历史残影；未开启时则按 topic 只处理最新一条。故排查“消息为何没画出来”时，需要同时看 `allFrames`、订阅的 `filterQueue` 和 renderable 自身的缓存规则。

## 7. 3D 通用过期

3D 每帧都会检查普通 topic 的最后一份 renderable：

```text
currentTime - renderable.receiveTime > 1 秒
  -> 隐藏该 topic
```

这叫“3D 通用过期”。它解决的是 topic 断流后的假象：如果最后一帧一直留在屏幕上，用户会误以为数据仍然更新。

以下 topic/schema 属于静态信息，不适用 1 秒隐藏规则：

- 参数、配置、标定相关 topic；
- `/robot_description`；
- `camera_info` 和已知相机标定 schema。

通用过期使用 `receiveTime` 而不使用业务时间，因为它问的是：

> 在播放时间已经走到现在的情况下，这个 topic 多久没有送来新一条消息？

如果 Bridge 的 canonical clock 因定位断流而超过 `staleTimeoutNs` 未更新，`currentTime` 会回退到 server / wall clock 继续前进，通用过期照常增长；这避免了播放时钟永久冻结，但也不等同于真实世界网络断流监控。

## 8. 业务时间与 3D 坐标变换

每个 3D renderable 同时保存：

```text
receiveTime  = 该消息在播放时间轴的位置
messageTime  = 从消息字段提取的业务时间，常为 header.stamp
```

渲染物体时，坐标变换需要知道“应查询哪个时刻的 TF”。此处由 `frameLocked` 决定：

| 模式                         | 查 TF 的源时刻 | 直观含义                             |
| ---------------------------- | -------------- | ------------------------------------ |
| `frameLocked = true`（默认） | `currentTime`  | 物体跟随当前坐标系/车辆运动          |
| `frameLocked = false`        | `messageTime`  | 物体固定在消息产生那个时刻的空间位置 |

`frameLocked` 的作用不是决定消息何时出现、是否过期或是否更新；这些仍由 `receiveTime` 和 `currentTime` 控制。它只决定**渲染物体时，向 TF 查询源坐标系变换要使用哪一个时刻**。

### 非 frame-lock 是什么

假设障碍物在业务时间 `10.0s` 产生，但当前播放已经到 `10.3s`：

- frame-lock：查询 `10.3s` 的坐标变换；
- 非 frame-lock：查询 `10.0s` 的坐标变换。

### frame-lock 的视觉作用与使用场景

假设车辆在 10.0 秒到 10.3 秒之间继续向前开了 3 米，障碍物消息是在 10.0 秒产生的：

| 模式          | TF 查询时刻      | 画面上的效果                         | 常见用途                                          |
| ------------- | ---------------- | ------------------------------------ | ------------------------------------------------- |
| frame-lock    | 当前 `10.3s`     | 障碍物随着当前车辆/坐标系一起移动    | 车辆坐标系内的 HUD 式显示、需要跟随当前视角的对象 |
| 非 frame-lock | 消息时刻 `10.0s` | 障碍物保持在传感器观测当时的世界位置 | 历史感知结果、地图坐标系中的测量结果、回放对齐    |

非 frame-lock 适合表达“传感器在当时观测到了什么位置”。但它依赖业务时间和 TF 时间同域且正确；没有业务时间、业务时间为 0、未来、过期或与 TF 使用不同设备时钟时，可能出现错位或 `Missing transform`。因此业务时间被判为无效时，非 frame-lock 应回退到明确策略（通常是 `receiveTime`），并给出诊断，而不能继续拿错误 `header.stamp` 查 TF。

不同 renderable 对缺失业务时间的 fallback 并不统一：例如一些 PointCloud 路径会回退 epoch 0，而 LeadVehicle 会回退 `event.receiveTime`。这是当前需要收敛的行为差异。

## 9. 局部的未来、延迟和过期规则

除通用过期外，部分业务实现还会自行维护缓存、残影和 TTL。下面先解释几个最容易混淆的机制；所有已确认阈值及其时间基准统一汇总在“未来与过期规则清单”，避免把局部常量误解为全局策略。

### PointCloud / LaserScan / Velodyne 的 `decayTime` 历史

`decayTime` 是这三类点状数据的图层设置，单位为秒。它控制的不是 topic 是否 stale，而是“过去收到的几帧几何是否继续同时画在屏幕上”：

```text
decayTime = 0
  -> 通常只保留每个 topic 的最新一帧点/scan

decayTime > 0
  -> 每条点云、LaserScan 或 Velodyne 消息都创建一份历史几何
  -> 在 currentTime - entry.receiveTime 的窗口内叠加显示
```

这些历史几何保存在 `RenderObjectHistory`，是 renderable 已经创建出的对象缓存，**不是** `allFrames` 的替代品：`allFrames` 仍负责按照播放时间把原始消息送入 3D；`RenderObjectHistory` 只负责一条消息已经被处理后，过去的几何还能显示多久。

每帧更新时，历史项满足 `entry.receiveTime < currentTime - decayTime` 会被从缓存移除并 `dispose`；代码至少保留最新一项，避免没有新消息时整个对象立刻消失。因此残影的“新鲜度”明确使用播放时间轴。另一方面，每项仍保存自己的 `messageTime`，更新位姿时把它作为源时间传给 TF 查询；不同历史帧可以按各自业务时刻对齐坐标。这正是当前一个明确的混合基准：**保留多久看 `receiveTime`，放在哪里看 `messageTime`**。

启用 `decayTime` 还会改变同一渲染帧的队列行为：PointCloud、LaserScan、Velodyne 的 `filterQueue` 会保留各 topic 的全部已到达消息，避免中间帧在建立残影前被合并掉；关闭时才只保留各 topic 的最后一条。业务时间为零、未来或与 TF 时钟域不兼容时，残影的淘汰仍可能正常，但相应历史帧的 TF 位姿仍可能错位或缺失。

### Marker / Entity lifetime 是什么

`lifetime` 不是 Lichtblick 的全局超时配置，而是消息发布方随某个可视化对象发送的**显示持续时间**（duration）：

```text
lifetime = { sec: 0, nsec: 0 }
  -> 永不过期；等待后续更新或显式 DELETE 删除

lifetime = { sec: 2, nsec: 0 }
  -> 从该对象消息的 receiveTime 起显示 2 秒
  -> currentTime > receiveTime + lifetime 时删除
```

它存在于两类标准可视化消息中：

| 对象   | 消息字段来源                             | 本项目接收/处理位置                                                                                                 |
| ------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Marker | ROS `visualization_msgs/Marker.lifetime` | 类型在 `panels/ThreeDeeRender/ros.ts`；创建/更新时写入 `expiresIn`；由 `renderables/TopicMarkers.ts` 删除           |
| Entity | Foxglove `foxglove.SceneEntity.lifetime` | `@foxglove/schemas` 的 `SceneEntity`；各 primitive 在更新时计算 `expiresAt`；由 `renderables/TopicEntities.ts` 删除 |

Marker 和 Entity 都以 `receiveTime + lifetime` 判过期，不使用 `header.stamp`。因此它们表达的是“该可视化指令在播放时间轴中有效多久”，不是“业务数据产生多久以前”。

这与 3D 通用过期不同：

- `lifetime`：发布方为**单个 Marker/Entity**指定的生命周期；
- 3D 通用过期：Lichtblick 检测**整个 topic**超过 1 秒没有新消息后隐藏最后画面。

相关的 Planning fence 300ms 保留问题见文末的[待确认：Planning fence 的 300ms 保留应否迁移为 Marker lifetime](#planning-fence-lifetime-todo)。

### SensorFrame 的特殊风险

`SensorFrame converter` 的输入是 `perception_em_msgs.msg.SensorFrameMessage`，输出是 `visualization_msgs.msg.MarkerArray`。入口在 `messageConverters/obstacleConverters.ts` 的 `sensorFrameMessageConverter`。

它不是简单地把当前消息逐个转成 Marker，而是维护按传感器来源划分的显示缓存：

```text
SensorFrameMessage
  -> 合并 frame.detected_objects / tracked_objects / objects
  -> 从 sensor_id 或 frame.sensor_info.frame_id 判断 source
     （lidar / radar / lod / fuod / generic）
  -> 以 topic + source 缓存本次 layer 与其中对象
  -> 从缓存找出仍有效的 layer / 对象
  -> 生成 box、edge、label 等 Marker
  -> 对消失或退役的稳定 namespace + id 发送精确 DELETE
```

它不会每帧 `DELETEALL`。不同 source 使用不同 namespace，例如 `lidar/box`、`lidar/label`、`radar/edge`；雷达还维护 slot，尽量让同一目标连续使用同一个 Marker ID。这样一条 lidar 更新不会覆盖仍在显示窗口内的 radar layer。

当前缓存将 Marker 的业务时间与保活时间分离：Marker header 仍使用有效业务时间；缓存和删除使用共同的播放时间轴 `receiveTime`。这样四个来源的时间偏差不会相互淘汰。

当前缓存的时间规则如下：

| 对象                                         | 时间规则                                                                                     |
| -------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 单个缓存对象                                 | 按 `receiveTime` 最后出现后超过 500ms，从 source cache 中移除，并在下一次转换时发精确 DELETE |
| source layer（lidar / lod / fuod / generic） | 相对当前消息的 `receiveTime` 超过 300ms，发精确 DELETE                                       |
| radar source layer                           | 相对当前消息的 `receiveTime` 超过 500ms，发精确 DELETE                                       |
| 播放时间倒退的 layer                         | 暂不参与该较早时刻的显示；不因业务时间 future 而退役                                         |

`getEffectiveEventTime(event)` 只用于 `Marker.header.stamp`，以保持几何对应业务数据的时刻。layer 与对象另存 `toNanoSec(event.receiveTime)`；后续 active、TTL 和 retire 都比较这一播放轴时间。若播放时间倒退，仅在同一 source 的缓存中开启新 epoch；不同 source 的业务时间偏差、乱序或 future 值不会触发跨来源 `DELETE`。

#### SensorFrame 的 active 与 retire 窗口

active 与 retire 现在共用 `timePolicy.sensorFrame`：普通 layer 为 300ms，radar layer 为 500ms。两阶段都使用 `receiveTime`，不再存在普通 layer 在 300–500ms 区间同时被视为 active 和应删除的矛盾，也不会因四源业务时间偏差闪烁。

### LeadVehicle 的特殊处理

LeadVehicle 是独立的 3D renderable，不是普通 Marker converter。它同时订阅三类消息：

| 消息                     | 用途                         | 为什么需要它                                                     |
| ------------------------ | ---------------------------- | ---------------------------------------------------------------- |
| `PredictionLeadVehicles` | 候选前车、车身位置和预测轨迹 | 决定要画哪辆前车、车头和轨迹在哪里                               |
| `PlatoonState`（PSC）    | `self_state.vehicle_pos`     | 指明车队中当前自车的位置，从而从 prediction 数组中选出对应的前车 |
| V2V `TrailerDetection`   | 挂车转角和有效性             | 用前车挂车的实时角度补全牵引车后的挂车姿态                       |

其绘制流程是：先缓存 PSC 与 V2V trailer；收到 prediction 后，根据最近 PSC 选出当前前车，再从缓存中找时间匹配的 trailer，最后用 prediction 的业务时间作为 Marker 的 `header.stamp` 来画车体、label、挂车和预测轨迹。把发布动作推迟到 `startFrame()`，是为了让同一渲染帧内先到或后到的 PSC / trailer 都有机会进入缓存，避免 schema handler 的调用顺序改变最终画面。

#### Prediction 为什么按 `receiveTime` 做 500ms 超时

Prediction 同时保留两种时间：

```text
messageTime = 有效的 header.stamp；缺失或零时间时回退 event.receiveTime
receiveTime = event.receiveTime
```

- `messageTime` 用于 Marker 的业务时间、位置/TF 对齐；
- `receiveTime` 用于显示缓存的新鲜度：`currentTime - prediction.receiveTime > 500ms` 时清空前车模型。

原因是前车模型是动态状态：prediction 停止更新后，继续显示最后一个前车位置会误导观察者。因此超时必须相对播放器时间轴判断，而不能因业务时间异常让旧模型一直存在。反向 seek 时，如果缓存 prediction 的 `receiveTime` 仍在当前播放时刻之后，说明缓存内容属于“未来”；此时先清空显示，并等待播放追上该 prediction 或接收到 seek backfill 的更早消息，避免把未来前车画在过去画面中。

#### V2V trailer 为什么不用业务时间判断新鲜度

V2V trailer 的 `common_header.timestamp_sec` 由**前车**产生。代码注释记录该消息抵达本车时通常已经晚约 0.6–1.25 秒；若直接拿它与本车的播放时间比较，正常消息很容易超过 trailer 的 1 秒窗口而被误删。（2026-09-01 实测注：E2521 录制中各 v2v topic 的 stamp 滞后仅 27–68ms，该 0.6–1.25s 观察未在此段数据复现，可能依赖运行条件；按 `receiveTime` 判断的设计不受影响。）

因此 trailer history 明确按本车收到该消息时的 `receiveTime` 排序和判断：对于一条 prediction，选择不晚于 prediction `receiveTime` 且不超过 1 秒的最新 trailer。这样回答的问题是“本车在播放到此刻前，最近收到的有效挂车角度是什么”，而不是“前车标注的业务时刻是否与本车时钟严格同步”。

seek / backfill 时还有一个受限例外：backfill 通常只返回 seek 目标附近每个 topic 的最新消息；若 trailer 刚好比 prediction 晚，但不晚于当前播放时间且仅晚最多 200ms，可以在重建阶段使用它。普通播放中不允许使用 prediction 之后的 trailer，避免把未来信息带回过去。

#### converter 内还有第二套 LeadVehicle cache

除上述独立 `LeadVehicles` renderable 外，`obstacleConverters.ts` 中的 `pscStateOutputConverter`、`predictionLeadVehiclesConverter` 和 `trailerDetectionConverter` 也分别维护 PSC、prediction、trailer cache，用于 converter 侧的前车选择和 EM 障碍物过滤。

converter cache 现在显式同时保存 `receiveTimeNs` 与 `eventTimeNs`：prediction/trailer 的未来和 TTL 判断只使用 `receiveTimeNs`，与 `timePolicy.leadVehicle` 的 `timelineTime` 声明一致；`eventTimeNs` 仅保留给 Marker/TF 和业务对齐。PSC 不单独设最大年龄，但会拒绝播放轴中的未来值。两套 cache 仍承担不同职责，排查时需要区分路径，但不再混淆时间基准。

## 10. 当前问题清单

1. `receiveTime` 字段名仍容易被误解；实现已把它限定为播放时间轴，但公共 API 尚未重命名。
2. `originstamp` 仍只有备份用途，没有后续诊断或显示入口。
3. Legacy Info Overlay 仍有独立的跨域时间相减逻辑，本次未改造。
4. 周期感知 stale 已实现但默认关闭；新增低频 topic 仍需登记分类或以真实分布校准。
5. 多业务时间消息不能只靠一个顶层 `eventTime` 表达，也不能据此整包抑制；TF / FrameTransform(s) 与 Marker 元素已通过 `getEffectiveEmbeddedTime()` 逐元素校验，覆盖 converter 和 Renderer 原始 ingestion，新增同类 schema 必须接入该 API。
6. 画面闪烁不一定由时间导致；障碍物 track 跳变、近距杂波等上游数据质量问题需要独立归因。

### 10.1 当前 fallback 规则

| 路径 / topic 类型                                            | 当前规则                                                                                                                                                                                                   |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 单业务时间的标准 renderable 与 converter                     | 统一使用 `getEffectiveEventTime*()`；只有 `valid` 使用业务时间，其余质量与缺失元数据回退 `receiveTime`。                                                                                                   |
| TFMessage / FrameTransform(s) / MarkerArray 等多业务时间消息 | 使用 `eventTimeComparable` 确认时钟域，再由 `getEffectiveEmbeddedTime()` 对每个内嵌 stamp 做结构、零值、future/stale 校验；不可信元素在 converter 或 Renderer 原始入口回退 `receiveTime`，不会整包误抑制。 |
| LeadVehicle                                                  | 业务/TF 使用有效 `eventTimeNs`，prediction/trailer TTL 与未来判断使用独立保存的 `receiveTimeNs`。                                                                                                          |

#### 静态对象与未初始化对象的时间哨兵值

`FrameAxes`、`Urdfs`、`Grids` 等静态 renderable 初始化时可使用 `messageTime = 0n`；`SceneEntities`、`TollGates` 和 primitive 模板则可用 `-1n` 作为尚未接收实际消息的占位值。它们不是“收到业务时间缺失的消息后统一回退到 0 / -1”的规则，也不应写入上表的 fallback 结论。

例如 PointCloud / LaserScan 内部也有标注为 `unused` 的 `-1n` 元数据。这些值的作用是初始化或表达“不适用”，不是要求 TF 用 epoch 0 查询。分析某条实际消息的时间行为时，应优先看该消息进入 handler 后写入的 `receiveTime` 与 `messageTime`。

### 10.2 未来与过期规则清单

这里的“未来”均指某条缓存或渲染对象的时间晚于当前播放时间 `currentTime`。注意：下面的“时间基准”必须看清比较的是播放时间、事件 `receiveTime`，还是消息的业务 `header.stamp`；它们并不总是同一个时间域。

| 模块 / 对象                            | 时间基准与阈值                                                                                                                 | 未来时                                                                                          | 过期时                                                           | 当前处理                                                                                                                                  |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 通用 3D stale topic                    | `currentTime - renderable.receiveTime > 1s`                                                                                    | `currentTime <= receiveTime` 时不判 stale                                                       | 超过 1 秒隐藏 renderable                                         | 参数、配置、标定、`/robot_description`、CameraInfo 等 persistent topic 例外，不会被通用 stale 隐藏                                        |
| Marker lifetime                        | `currentTime > marker.receiveTime + lifetime`                                                                                  | 不会提前删除                                                                                    | 超过单个 Marker 的 lifetime 后 DELETE                            | `lifetime = 0` 永不过期；多数自定义 converter 目前是此情况                                                                                |
| Entity lifetime                        | `currentTime > entity.receiveTime + lifetime`                                                                                  | 不会提前删除                                                                                    | 超过单个 Entity 的 lifetime 后 DELETE                            | `lifetime = 0` 永不过期                                                                                                                   |
| SensorFrame 单对象                     | `now(receiveTime) - object.lastReceivedTime > 500ms`                                                                           | 播放时间倒退时不参与较早时刻判断                                                                | 从对象 cache 删除，并在转换时发精确 DELETE                       | Marker header 仍使用有效业务时间；TTL 一律是播放时间轴                                                                                    |
| SensorFrame source layer               | 普通 source：`now(receiveTime) - layer.receiveTime > 300ms`；radar：`> 500ms`                                                  | layer 的 receiveTime 晚于 now 时仅暂不显示，不退役                                              | 发精确 DELETE 清除该 source 的 Marker                            | 四个来源的业务时间偏差不会参与 TTL / future 判定                                                                                          |
| Planning object decision fence         | `currentStamp >= cachedDecisionStamp` 且差值 `<= 300ms`                                                                        | 没有独立 future 拦截；时间倒退或 future stamp 会改变缓存是否命中                                | 超过 300ms 不再从缓存重画；下一次 `DELETEALL` 清旧 fence         | 比较的是 `header.stamp ?? event.receiveTime`，变量名虽为 `receiveTimeNs`，实际可能是业务时间                                              |
| LeadVehicle prediction                 | `currentTime - prediction.receiveTime > 500ms`                                                                                 | `currentTime < prediction.receiveTime` 时清空显示，等待 backfill 或播放追上                     | 超过 500ms 清空前车模型                                          | 统一按播放时间轴；业务 `messageTime` 只用于 Marker / TF                                                                                   |
| LeadVehicle V2V trailer                | 对 prediction：选择 `trailer.receiveTime <= prediction.receiveTime` 且差值 `<= 1s`                                             | 正常播放禁止选 prediction 之后的 trailer；seek 重建期最多允许晚 200ms，且不得晚于 `currentTime` | 超过 1 秒不使用该 trailer                                        | 刻意按本车 `receiveTime`，因为前车业务时间到本车通常已滞后约 0.6–1.25 秒                                                                  |
| Front 4D Radar                         | `currentTime - latest.receiveTime > 500ms`                                                                                     | `currentTime < receiveTime` 时不超时清空                                                        | 超过 500ms 清空雷达场景                                          | 按播放时间轴，避免 seek / 暂停残留                                                                                                        |
| TrafficLights（独立红绿灯层）          | `currentTime >= trafficLight.receiveTime` 且 `currentTime - receiveTime <= 500ms`                                              | 不使用未来 localization、traffic light 或 anchor；不画灯态                                      | 超过 500ms 不画灯态                                              | derived Marker 的时间来自可用输入或 `currentTime`，用于避免反向 seek 把未来灯态带回过去                                                   |
| TrafficSignalStopLines（停车线颜色层） | `currentTime - trafficLight.receiveTime <= 500ms`                                                                              | **未显式检查 `currentTime < receiveTime`**；负差值仍满足 `<= 500ms`                             | 超过 500ms 只移除 traffic light 颜色；停车线仍可由 ref line 绘制 | 与独立 TrafficLights 层的未来处理不一致，是已确认的风险点                                                                                 |
| TrafficControlAnchors / TollGates      | 只要求输入 `receiveTime <= currentTime`                                                                                        | 不使用未来 anchor / toll access                                                                 | **没有最大 age 阈值**                                            | 派生对象在内容未变时把自身 `receiveTime` 刷为 `currentTime`，绕过通用 1 秒 stale；旧 anchor / toll state 可能持续显示，是否合理需单独确认 |
| Legacy Info Overlay                    | pub delay：`event.receiveTime - common_header.timestamp_sec`；交通灯 freshness：帧内最大 `receiveTime - timestamp_sec < 500ms` | 没有统一的时间域或未来保护                                                                      | 各 overlay 自行使用 500ms / 1s 等局部条件                        | 文件回放中可能是在比较记录时间与业务时间；Bridge / V2V / 墙钟 fallback 时还可能跨时钟域，显示的毫秒数没有统一物理含义                     |

这张表说明当前并不存在一个统一的“未来 / 过期”判定：阈值有 200ms、300ms、500ms、1s 和无上限，处理方式也分别是隐藏、清空、缓存复用、精确 DELETE 或继续保留。后续若收敛，应先将每一条规则声明为 `timelineTime`、`eventTime` 或明确的跨设备时间域，再统一阈值与降级策略。

### 10.3 固定阈值的“周期盲”

这些阈值都隐含了发布频率假设，但当前代码不会读取或推断 topic 的正常周期。例如通用 stale 的 1 秒阈值等价于假设动态 topic 的正常间隔始终小于 1 秒；Front 4D Radar、SensorFrame radar 和 LeadVehicle prediction 的 500ms 阈值则近似假设其频率至少为 2Hz。

在 `dump/pnc` 样例中，`/platoon/copmm` 与 `/v2v/platoon/copmm` 的平均间隔约为 1 秒、最大间隔略大于 1 秒，因此会贴着通用 stale 边界；`/app_version` 也可能是低频或一次性消息，却不一定命中当前基于名称正则的 persistent 例外。PSC 的消息则存在约 1 秒的 burst 间隔，说明“平均频率高”也不保证不会撞到固定窗口。

> 2026-09-01 实测（E2521 录制，95576 条）：copmm P50 1000.1ms / max 1004ms，与上述描述一致；`/psc/state_output` 实为 ~3.3ms 簇 + 1Hz 节拍（P95 间隔 1000.6ms、max 1002ms），贴 1s 通用 stale 边界，已据实测归入 low-rate（2s 超时）；`/app_version` 已登记为 event 分类。问题本身（固定阈值隐含频率假设）已由 topic 分类机制解决。

这不是某个 topic 的数据错误，而是当前 policy 没有“realtime / low-rate / event / static”分类和发布周期信息。文档中的 300ms、500ms、1 秒只能描述**现状常量**，不应被理解为所有 topic 的业务 SLA。

### 10.4 时间问题与数据质量问题要分开归因

时间规则决定“何时取用、何时隐藏或删除一个对象”，但不能验证对象自身的位置是否可信。`dump/pnc` 的历史观察中，front radar 同一 `track_id` 可在约 270ms 内发生大幅位置跳变，近距杂波也会表现为突然出现或消失；即使时间 policy 完全正确，这类画面问题仍会存在。

因此排查闪烁时应先区分：是整个 source 同时发生 DELETE / ADD（更可能是时间与生命周期问题），还是单个 track 在连续消息中自身位置跳变（更可能是上游跟踪/数据质量问题）。当前 README 的时间治理范围只覆盖前者，不应把后者归因给时间戳或 stale policy。

## 11. 设计历史与已实现模型

当前实现将一条消息的时间拆为明确角色，而不是继续给 `receiveTime` 叠加含义：

```text
timelineTime       播放、排序、seek、通用过期唯一依据
eventTime          业务发生/测量时间，供 TF 与业务对齐
eventTimeSource    header.stamp / common_header.timestamp_sec / topic 特例 / fallback
eventTimeQuality   valid / missing / zero / malformed / future / stale / incompatible-domain
```

### 11.1 已落实的收敛原则

1. 所有播放与通用 freshness 只比较 `timelineTime`。
2. 所有非 frame-lock TF 查询只使用质量为 `valid` 的 `eventTime`；否则显式回退并可诊断。
3. 将 topic/schema 的业务时间提取规则放在可登记、可测试的统一注册表中。
4. 将未来、延迟、乱序与过期的阈值集中配置，并明确每条规则比较的时间域。
5. `EventTimeStatsTracker` 按 topic 暴露 `timelineTime`、`eventTime`、来源、质量与可比较域差值；消息只诊断，不重排或丢弃。

### 11.2 已采用的业务时间有效性规则

当消息提供 `common_header.timestamp_sec` 并已归一化为业务时间 `eventTime` 后，额外比较：

```text
receiveTime - eventTime > 5 秒
  -> eventTimeQuality = stale
```

这条规则判断的是“业务数据产生后，超过 5 秒才进入 Lichtblick 播放时间轴”，与 `MessageOrderTracker` 的播放顺序告警不同。仅在明确同域的 file/canonical/generated/clock（ROS `/clock`）时钟下计算；bridge 的 server 时钟与浏览器 wall clock 属不同域，`areTimeDomainsComparable` 直接判为不可比较（`incompatible-domain`），不参与 future/stale 差值判断。

业务时间被判为无效后，消息本身仍保留在 `receiveTime` 时间轴上传播，Plot / Raw Messages 等面板不受影响；该 `eventTime` 不再用于非 frame-lock TF、按业务时间计算的局部缓存 TTL 或推进 canonical clock。未来时间需要单独定义容忍阈值，不能与“延迟超过 5 秒”混为同一条规则。

对 `stale` 质量还有一条显示层规则（2026-09-01 起）：非 persistent 分类的 topic（即 realtime / low-rate，不含 static 与 event）在 3D 渲染中**不显示该消息的内容**，改为输出按 topic 限频（60 秒）的告警日志。理由是滞后超过 5 秒的业务数据继续显示会呈现旧时刻的世界状态、误导排障。该抑制由 `timePolicy.eventTime.suppressStaleDisplay` 开关控制；missing/zero/malformed/future/incompatible-domain 等其它质量不受影响，仍按回退 `receiveTime` 正常显示。这个规则只适用于单个顶层 `timeInfo` 能表达整条消息的情况；`/tf` 等多时间消息顶层通常为 missing，必须在 converter 和 Renderer 原始 ingestion 中逐 transform 校验并回退，不能据顶层质量宣称整包已被抑制。

<a id="planning-fence-lifetime"></a>

### 11.3 Planning fence 的 300ms lifetime

`planning_msgs.msg.Planning` 的 converter 对 `obstalce_decision`（object decision）绘制虚拟 fence、图标及其 fallback decision label。输出策略为稳定 `namespace + id` 覆盖更新 + 按 `receiveTime` 计的 300ms Marker `lifetime`（`timePolicy.planningObjectDecision`）；对象数量减少时发送精确 `DELETE` 兜底（converter 内维护 `planningMarkerIdentitiesByTopic` 上一帧身份集合）。`header.stamp` 仅用于 TF 对齐。

```text
当前消息含 obstalce_decision
  -> 按稳定 ns+id 覆盖输出 fence / icon / fallback label，并设置 300ms lifetime

下一条消息没有 obstalce_decision
  -> 已有 Marker 依靠 lifetime 自行过期；身份消失的对象立即收到精确 DELETE
```

不再使用“每帧 `DELETEALL` + converter 内 300ms 缓存回填”的双轨机制；`cachedObjectDecisionsByTopic` 已删除。

## 12. 关键代码入口

| 责任                               | 文件                                                                                                                                                    |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MessageEvent` 时间字段定义        | `packages/suite/src/index.ts`                                                                                                                           |
| MCAP `logTime` 映射                | `players/IterablePlayer/Mcap/McapIndexedIterableSource.ts`、`McapUnindexedIterableSource.ts`                                                            |
| ebag Index 时间映射                | `players/IterablePlayer/Ebag/EbagIterableSource.ts`、`EbagReader.ts`                                                                                    |
| 解码后归一化                       | `players/normalizeMessageTimestamps.ts`、`players/IterablePlayer/DeserializingIterableSource.ts`                                                        |
| Bridge canonical clock             | `players/FoxgloveWebSocketPlayer/index.ts`                                                                                                              |
| 乱序/偏差告警                      | `components/MessagePipeline/MessageOrderTracker.ts`                                                                                                     |
| 3D 通用过期和 TF 时间选择          | `panels/ThreeDeeRender/staleTopics.ts`、`SceneExtension.ts`、`Renderer.ts`                                                                              |
| 3D 队列过滤与点云历史              | `panels/ThreeDeeRender/Renderer.ts`、`SceneExtension.ts`、`renderables/pointExtensionUtils.ts`、`renderables/{PointClouds,LaserScans,VelodyneScans}.ts` |
| SensorFrame / LeadVehicle 局部规则 | `messageConverters/obstacleConverters.ts`、`panels/ThreeDeeRender/renderables/LeadVehicles.ts`                                                          |
| Plot 横轴的时间选择                | `panels/Plot/constants.ts`、`panels/Plot/PlotCoordinator.ts`、`util/time.ts`                                                                            |
