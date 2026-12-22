---
title: 感知数据 3D 可视化
feature_id: perception-3d-visualization
order: 0
source_paths:
  - packages/suite-base/src/messageConverters/
  - packages/suite-base/src/panels/ThreeDeeRender/
ai:
  capabilities:
    - topic.list
    - topic.schema
    - panel.settings.set
---

# 感知数据 3D 可视化

![感知目标、点云与车道线 3D 场景](../../../images/three-dee-scene.png)

## 功能是什么

把感知模块输出的目标（Obstacles）、车道线（Lanes / LaneLines）、预测轨迹、占用栅格（NN OCC）、AEB 目标等 protobuf 消息，通过内置 MessageConverter 转成 Marker/PointCloud 在 3D 面板渲染，并带语义颜色与标签。这是自动驾驶回看数据时的核心图层群。

## 入口与按钮位置

1. 打开 3D 面板（预设自动驾驶布局默认包含）。
2. 面板设置 → **Topics**：逐类勾选，常见项：
   - `/perception/em/obstacles`、`/perception/em/prediction`（EM 目标与预测）
   - `/perception/em/lanes`、`/perception/nn/laneslines`（车道线）
   - `/perception/nn/objects`（NN 目标）
   - OCC 占用栅格、AEB 目标（`/perception/nn/aebtarget`）
3. 每个 topic 节点下还有子开关：标签、轨迹、速度矢量、颜色模式等。

## 展示逻辑与"为什么看不到"排查

1. **Topics 列表里没有该 topic**：数据源本身没有录制这个 topic（不同车型/板卡 topic 集合不同）；从板模式见[主从板可视化](../common/multi-board)。
2. **勾选了但场景空白**：
   - 当前帧消息为空数组（感知在该时刻没有输出）；
   - **topic 已过期被隐藏**：实时断更超 1 秒自动隐藏，见[Topic 过期隐藏](../common/topic-staleness)；
   - `frame_id` 不在 TF 树里（无 `/sensorparam` 标定或坐标系名拼错），整层无法定位到世界系——检查 3D 面板右上角的场景错误提示。
3. **框有了但没有标签/颜色不对**：子设置里标签/着色开关未开，或该目标类型没有颜色映射（图例反映真实颜色，见 [3D 图例](../common/legend)）。
4. **OCC 遮挡一切**：OCC 默认体大不透明时可调透明度或暂时关闭该层。
5. **拖动后目标"残影"**：正常——过期隐藏后新消息恢复即消失；若持续存在，确认消息时间戳是否连续（时间基准问题见[时间轴](../../playback-and-timeline/timeline)）。

## 技术备注

- 转换层：`messageConverters/obstacleConverters.ts`、`laneAndPathConverters.ts`、`markerHelpers.ts`、`colors.ts`；颜色单一来源，图例与渲染共用（`legendTopicMap.ts`）。
- 目标/预测/领航车使用专用 converter 分支输出 `visualization_msgs/MarkerArray`，同 schema 的其他 topic 走通用诊断样式。
- 时间归一化：`players/normalizeMessageTimestamps.ts`。
- 消息字段与展示策略：`docs/features/perception-3d-visualization/messages/`；功能文档：`docs/features/perception-3d-visualization/`
