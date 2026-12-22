---
status: done
owner: dw
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/SceneExtension.ts
  - packages/suite-base/src/panels/ThreeDeeRender/staleTopics.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/{Markers,SceneEntities,TopicEntities,TopicMarkers,PointClouds,LaserScans,VelodyneScans}.ts
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/players/normalizeMessageTimestamps.ts
last_updated: 2026-08-19
---

# 3D Topic 过期隐藏

> 用户帮助文档：[three-dee-topic-staleness 使用说明](../../user-guide/business/3d-visualization/common/topic-staleness.md)

3D 面板此前会长期保留每个 topic 的最后一帧数据。实时流一旦断更，画面看起来仍像“正常有数据”，反而掩盖故障。

> 产品思考见 [design.md](./design.md)

## 架构

```text
incoming topic message
  -> renderable.userData.receiveTime
  -> startFrame(currentTime)
     -> staleTopics.ts
        -> topic 是否属于静态配置类？
        -> 否 && currentTime - receiveTime > 1s
           -> 当前 topic renderable 隐藏
           -> 清理该 topic 的悬挂错误
```

## 设计决策

| 决策               | 说明                                                                                                  |
| ------------------ | ----------------------------------------------------------------------------------------------------- |
| 默认 1 秒过期      | 让实时 topic 断流时尽快暴露“没有新数据”                                                               |
| 配置类例外         | `sensorparams / params / config / calibration / robot_description / camera_info` 这类静态数据继续常驻 |
| 放在 3D 公共层     | 避免每个 renderable 各自维护一套过期逻辑                                                              |
| 过期时隐藏而非销毁 | 新消息恢复后可直接重新显示，不需要重建整个 topic 配置                                                 |

## 闪烁问题诊断入口

“画面闪烁”首先要区分是目标级增删、Renderable 重建，还是 source 层被时间条件整体剔除。排查时优先记录以下信息：

1. **按 source 统计消息间隔**：分别计算每个 source 的中位数、最大间隔和是否超过回收阈值；不要只看 topic 总频率。
2. **比较 source 业务时间戳**：记录 `header.stamp`（以及被 `normalizeMessageTimestamps` 覆盖后的业务时间）之间的偏差。不同 source 存在稳定的几十到几百毫秒偏置时，不能直接把 `layer.stampNs > nowNs` 判为未来异常。
3. **检查 active layer 变化**：若某条较早的 source 消息到达时，另一层突然从 `activeLayers` 消失，继续检查是否产生了该 source 全量 `DELETE`。
4. **检查 Marker identity diff**：按 `ns/source` 分组统计新增、更新、删除；同一 source 大量 DELETE 后下一条消息又大量 ADD，通常是层级时间判断或 source 级 TTL 问题，而不是目标 ID 本身抖动。
5. **最后再看目标匹配**：只有确认层没有被剔除、Marker 没有被全量删除后，才分析数组顺序、track/id 复用和 mesh 槽位复用。

当前 SensorFrame 的参考阈值：时间戳超前容忍 500ms，非 Radar source 300ms 无更新回收，Radar 500ms 无更新回收。后续其它闪烁问题应先用同样的时间线和 identity diff 方法排查，再调整目标匹配逻辑。

## 子文档路由

| 文档                     | 内容                                           |
| ------------------------ | ---------------------------------------------- |
| [design.md](./design.md) | 为什么默认隐藏旧数据、为什么保留静态配置类     |
| [impl.md](./impl.md)     | 具体落点、白名单规则、已覆盖的 renderable 类型 |
