---
status: done
owner: AI
source_paths:
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TrafficControlAnchors.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TrafficLights.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TrafficControlShared.ts
  - packages/suite-base/src/panels/ThreeDeeRender/SceneExtensionConfig.ts
  - packages/suite-base/src/panels/ThreeDeeRender/boardTopics.ts
  - packages/suite-web/public/autodrive-layouts.json
  - proto/interface_msgs/perception_nn_msgs/proto/Objects.proto
  - proto/interface_msgs/perception_nn_msgs/proto/Object.proto
  - proto/interface_msgs/perception_nn_msgs/proto/Box3D.proto
  - proto/interface_msgs/perception_nn_msgs/proto/Type.proto
  - proto/interface_msgs/perception_em_msgs/proto/EmLanes.proto
  - proto/interface_msgs/perception_em_msgs/proto/LaneInfo.proto
last_updated: 2026-09-09
---

# 红绿灯状态层

> 用户帮助文档：[traffic-light-state 使用说明](../../user-guide/business/3d-visualization/perception/nn/traffic-light-state.md)

> 产品思考见 [design.md](./design.md) · 实现细节见 [impl.md](./impl.md)

## 架构图

```text
/localization/output
  + /perception/em/lanes
  + traffic_light_anchors
  + /perception/nn/tlr
  + /map_mark_info
    → 当前车道灯态匹配
    → 红绿灯状态层
```

## 设计决策

| 决策                                                                                 | 理由                                                                                                                                   |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| 红绿灯颜色直接来自 `/perception/nn/tlr`                                              | `Objects.objects[*].type.type` 已经提供红/绿/黄状态，不需要再从别处反推                                                                |
| 当前车道匹配对齐 `hmi_bridge.cpp`                                                    | 先用 localization 的 HD lane id 命中 `em_lanes.lane_info[].hdmap_lane_data[*]`，再用这组 lane id 去匹配 `tlr.objects[*].box3d.version` |
| 采用独立 synthetic topic `traffic_light_state`                                       | 与 `/perception/em/lanes` 的 stop line namespace 解耦，默认布局可单独开关                                                              |
| 几何锚点直接从原始 `/perception/em/lanes` 解析，再发布为独立 `traffic_light_anchors` | 避开同 topic 下 converted `MarkerArray` 对原始 `EmLanes` 的覆盖，同时保持状态层与 marker 显示配置解耦                                  |
| `/map_mark_info` 暂不接入 3D 图层                                                    | 该消息只提供状态和距离，不提供 3D 几何坐标                                                                                             |
| 独立成单独 feature                                                                   | 与 stop line 几何是不同问题，避免继续挤在同一文档里混淆来源与职责                                                                      |

## 子文档

| 文档                     | 内容                           |
| ------------------------ | ------------------------------ |
| [design.md](./design.md) | 为什么红绿灯状态应独立成层     |
| [impl.md](./impl.md)     | 输入 topic、匹配链路、字段口径 |
