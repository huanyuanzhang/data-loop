---
title: EM 车道线
sidebar_topic: /perception/em/lanes
order: 30
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Markers.ts
  - packages/suite-base/src/panels/ThreeDeeRender/legendTopicMap.ts
ai:
  capabilities:
    - topic.list
    - topic.schema
    - panel.settings.set
---

# EM 车道线（/perception/em/lanes）

![ego_model 与 EM lanes 单独组合显示，Topic 和图例均已展开](../../../../images/3d-em-lanes.png)

## 1. 这张图看什么

页面固定保留 `ego_model`，只额外打开 `/perception/em/lanes`。左侧 Topic 展开后可以看到 `label`、`lane_center`、`lane_mark`、`left_boundary`、`right_boundary`；图例中的“车道线”分类也已展开到 `EM Lanes /perception/em/lanes`。

## 2. 输入和组合方式

`emLanesConverter` 按 `perception_em_msgs.msg.EmLanes` schema 处理消息，把 EM 车道线中的中心线、车道标线、左右边界和标签转换为 `visualization_msgs.msg.MarkerArray`。随后由 `foxglove.Markers` 按 topic 和 namespace 管理显示。

自车 `ego_model` 来自 [自车模型说明](../../ego-model)，与车道线没有数据合并关系；两者只是同一个 3D 场景中的独立图层，便于判断车道线相对车体的位置。

## 3. 渲染规则

- `lane_center` 绘制车道中心线。
- `lane_mark` 绘制车道标线，实线/虚线等语义保留在线条样式中。
- `left_boundary`、`right_boundary` 绘制道路左右边界。
- `label` 是车道相关文字标注，可单独关闭。
- 每个 namespace 都能在左侧独立显隐；图例显示 topic 级别的 `EM Lanes` 颜色/语义。

## 4. 不显示时怎么排查

### 字段到图元的逐项映射

| 输入字段                                                  | 判断                                                                              | namespace / 图元                                                         | 样式与含义                                                  |
| --------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------- |
| `lane_mark[].pts_vehicle_coord`                           | 点数大于 1；没有点时回退 `curve_vehicle_coord`                                    | `lane_mark` / `LINE_STRIP`                                               | 普通标线白色半透明；`type=1` 为虚线                         |
| `lane_info[].pts_center`                                  | 点数大于 1；没有点时回退 `curve_center`                                           | `lane_center` / `LINE_STRIP`                                             | 红色低透明实线；同时沿中心线放置 `lane_id(lane_order)` 标签 |
| `lane_info[].lane_type`、`leftline_id`、`rightline_id`    | `lane_type=3` 的两个 line id 先收集，再处理 `lane_mark`                           | `emergency_lane` / `LINE_STRIP`                                          | 应急车道标线使用更醒目的白色                                |
| `left_road_boudary`                                       | 有效点数大于 1                                                                    | `left_boundary` / `LINE_STRIP`                                           | 红色边界；`boudary` 拼写按协议保留                          |
| `right_road_boudary`                                      | 有效点数大于 1                                                                    | `right_boundary` / `LINE_STRIP`                                          | 蓝色边界                                                    |
| `lane_info[].roadmark_id`、`roadmark_type`、`mark_center` | `roadmark_id != 0`，type 为 5（停止线）或 301（收费站停止线），中心线和投影点有效 | `stop_line` / `CUBE` + 隐藏 `traffic_light_anchor` 或 `toll_gate_anchor` | 白色停止线；5/301 分别供红绿灯/抬杆扩展读取，不满足条件不画 |

所有输出使用消息有效时间和 `vehicle` 坐标系。每次消息先发 topic 级 `DELETEALL`，所以本帧缺失的车道线不会残留；只有点集不足或 TF 不可用时才没有可见线。

- 先确认 `/perception/em/lanes` 的复选框和其子 namespace 都已打开。
- 如果左侧有 topic 但 3D 没有线，检查消息是否包含有效点集，以及消息的 `frame_id` 是否能通过 TF 转换到当前显示坐标系。
- 如果只有部分线，展开 topic 检查对应 namespace 是否被关闭，或上游消息本身没有该类点。
- 如果图例没有条目，展开“车道线”分类，并确认 topic 当前有可渲染结果。
- 如果车道线整体偏移，切换 `显示坐标系` 检查坐标帧和标定链路。
