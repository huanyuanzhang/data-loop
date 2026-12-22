---
title: Topic 过期隐藏
feature_id: three-dee-topic-staleness
order: 202
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/staleTopics.ts
  - packages/suite-base/src/panels/ThreeDeeRender/SceneExtension.ts
ai:
  capabilities:
    - playback.status
    - diagnostics.visibility.explain
---

# Topic 过期隐藏



## 功能是什么

实时流场景的安全网：3D 面板里任何数据 topic 超过 **1 秒**没有新消息，对应图层自动隐藏。避免"画面看着正常、其实数据早已断流"的误导。断流恢复后图层自动回来，无需任何操作。

## 入口与按钮位置

默认启用，无开关、无配置。

## 展示逻辑与"为什么看不到"排查

这是"为什么突然看不到了"的**最常见答案**：

1. **回放暂停/停在末尾很久**：时间轴不再前进时按当前时间判定过期——暂停期间实时流仍在推进的场景不适用（文件回放暂停不会隐藏）。
2. **实时连接断流**：桥接进程挂了、车端停发、网络抖动 → 相关图层整层消失。查连接状态与车端进程。
3. **消息时间基准不对导致误判过期**：仿真回灌时 `common_header` 时间未同步改写，业务时间远落后于当前帧 → 被判过期。解决：AppBar 的「消息时间基准」切到**到达**（使用落盘/到达时间），见[时间轴](../../playback-and-timeline/timeline)。
4. **配置类 topic 不受影响**：`sensorparams / params / config / calibration / robot_description / camera_info` 等静态配置例外，永远常驻。
5. **回放（非实时）文件时某层时有时无**：录包里该 topic 本身断续（丢帧），每段数据只有约 1s 有效期。

## 技术备注

### 过期判定与清理边界

每帧用 `currentTime - receiveTime > 1s` 判定普通动态 topic 过期；过期时隐藏对应 renderable 并清理悬挂错误，恢复收到新消息后重新显示。它比较的是播放时间与接收时间，不是直接比较业务 header stamp，因此落盘时间基准错位会造成“有消息但被隐藏”。

`sensorparams`、`params`、`config`、`calibration`、`robot_description`、`camera_info` 等配置类 topic 走静态例外；SceneExtension 在 source change/seek 时还会清理自己的缓存，避免缓存数据绕过过期判断再次出现在画面中。

- 逻辑在 3D 公共层：`SceneExtension.startFrame()` 每帧调用 `staleTopics.ts` 判定 `currentTime - receiveTime > 1s`，隐藏 renderable 并清理悬挂错误，不销毁对象（恢复即显）。
- 覆盖 Markers、SceneEntities、TopicEntities、PointClouds、LaserScans、VelodyneScans 等 renderable。
- 时间归一化上游：`players/normalizeMessageTimestamps.ts`。
- 功能文档：`docs/features/three-dee-topic-staleness/`
