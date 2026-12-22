---
title: AVM Edge 近场车道线
sidebar_topic: /perception/nn/avm_edge
order: 95
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
  - packages/suite-base/src/messageConverters/colors.ts
  - packages/suite-base/src/panels/ThreeDeeRender/legendTopicMap.ts
last_updated: 2026-09-15
---

# AVM Edge 近场车道线（/perception/nn/avm_edge）

保持 `ego_model`，只打开 `/perception/nn/avm_edge`。当前先保留截图站位；正式截图需要展开 AVM topic 的子项，并展开图例分类和 topic 详情小三角。

![AVM Edge 近场车道线 3D 截图](../../../../images/avm_edge.png)

## 数据组成与渲染规则

AVM Edge 使用 `perception_nn_msgs.msg.LaneLines`，由 `nnLaneLinesConverter` 处理。与普通 NN/VLD 车道线不同，AVM Edge 近场线只使用模型输出的原始 `points`，不采样 `line_curve`；线型、车道线类型和路沿仍按消息字段决定。

AVM 的普通线条使用固定品红色，`laneline_type=9` 的路沿使用蓝色；标签前缀为 `[AVM]`，图例分类显示为 `AVM`，并分别列出实线、虚线和路沿。这样既能区分 AVM 与 VLD，又能保留路沿的语义颜色。

### 字段到图元的渲染逻辑

AVM Edge 分支由 topic 路径精确识别，只输出 `pointsLine`：`lanelines[].line3d[].points` 点数大于 1 才生成线，不读取或采样 `line_curve`。线型仍由 `laneline_type` 决定（实线、虚线和路沿宽度规则沿用 NN lane）；普通线使用品红色，`laneline_type=9` 路沿使用蓝色；标签从最长线的中点放置并追加 `[AVM]`。因此只有曲线字段而没有原始 `points` 时，AVM Edge 不会像 VLD 一样补出线。

## 看不到时排查

确认 `/perception/nn/avm_edge` 的 `lane_lines`/点集不为空、对应 namespace 已打开，并检查消息 frame 到当前坐标系的 TF。只有 `line_curve` 没有原始 `points` 时，AVM Edge 近场线不会按普通 NN 规则补画。
