---
status: draft
owner: AI
source_paths:
  - dump/0007-pnc_safety_control.json
  - dump/0026-pnc_control.json
  - dump/0027-pnc_control_debug.json
  - dump/0030-pnc_control_predicted_trajectory_topic.json
  - dump/0065-v2v_pnc_control.json
  - dump/0153-v2v_pnc_planning.json
  - dump/0158-v2v_pnc_safety_monitor.json
  - dump/0271-pnc_planning.json
  - dump/0273-pnc_track_marker.json
  - dump/0276-pnc_safety_monitor.json
  - dump/0278-pnc_ref_lines.json
  - dump/0279-pnc_debug_marker.json
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
  - packages/suite-base/src/messageConverters/pncConverters.ts
  - packages/suite-base/src/messageConverters/builtinConverters.ts
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/messageConverters/markerHelpers.ts
  - packages/suite-base/src/messageConverters/colors.ts
  - packages/suite-base/src/panels/ThreeDeeRender/legendTopicMap.ts
  - packages/mcap-support/src/parseProtobufSchema.ts
  - packages/suite-base/src/assets/dreamview/decision/*
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/markers/MarkerPool.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/markers/RenderableMeshResource.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/EgoVehicles.ts
  - packages/suite-base/src/messageConverters/coordinateFrames.ts
  - packages/suite-base/src/players/normalizeMessageTimestamps.ts
  - proto/inter/interface_msgs/planning_msgs/proto/{Planning,LaneChangeStatus,ObstacleDecision,ParkingSpace}.proto
  - packages/suite-base/src/panels/DynamicCharts/*
  - packages/suite-web/public/autodrive-layouts.json
  - package.json
last_updated: 2026-10-13
---

# PNC 可视化配置总览

> 用户帮助文档：[pnc 使用说明](../../user-guide/business/3d-visualization/pnc/index.md) · [规划轨迹与 cost 标签](../../user-guide/business/3d-visualization/pnc/pnc-planning-topic.md)

智能驾驶 Planning & Control（PNC）模块的数据可视化，展示自车及 V2V 车辆的规划、控制、安全监控等核心数据流。

## 架构图

```
┌─────────────────────────────────────────────────────────────────────┐
│                        PNC 可视化系统                                │
├─────────────────────────────────────────────────────────────────────┤
│                                                                     │
│  ┌─────────────────────── Overlay 文本层 ─────────────────────────┐ │
│  │  safety_monitor (0276)  ← 风险感知上游                          │ │
│  │  safety_control (0007)  ← 安全控制下游                          │ │
│  │  control (0026)         ← 控制指令与调试                        │ │
│  │  v2v/safety_monitor (0158)  ← 他车安全监控                      │ │
│  │  v2v/control (0065)         ← 他车控制指令                      │ │
│  │  v2v/planning (0153)        ← 他车规划状态                      │ │
│  └────────────────────────────────────────────────────────────────┘ │
│                                                                     │
│  ┌─────────────────────── 3D Marker 层 ───────────────────────────┐ │
│  │  local ego_model           ← 3D renderer 本地派生自车 marker   │ │
│  │  planning (0271)          ← 最终/候选轨迹 + 路径点 + 障碍物决策 │ │
│  │  ref_lines (0278)         ← 5条参考线（原始数据）               │ │
│  │  debug_marker (0279)      ← 参考线 MarkerArray（ROS 标准）      │ │
│  │  predicted_trajectory (0030) ← 重采样轨迹 + 匹配点              │ │
│  │  track_marker (0273)      ← 轨迹标记（本帧空）                  │ │
│  │  control_debug (0027)     ← RViz 对齐 MarkerArray                 │ │
│  └────────────────────────────────────────────────────────────────┘ │
│                                                                     │
└─────────────────────────────────────────────────────────────────────┘
```

## 子文档路由

| 文档                                                                 | 内容                                  | 数据来源         |
| -------------------------------------------------------------------- | ------------------------------------- | ---------------- |
| [safety-monitor-visualization.md](./safety-monitor-visualization.md) | 安全监控 Overlay（自车 + V2V）        | 0007, 0276, 0158 |
| [control-visualization.md](./control-visualization.md)               | 控制 Overlay + 控制调试（自车 + V2V） | 0026, 0027, 0065 |
| [planning-visualization.md](./planning-visualization.md)             | 规划轨迹/路径 3D 可视化（自车 + V2V） | 0271, 0153       |
| [ref-lines-visualization.md](./ref-lines-visualization.md)           | 参考线 3D 可视化                      | 0278, 0279       |
| [trajectory-visualization.md](./trajectory-visualization.md)         | 预测/重采样轨迹 3D 可视化             | 0030             |
| [track-marker-visualization.md](./track-marker-visualization.md)     | 轨迹标记 3D 可视化                    | 0273             |

> 产品思考见 [design.md](./design.md)
> 实现细节见 [impl.md](./impl.md)

## 设计决策表

| 决策项                               | 选择                                           | 理由                                                                                                                                                                                                                      |
| ------------------------------------ | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overlay 文本颜色                     | RGB(0.96, 0.22, 0.06) 红色                     | 与 visualconfig 风格统一，高对比度                                                                                                                                                                                        |
| Overlay 字体大小                     | 12-13px                                        | 与 visualconfig 一致，信息密度与可读性平衡                                                                                                                                                                                |
| 规划路径 (path_point) 颜色           | 青绿色细参考路径线，alpha=0.85                 | 缩小遮挡面积，保留路径走向提示                                                                                                                                                                                            |
| 规划轨迹 (trajectory_point) 颜色     | 蓝→红速度渐变主轨迹带，alpha=0.5，宽=1.3       | 保留自车主执行轨迹原有的宽度和透明度                                                                                                                                                                                      |
| 候选轨迹 (candidate_trajectory) 颜色 | cost 升序按粉色 / 绿色 / 亮青蓝区分，线 alpha=0.8 / 0.45 / 0.4        | 最多显示三条；线宽减半至 0.11～0.25m，z=1.5 / 1.4 / 1.3m，最低 cost 最高，均高于执行轨迹和通常 z=1m 的领航车预测轨迹；同色 14px cost 标签沿线错开显示                                                                                                                                                    |
| 参考线颜色                           | Dreamview 风格暖红主线 + 同色系候选线          | 参考 Dreamview Plus，同时避免参考线在 3D 视图中过浅                                                                                                                                                                       |
| 重采样轨迹颜色                       | 红色 (1,0,0)                                   | 实际控制跟踪的轨迹，高亮显示                                                                                                                                                                                              |
| 匹配点颜色                           | 位置匹配点绿色 (0,1,0)，时间匹配点青色 (0,1,1) | 与 rviz_data_bridge marker 对齐，便于区分位置/时间匹配                                                                                                                                                                    |
| V2V 数据标识                         | 紫色系区分                                     | 他车数据需与自车明确区分                                                                                                                                                                                                  |
| frame_id                             | "vehicle"                                      | 所有 Marker 统一使用自车坐标系                                                                                                                                                                                            |
| DELETEALL 机制                       | 每帧首 marker action=3                         | ROS MarkerArray 标准做法                                                                                                                                                                                                  |
| 自车展示来源                         | 3D renderer 本地派生 `ego_model`               | 前端消费自车 `/hmi/vehicle_config` 的整车长度和挂接状态，并消费 `/perception/em/inner/lidar_trailer_detection` 的铰接角，在 3D 渲染层本地组合 `tractor/trailer` marker；旧 `/debug_tool/viz/ego_model` 只在布局迁移时兼容 |

PNC 默认 3D 布局会显示 `/pnc/ref_lines` 的 `current_lane` / `other_lane`、
`/pnc/control_debug` 以及 planning 的 `main_decision` / `object_decision` namespace。

## 数据类型总览

### Overlay 文本类（自定义消息 → OverlayText 转换）

| Topic                     | 数据类型                       | 来源         |
| ------------------------- | ------------------------------ | ------------ |
| `/pnc/safety_control`     | `safety_msgs.msg.SafetyOutput` | 自车安全控制 |
| `/pnc/safety_monitor`     | `safety_msgs.msg.SafetyOutput` | 自车安全监控 |
| `/pnc/control`            | `control_msgs.msg.Control`     | 自车控制指令 |
| `/v2v/pnc/safety_monitor` | `safety_msgs.msg.SafetyOutput` | 他车安全监控 |
| `/v2v/pnc/control`        | `control_msgs.msg.Control`     | 他车控制指令 |
| `/v2v/pnc/planning`       | `planning_msgs.msg.Planning`   | 他车规划状态 |

### 3D Marker 类（ROS MarkerArray / 规划消息 → SceneUpdate 转换）

| Topic                                     | 数据类型                             | 来源                                     |
| ----------------------------------------- | ------------------------------------ | ---------------------------------------- |
| `/pnc/planning`                           | `planning_msgs.msg.Planning`         | 自车完整规划                             |
| `/pnc/ref_lines`                          | `planning_msgs.msg.ReferenceLines`   | 参考线原始数据                           |
| `/pnc/debug_marker`                       | `visualization_msgs.msg.MarkerArray` | 参考线 Marker 可视化                     |
| `/pnc/control/predicted_trajectory_topic` | `visualization_msgs.msg.MarkerArray` | 重采样轨迹 + 匹配点                      |
| `/pnc/control_debug`                      | `control_msgs.msg.ControlDebug`      | Converter 输出与 RViz 对齐的 MarkerArray |
| `/pnc/track_marker`                       | `visualization_msgs.msg.MarkerArray` | 轨迹标记                                 |

## 公共属性约定

### OverlayText 公共属性

```yaml
action: 0 # OverlayText.ADD
width: 640 # 像素
height: 40 # 像素（行数越多越高）
text_size: 12 # 字体大小
fg_color:
  r: 0.96
  g: 0.22
  b: 0.06
  a: 1.0 # 不透明
bg_color:
  r: 0
  g: 0
  b: 0
  a: 0.5 # 半透明背景
```

### Marker 公共属性

```yaml
frame_id: "vehicle" # 自车坐标系
frame_locked: false
lifetime: { sec: 0, nsec: 100000000 } # 100ms
action: 0 # Marker.ADD，首 marker 为 DELETEALL
```

## 维护说明

- 新增 PNC 子 topic 时，先确定属于 Overlay 文本类还是 3D Marker 类
- Overlay 类需设计 text 排版格式（字段顺序、换行规则、数值格式化）
- Marker 类需定义 color/scale/ns/id 配置，参考 visualconfig 同类 Marker
- 所有改动需同步更新对应子文档的 `source_paths` 和 `last_updated`
- V2V 数据使用与自车相同的消息类型，通过 topic 前缀 `/v2v/` 区分
- 默认 PNC 布局当前保留 `Planning / Latency` 两个 tab：`Planning` 通过 `DynamicCharts` 直接消费 `/pnc/planning.debug.charts`，按消息体自带 chart 列表自动渲染曲线、polygon 与图例，普通面板单列并带纵向滚动条、全屏后三列，单图高度最小 300px；`Latency` 继续展示 planning 与 control 的耗时拆分曲线
