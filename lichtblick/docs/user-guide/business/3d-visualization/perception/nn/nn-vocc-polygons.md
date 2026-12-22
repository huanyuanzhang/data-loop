---
title: NN VOCC 多边形
sidebar_topic: /perception/nn/vocc_polygons
order: 91
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TopicMarkers.ts
last_updated: 2026-09-11
---

# NN VOCC 多边形

保持 `ego_model`，单独打开 `/perception/nn/vocc_polygons`。逐级展开左侧 topic 和图例小三角，记录多边形轮廓、填充、标签及速度辅助信息。

![NN VOCC topic 子项、3D 多边形与图例](../../../../images/nn_vocc_polygons.png)

## 数据组成与渲染规则

NN VOCC 的多边形点集转换为 3D 轮廓/填充 Marker。截图中 `polygon` 控制轮廓、`polygon_fill` 控制填充；图例明确显示 `Polygon`，不表达 object type。几何来自消息坐标系，颜色和透明度由图层样式决定；它与 EM OCC 是两个独立 topic，不能混用排查结论。

### 字段到图元的渲染逻辑

每个 polygon 至少 3 个有限点才生成半透明 `polygon_fill` 三角扇和 `polygon` 闭合轮廓；少于 3 点的条目不生成原点占位。`label` 锚点取多边形中心，`heading`、`velocity`、`accel` 只有消息提供对应有效字段时才出现。每条消息先 `DELETEALL` 再替换当前快照，`polygon`、`polygon_fill`、`label` 和辅助箭头各自是可独立关闭的 namespace。

## 看不到时排查

检查 topic 是否录制、点集是否为空、`polygon`/`polygon_fill` 子项是否开启，并确认 NN 坐标系能通过 TF 对齐到场景。
