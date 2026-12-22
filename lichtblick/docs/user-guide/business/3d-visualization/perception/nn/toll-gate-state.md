---
title: 抬杆状态层
sidebar_topic: /perception/nn/tan → toll_gate_state
feature_id: toll-gate-state
order: 71
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TollGates.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TrafficControlAnchors.ts
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
ai:
  capabilities:
    - topic.schema
    - panel.settings.set
---

# 抬杆状态层

![toll_gate_state 单独开启时的 3D 场景、topic 设置与图例](../../../../images/toll_gater_open.png)

## 功能是什么

在收费站场景里渲染栏杆（抬杆）的**位置与开/闭状态**：感知直接给出栏杆是否可见、是否抬起，几何锚点来自车道地图数据，回看高速收费场景时可直接确认"当时杆是抬的还是落下的"。

## 入口与按钮位置

- 3D 面板设置 → Topics：
  - **`toll_gate_anchors`**：栏杆几何锚点；
  - **`toll_gate_state`**：合成抬杆状态层（默认布局打开，可独立开关）。
- 本页截图只保留 `ego_model` 与 `toll_gate_state`；截图中状态 topic 已展开并显示 `Color`、`Show outlines`、`Selection Variable`，但当前时间片没有有效收费站几何，所以画布和图例不会出现栏杆。

## 展示逻辑与"为什么看不到"排查

1. **完全没有杆**：`/perception/nn/tan`（TollAccess）未录或该时刻无输出；`/perception/em/lanes` 缺锚点几何同样不显示。
2. **有锚点没状态色**：`/perception/nn/tan` 缺 `barrier_arm_visible / barrier_arm_raised` 字段值。
3. **过收费站不显示**：本层只在收费站元素进入感知范围时出现；普通路口无。
4. **杆的位置偏**：`/map_mark_info` 地图标记 + 定位联合定位，位置错通常先查标定，见 [SensorParams 标定处理](../../data-interface/sensorparams)。
5. **与红绿灯层互不影响**：`toll_gate_state` 与 stop line namespace 刻意解耦，可单独开关。

## 技术备注

### 输入字段与栏杆渲染

`TrafficControlAnchors` 扫描 `/perception/em/lanes` 的 `lane_info[]`，命中 `roadmark_type=301` 时发布 `toll_gate_anchors`；`TollGates` 订阅该 anchor 和 `/perception/nn/tan`。

| 输入字段                                                  | 判断       | 输出                                      |
| --------------------------------------------------------- | ---------- | ----------------------------------------- |
| anchor 的位置、方向和 lane 关联                           | 几何有效   | `toll_gate` 栏杆模型/轮廓                 |
| `toll_gate.barrier_arm_visible`                           | 不为 1     | 不绘制杆体                                |
| `toll_gate.barrier_arm_visible=1`、`barrier_arm_raised=1` | 有效       | 绘制抬起状态的栏杆，状态颜色/标签同步更新 |
| `barrier_arm_raised=0`                                    | 可见且有效 | 绘制落下状态；前端不根据位置自行推断      |

状态来自 TollAccess 真值，anchor 只提供位置；没有 anchor、字段缺失或消息过期时，不在原点生成栏杆。

- 开闭真值直接取 `TollAccess.toll_gate.barrier_arm_visible / barrier_arm_raised`，前端不做推断。
- 几何锚点从原始 `/perception/em/lanes` 解析后发布为独立 synthetic topic `toll_gate_anchors`，避免与同 topic 转换出的 MarkerArray 相互覆盖。
- 相关 proto：`perception_nn_msgs/TollAccess.proto`、`TollGate.proto`；功能文档：`docs/features/toll-gate-state/`
