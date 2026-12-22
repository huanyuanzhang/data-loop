---
title: EM OCC 多边形
sidebar_topic: /perception/em/occ_polygons
order: 90
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TopicMarkers.ts
last_updated: 2026-09-11
---

# EM OCC 多边形（/perception/em/occ_polygons）

本页保持 `ego_model`，只打开 `/perception/em/occ_polygons`。左侧 topic 展开后可见 `accel`、`heading`、`label`、`polygon`、`polygon_fill`、`velocity`；图例中的 OCC 项已展开。该 topic 的图例没有更深的子项，因此不会再出现第二层三角。

![OCC topic、3D 结果与图例](../../../../images/3d-em-occ-polygons.png)

## 数据组成与渲染规则

消息中的多边形点集由 converter 转成 Marker。轮廓使用固定绿色，`polygon_fill` 控制填充，`label`、`heading`、`velocity` 分别控制文字、方向和速度辅助信息。OCC 层与障碍物层独立开关，不能用障碍物是否存在推断 OCC 是否有数据。

### 字段到图元的渲染逻辑

`occ_obstacles[].occ_points` 至少 3 点才生成 `polygon_fill`（半透明三角扇）和 `polygon`（闭合 LINE_LOOP）；速度模长大于 `0.1m/s` 才有 `velocity` 箭头；加速度模长大于 `0.05m/s²` 才有 `accel` 箭头；heading 使用速度方向，静止时回退到最长轮廓边。`id`、距离、速度、子类型、tracking time、footprint 尺寸和 lane id 组成 `label`。`/perception/em/occ_polygons_target` 仅将轮廓/填充覆盖为红色，普通 topic 为绿色。

## 看不到时排查

检查 topic 复选框和 `polygon`/`polygon_fill` 子开关；确认当前帧消息包含有效点集，并检查多边形的 `frame_id`、TF 和消息时间戳。若只看到绿色轮廓没有填充，是 `polygon_fill` 关闭或透明度设置导致。
