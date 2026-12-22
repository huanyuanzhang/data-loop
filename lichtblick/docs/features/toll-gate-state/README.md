---
status: done
owner: AI
source_paths:
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TrafficControlAnchors.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TollGates.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TrafficControlShared.ts
  - packages/suite-base/src/panels/ThreeDeeRender/SceneExtensionConfig.ts
  - packages/suite-web/public/autodrive-layouts.json
  - proto/interface_msgs/perception_nn_msgs/proto/TollAccess.proto
  - proto/interface_msgs/perception_nn_msgs/proto/TollGate.proto
  - proto/interface_msgs/perception_em_msgs/proto/EmLanes.proto
  - proto/interface_msgs/perception_em_msgs/proto/LaneInfo.proto
last_updated: 2026-07-07
---

# 抬杆状态层

> 用户帮助文档：[toll-gate-state 使用说明](../../user-guide/business/3d-visualization/perception/nn/toll-gate-state.md)

> 产品思考见 [design.md](./design.md) · 实现细节见 [impl.md](./impl.md)

## 架构图

```text
/perception/nn/tan
  + /map_mark_info
  + /perception/em/lanes
  + toll_gate_anchors
    → 抬杆状态层
```

## 设计决策

| 决策                                                                             | 理由                                                                                                                              |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 抬杆开闭直接来自 `/perception/nn/tan`                                            | `TollAccess.toll_gate.barrier_arm_visible / barrier_arm_raised` 已经提供状态真值                                                  |
| 采用独立 synthetic topic `toll_gate_state`                                       | 与 stop line namespace 解耦，默认布局中可以单独开关                                                                               |
| 几何锚点直接从原始 `/perception/em/lanes` 解析，再发布为独立 `toll_gate_anchors` | 避开同 topic 下 converted `MarkerArray` 对原始 `EmLanes` 的覆盖，同时继续保持状态层与 marker 显示配置解耦                         |
| 最终杆体显示不再经过 `Markers`                                                   | 继续走 marker 管线时仍会受到 `/perception/em/lanes`、`/perception/em/obstacles` 的显示链路影响，因此改为 `TopicEntities` 直接渲染 |
| `/map_mark_info` 暂不接入 3D 图层                                                | 该消息只能表达“前方还有多远/当前处于哪个阶段”，不能决定 3D 几何                                                                   |
| 与 stop line 几何分文档维护                                                      | 抬杆状态和 stop line 位置来源不同，拆开后更容易实现和验收                                                                         |
| 独立成单独 feature                                                               | 后续如果需要画杆体、收费站提示牌或 overlay，可单独扩展，不污染 stop line 文档                                                     |

## 子文档

| 文档                     | 内容                                    |
| ------------------------ | --------------------------------------- |
| [design.md](./design.md) | 为什么抬杆状态要独立建 feature          |
| [impl.md](./impl.md)     | 来源字段、推荐接线、与 stop line 的关系 |
