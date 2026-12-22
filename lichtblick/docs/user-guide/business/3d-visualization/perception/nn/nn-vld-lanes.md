---
title: VLD 车道线
sidebar_topic: /perception/nn/vld
order: 85
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
  - packages/suite-base/src/panels/ThreeDeeRender/legendTopicMap.ts
last_updated: 2026-09-14
---

# VLD 车道线（/perception/nn/vld）

保持 `ego_model`，只打开 `/perception/nn/vld`。截图暂使用站位图，正式截图需展开 `pointsLine`、`curveline` 以及图例详情小三角。

![VLD 车道线 3D 截图站位](../../../../images/nn_vld.png)

## 数据组成与渲染规则

VLD 使用 `perception_nn_msgs.msg.LaneLines`。每条线同时保留模型原始 `points` 和采样后的 `line_curve` 两个 namespace，实线/虚线按 `laneline_type` 处理；路沿使用蓝色，普通线使用白/黄语义色，标签增加 `[VLD]` 前缀。

### 字段到图元的渲染逻辑

`lanelines[].line3d[].points` 直接进入 `pointsLine`；同一条线的 `line_curve.{c0,c1,c2,c3,start,end}` 在 `end > start` 时采样 24 点进入 `curveline`。两套 namespace 可分别关闭。`laneline_type` 的 `1/3/7` 为实线，`2/4/8` 为虚线，`9` 为蓝色加粗 `CURB_LINE`；`5/6` 当前按实线处理。`line_color=1/2` 分别为白/黄，未知为灰色。最长有效线的中点生成 `[VLD]#lane_id position type color` 标签。

## 看不到时排查

检查 `line3d[].points` 或 `line_curve` 是否有至少两个点，确认两个 namespace 没有被分别关闭，并检查消息 frame 的 TF。
