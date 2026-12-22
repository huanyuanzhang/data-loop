---
title: EM OCC Target
sidebar_topic: /perception/em/occ_polygons_target
order: 91
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
last_updated: 2026-09-14
---

# EM OCC 障碍物（/perception/em/occ_polygons_target）


保持 `ego_model`，只打开使用 perception/em/occ_polygons_target 的 topic。截图暂使用站位图，正式截图需展开 polygon、polygon_fill、heading、velocity、accel、label 和图例。

![OCC 障碍物 3D 截图站位](../../../../images/em_occ.png)

## 数据组成与渲染规则

`occObstaclesConverter` 从 `occ_obstacles[]` 的点集、速度、加速度、类型、ID 和车道 ID 生成轮廓、半透明填充、方向/速度/加速度箭头与标签；目标 topic 使用目标专用颜色。

### 字段到图元的渲染逻辑

`occ_points[]` 是二维 footprint，不具备 EM box 的长宽高，因此不生成 CUBE：点数至少 3 时输出 `polygon_fill` 三角扇和 `polygon` 闭合线；点数不足时该目标整组跳过。普通 `/perception/em/occ_polygons` 使用绿色，`/perception/em/occ_polygons_target` 使用红色，颜色不由 `type/sub_type` 改写。

`velocity.{x,y}` 的模长用于 `velocity` 箭头和标签；静止时 heading 回退到 footprint 最长边方向，运动时使用速度方向。`acceleration.{x,y}` 模长超过阈值才输出橙色 `accel` 箭头；`id`、`tracking_time`、`lane_ids`、类型和 footprint 尺寸进入 `label`。每帧 `DELETEALL + 当前快照`，数组缩小时不会残留旧轮廓。

## 看不到时排查

检查点集至少有两个点、动态字段有效、namespace 已打开、消息未过期且 TF 可用。
