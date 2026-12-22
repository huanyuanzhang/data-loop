# 3D Topic 过期隐藏 — 技术实现

> 总览见 [README.md](./README.md)

## 实现落点

新增 `packages/suite-base/src/panels/ThreeDeeRender/staleTopics.ts`：

- `STALE_TOPIC_TIMEOUT_NS = 1_000_000_000n`
- `isStaleTopicMessage()` 统一判断 topic 是否应因断更而隐藏
- 静态例外包含：
  - topic 名命中 `sensorparams / params / parameters / config / calibration`
  - `/robot_description`
  - `param:/robot_description`
  - `CameraInfo` / `CameraCalibration` schema

## 接入位置

1. `SceneExtension.startFrame()`
   - 覆盖大多数“一 topic 一 renderable”的 3D 图层，例如 Pose、PoseArray、Polygon、OccupancyGrid、Image、FoxgloveGrid。

2. 自己实现 `startFrame()` 的 renderable
   - `PointClouds.ts`
   - `LaserScans.ts`
   - `VelodyneScans.ts`
   - `TopicMarkers.ts`
   - `TopicEntities.ts`

3. topic 级时间戳补齐
   - `Markers.ts` 在 topic 聚合层维护最新 `receiveTime`
   - `SceneEntities.ts` 在 topic 聚合层维护最新 `receiveTime`

## 行为细节

- 超时后只隐藏 renderable，不删除配置。
- 新消息到达后会更新 `receiveTime`，renderable 会在下一帧自动重新显示。
- topic 过期时同步清理该 topic 的错误节点，避免旧的 transform / 校验错误在数据已经隐藏后继续悬挂。

## 源间时间戳偏置诊断

多 source 合并的 converter 不能假设所有 source 使用同一条业务时钟。以 SensorFrame 为例，Radar 的业务时间可能稳定领先 LOD/FUOD 数十毫秒；当较早的 LOD/FUOD 消息作为 `nowNs` 到达时，Radar 层的 `stampNs` 可能大于当前时间。

排查链路如下：

```text
normalizeMessageTimestamps
  -> 各 source 的 header.stamp / common_header.timestamp_sec
  -> converter 的 layerAgeNs
  -> active layer 过滤
  -> source 级 Marker identity diff
  -> DELETE / ADD 数量
```

重点观察：

- `layerAgeNs < 0` 不等于乱序；先计算绝对偏差和持续时间。
- 未来时间保护应设置为明确的异常跳变阈值（当前 SensorFrame 为 500ms），而不是对任意正偏差立即剔除。
- source 级短时断更不应参与其它 source 的 identity diff；只有超过该 source 自己的回收 TTL 才发送整层 DELETE。
- Radar 还要单独考虑其最大正常消息间隔（当前 500ms），避免用其它高频 source 的 TTL 误回收。

## 推荐诊断输出

复现闪烁时，建议输出一条按消息排序的表：

| receive/order | source | message stamp | 与当前消息偏差 | active layer | marker add/update/delete |
| --- | --- | ---: | ---: | --- | ---: |
| N | radar | t | +85ms | 保留 | update |
| N+1 | lod | t-85ms | -85ms | 保留 | update |

如果在 source 偏差仍小于阈值时出现整层 DELETE，应优先检查 active layer 过滤和 source identity cache，而不是先改 mesh 或最近邻距离。
