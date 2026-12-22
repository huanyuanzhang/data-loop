---
title: 红绿灯状态层
sidebar_topic: /perception/nn/tlr → traffic_light_state
feature_id: traffic-light-state
order: 70
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TrafficLights.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TrafficControlAnchors.ts
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
ai:
  capabilities:
    - topic.schema
    - panel.settings.set
---

# 红绿灯状态层

![traffic_light_state 单独开启时的 3D 场景、topic 与图例](../../../../images/3d-traffic-light-state.png)

## 功能是什么

把感知到的红绿灯检测（`/perception/nn/tlr`）、车道/停止线几何（`/perception/em/lanes`）、地图标记（`/map_mark_info`）与本车定位联合起来，判断**自车当前车道对应哪盏灯、什么颜色**，在停止线位置渲染灯态色块，让回看数据时一眼确认"当时该不该停"。

## 入口与按钮位置

- 3D 面板设置 → Topics：
  - **`traffic_light_anchors`**：候选灯杆/灯位几何锚点；
  - **`traffic_light_state`**：合成的"当前车道灯态"结果层（默认布局打开）。
- 两者都开时才完整：anchors 提供位置，state 提供颜色判定。
- 本页截图严格只保留 `ego_model` 与 `traffic_light_state`；因此截图中能看到 topic 已展开，但没有有效灯体和对应图例，正好对应“仅打开状态层、缺少锚点/匹配输入”这一排查场景。

## 展示逻辑与"为什么看不到"排查

1. **完全没有灯**：当前路段地图/感知里就没有红绿灯；或 `/perception/nn/tlr` 该时刻为空。
2. **有 anchors 没有状态色**：`/perception/em/lanes` 缺停止线信息、定位与车道匹配失败（自车不在带灯车道上）、或 `/map_mark_info` 未录制。
3. **颜色与实际不符**：状态层展示的是**匹配后的当前车道灯**，路口多灯时非本车车道的灯不参与；感知误检也会导致颜色错。
4. **灯块位置飘**：定位/标定问题，灯几何来自地图锚点 + 感知，检查 [SensorParams 标定处理](../../data-interface/sensorparams)。
5. **灯突然消失**：感知断更超 1s 会被过期隐藏，见 [Topic 过期隐藏](../../common/topic-staleness)。

## 技术备注

### 输入字段与状态渲染

`TrafficControlAnchors` 从 `/perception/em/lanes` 的 `lane_info[]` 扫描 `roadmark_type=5`，将停止线转换为 synthetic `traffic_light_anchors`；`TrafficLights` 再订阅 `/localization/output`、`/perception/nn/tlr` 和这些 anchors，在 `startFrame()` 中按车道/停止线关联。

| 条件                                               | 输出                 | 规则                                   |
| -------------------------------------------------- | -------------------- | -------------------------------------- |
| anchor 与当前车道匹配，且 TLR `Objects` 中有对应灯 | `traffic_light`      | 停止线前方球体，颜色由灯的状态枚举决定 |
| 状态为 `RED/GREEN/YELLOW`                          | `traffic_light_info` | 在灯体附近显示状态文本；颜色与球体一致 |
| 无匹配、状态未知或定位缺失                         | 不输出该灯           | 不用自车位置或原点猜测灯位             |

`traffic_light_anchors` 负责“在哪里”，感知对象负责“是什么颜色”，定位负责“当前车道”；三者缺一只能看到空层或候选锚点。

- 合成 topic 由 SceneExtension 跨 topic 关联产生（多输入 → synthetic marker），与[抬杆状态层](./toll-gate-state)共用 TrafficControlShared 基础设施。
- 相关 proto：`perception_nn_msgs/{Objects,Object,Box3D,Type}.proto`、`perception_em_msgs/{EmLanes,LaneInfo}.proto`。
- 功能文档：`docs/features/traffic-light-state/`
