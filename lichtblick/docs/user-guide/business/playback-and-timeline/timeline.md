---
title: 时间轴与业务时间
feature_id: timeline
order: 1
source_paths:
  - packages/suite-base/src/util/timePolicy.ts
  - packages/suite-base/src/players/normalizeMessageTimestamps.ts
  - packages/suite-base/src/components/AppBar/MessageTimeBasisToggle.tsx
  - packages/suite-base/src/components/AppSettingsDialog/settings.tsx
  - packages/suite-base/src/components/PlayerManager.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/Renderer.ts
  - packages/suite-base/src/panels/ThreeDeeRender/ThreeDeeRender.tsx
  - packages/suite-base/src/util/messageTime.ts
ai:
  capabilities:
    - playback.status
    - playback.seek
    - diagnostics.visibility.explain
---

# 时间轴与业务时间

![时间轴、当前时间戳与播放控制](../../images/timeline.png)

## 功能是什么

Lichtblick 同时存在两套时间，本功能把它们统一治理：

| 时间         | 来源                             | 用途                                   |
| ------------ | -------------------------------- | -------------------------------------- |
| **播放时间** | `receiveTime`（落盘/到达）       | 播放、排序、seek、时间轴、通用过期判断 |
| **业务时间** | `header.stamp` / `common_header` | TF 查询（非 frame-lock）、少数业务缓存 |

配套能力：AppBar 的**消息时间基准（业务/到达）切换**、按 topic 的时间质量统计、无效业务时间的统一回退。
![timeline](../../images/timeline_change.png)

## 入口与按钮位置

- **时间基准切换**：AppBar「业务 / 到达」两枚按钮（悬停有完整解释）；设置页里也有同一开关，双向同步。
  - 默认「业务」：按消息自带业务时间判定质量；
  - 「到达」：文件用落盘索引时间、实时用收包时间，TF/3D/过期全落同一时间轴；切换会自动重建当前文件/连接的 Player，无需刷新。
- **时间统计**：3D 面板可按 topic 查看时间质量（配合 [Topics 列表](../panels/topic-list-raw-message) 使用）。

## 3D 中的当前时间处理

3D 中“当前时间”是播放器当前播放位置 `currentTime`，不是每条消息自己的业务时间。3D 消费的时间可以分为：

| 时间          | 主要字段                                                                   | 3D 用途                                                                        |
| ------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 播放/到达时间 | `MessageEvent.receiveTime`                                                 | 消息排序、播放、seek、当前播放位置、通用 stale 和大多数缓存/TTL                |
| 当前播放时间  | `currentTime`                                                              | Renderer 当前帧的“现在”、过期判断、seek 后清理和 `frame_locked` 图元的姿态更新 |
| 业务/测量时间 | 有效 `eventTime`，通常来自 `header.stamp` 或 `common_header.timestamp_sec` | 普通 Marker 的消息时间、非 frame-lock TF 查询和按数据产生时刻对齐的业务逻辑    |
| 原始业务字段  | `originstamp`、`common_header.timestamp_sec` 等                            | Raw Messages 和排查问题；不会因切换时间基准而丢失                              |

3D 的取时顺序是：

```text
MessageEvent
  ├─ receiveTime ───────────────→ 播放轴 / currentTime / stale / TTL
  └─ timeInfo.eventTime
       ├─ quality=valid ────────→ Marker 时间 / 非 frame-lock TF
       └─ missing 等无效状态 ───→ 回退 receiveTime
```

`getEffectiveEventTime(event)` 只有在 `timeInfo.eventTimeQuality === "valid"` 时才返回业务时间，否则回退到 `receiveTime`。因此业务时间缺失、为零、格式错误、未来跳变、过期或跨时钟域时，3D 不会把图元放到 epoch 0，而是按播放轴继续消费。TF、MarkerArray 等一条消息内带多个时间的输入还会逐元素校验，单个无效元素回退到该事件的 `receiveTime`。

- 普通图元使用自身有效消息时间查询 `source frame → Fixed frame` 的 TF；时间错位会表现为位置偏移或 `Missing transform`。
- `frame_locked` 图元在每个渲染帧使用 `currentTime` 更新姿态；这不代表原始消息的业务时间被改写。

## “业务时间”与“落盘 / 到达时间”切换

全局设置 `time.messageBasis` 有两个值，默认是**业务时间**：

| 设置                            | 文件回放                                                   | 实时连接                                         | 对 3D 的影响                                                                         |
| ------------------------------- | ---------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------ |
| **业务时间** (`business`)       | 读取消息中的业务时间，并保留文件记录时间作为 `receiveTime` | 按连接提供的时钟/定位 canonical clock 组织播放轴 | 有效业务时间参与 Marker 时间、非 frame-lock TF 和时间质量判断                        |
| **落盘 / 到达时间** (`receive`) | 使用 MCAP `logTime`、ebag index record 等记录索引时间      | 使用客户端实际收包时间                           | 顶层有效 `header.stamp` 统一改为 `receiveTime`，播放、TF、3D 和 stale 使用同一时间轴 |

切换入口有两个，状态相同并持久化到本地：

1. 顶部 AppBar 的消息时间基准开关，显示“业务”或“到达”；
2. 设置页中的**消息时间基准**，选择“业务时间”或“落盘 / 到达时间”。

切换后 `PlayerManager` 会复用当前数据源的连接/文件参数，立即重新创建 Player，不需要刷新页面或手动断开重连。重新创建后，消息、TF、3D converter 和 stale 判断都会使用新的基准；原始业务字段仍保留用于诊断。

建议真实数据优先使用**业务时间**；仿真回灌中 `common_header.timestamp_sec` 没有随录包时间同步改写、导致大量图层 stale 或 TF 错位时，切换到**落盘 / 到达时间**。该切换不能补齐缺失的 TF、错误的 frame 或错误的坐标外参。

## 展示逻辑与"为什么看不到"排查

1. **图层闪一下就没 / 完全不出**：大概率被**过期隐藏**（断更 1s，见 [Topic 过期隐藏](../3d-visualization/common/topic-staleness)）；**落后播放轴超过 5 秒的 stale 业务时间**的非 persistent 消息也会直接在 3D 中不显示、转为限频告警。
2. **仿真回灌数据全被判过期**：`common_header` 时间没随仿真改写——切「到达」时间基准即可整幅恢复。
3. **目标位置与车道线错位（TF Missing transform）**：业务时间落在错误时钟域（epoch、未来、跨设备）；先看告警里 topic 的时间质量，再决定切时间基准或找上游修时间。
4. **点云比图像"旧"或"新"**：传感器时钟域本来就不同（播放时间与业务时间不可直接相减），frame-lock 与 decayTime 规则决定视觉表现。
5. **Raw Messages 里的时间戳和画面表现不一致**：正常——「到达」模式下业务字段只作诊断原值，不参与渲染判断。

## 技术备注

- 归一化产生 `MessageTimeInfo`，区分 missing/zero/malformed/incompatible-domain/future/stale/valid，统一 `timePolicy` 登记阈值（stale、SensorFrame、LeadVehicle、交通信号等）。
- 播放唯一依赖 `receiveTime`；无效业务时间回退播放时间，不再让 TF 落到 epoch 0。
- 完整机制与实测校准：`docs/features/timeline/README.md`（585 行主文档）及其 design/impl。
