---
title: Routing 路由终点
sidebar_topic: /pnc/routing
order: 62
feature_id: pnc
source_paths:
  - packages/suite-base/src/messageConverters/pncConverters.ts
last_updated: 2026-09-14
---

# Routing 路由终点

保持 `ego_model`，只打开 Routing 对应 topic。截图暂使用站位图，正式截图需展开终点 Marker 和图例详情。

![Routing 3D 截图站位](../../../images/three-dee-scene.png)

## 数据组成与渲染规则

`routingConverter` 将路由消息中的目标位置转换为终点 Marker 和文字标签，并按转向/方向语义选择颜色。它只表达路由目标，不负责绘制规划轨迹或地图路线。

当前实现读取 `direction`、`total_distance`、`remain_distance`：`direction=1` 显示 `L`，`2` 显示 `R`，其他显示 `S`；`remain_distance>0` 时文本为 `L/R/S (remain/total)`，否则只显示方向。输出为 `routing` namespace 的橙色 `TEXT_VIEW_FACING`，位置暂固定在 `vehicle` 原点上方 5m；因此该图层不是沿真实地图路线绘制，距离字段缺失时只会影响文本，不会生成地图终点几何。

## 看不到时排查

确认 Routing 消息包含有效目标点、对应 topic/namespace 已打开，且目标 frame 能通过 TF 到达当前 3D 坐标系。
