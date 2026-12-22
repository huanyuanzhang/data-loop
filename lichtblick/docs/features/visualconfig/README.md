---
status: draft
owner: AI
source_paths:
  - dump/0001-debug_tool_safety_monitor_overlay.json
  - dump/0005-debug_tool_chassis_overlay.json
  - dump/0008-debug_tool_safety_control_overlay.json
  - dump/0028-debug_tool_control_overlay.json
  - dump/0274-debug_tool_planning_overlay.json
  - dump/0004-debug_tool_viz_ego_model.json
  - dump/0055-debug_tool_viz_lead_vehicle_model.json
  - dump/0042-debug_tool_perception_viz_object.json
  - dump/0053-debug_tool_prediction_viz_traj.json
  - dump/0087-debug_tool_viz_em_lanes.json
  - dump/0272-debug_tool_viz_planning_debug.json
  - dump/0006-debug_tool_viz_routing.json
last_updated: 2026-05-29
---

# Debug Tool 可视化配置总览

> 用户帮助文档：[visualconfig 使用说明](../../user-guide/business/3d-visualization/common/debug-tool-config.md)

本文档整理了自动驾驶系统中各模块的 debug_tool 可视化配置原则，分为 Overlay 文本覆盖层和 3D Marker 可视化两大类。

## 架构概览

```
┌─────────────────────────────────────────────────────────────────┐
│                    Debug Tool 可视化体系                          │
├─────────────────────────────────────────────────────────────────┤
│  Overlay 文本层（rviz_overlay_msgs.msg.OverlayText）              │
│  ├── safety_monitor_overlay   → 安全监控状态                      │
│  ├── chassis_overlay           → 定位/车辆状态/前车信息             │
│  ├── safety_control_overlay    → 安全控制决策                      │
│  ├── control_overlay           → 控制命令/执行状态                  │
│  └── planning_overlay          → 规划场景/轨迹类型                 │
├─────────────────────────────────────────────────────────────────┤
│  3D Marker 可视化（visualization_msgs.msg.MarkerArray/Marker）    │
│  ├── viz_ego_model             → 自车 3D 模型                      │
│  ├── viz_lead_vehicle_model    → 前车 3D 模型                      │
│  ├── perception/viz/object     → 感知障碍物 box + info             │
│  ├── prediction/viz/traj       → 预测轨迹 + 物体信息               │
│  ├── viz/em_lanes              → EM 车道线 + 道路边界              │
│  ├── viz/planning_debug        → 规划路径/轨迹/虚拟墙              │
│  └── viz/routing               → 路由终点标记                      │
└─────────────────────────────────────────────────────────────────┘
```

## 子文档路由

| 文档                                                                               | 内容                           | 数据来源                                                                                           |
| ---------------------------------------------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------- |
| [overlay-text-principles.md](./overlay-text-principles.md)                         | 文本覆盖层展示原则             | safety_monitor_overlay, chassis_overlay, safety_control_overlay, control_overlay, planning_overlay |
| [vehicle-model-visualization.md](./vehicle-model-visualization.md)                 | 车辆 3D 模型可视化             | viz_ego_model, viz_lead_vehicle_model                                                              |
| [perception-prediction-visualization.md](./perception-prediction-visualization.md) | 感知物体与预测轨迹             | perception/viz/object, prediction/viz/traj                                                         |
| [lane-path-visualization.md](./lane-path-visualization.md)                         | 车道线与道路边界               | viz/em_lanes                                                                                       |
| [planning-trajectory-visualization.md](./planning-trajectory-visualization.md)     | 规划路径/轨迹/虚拟墙           | viz/planning_debug, planning_overlay                                                               |
| [routing-visualization.md](./routing-visualization.md)                             | 路由终点标记                   | viz/routing                                                                                        |
| [safety-control-visualization.md](./safety-control-visualization.md)               | 安全监控与控制                 | safety_monitor_overlay, safety_control_overlay                                                     |
| [subtopic.md](./subtopic.md)                                                       | Topic 子元素展开与显隐控制原理 | Markers.ts, TopicMarkers.ts, laneAndPathConverters.ts                                              |

## 设计决策表

| 决策项           | 选择                                                  | 理由                                 |
| ---------------- | ----------------------------------------------------- | ------------------------------------ |
| Overlay 文字颜色 | RGB(0.96, 0.22, 0.06) 红色调                          | 高对比度，便于在 RViz 中识别关键状态 |
| Overlay 字体大小 | 12-13px                                               | 兼顾可读性与信息密度                 |
| 车辆模型颜色     | 自车: 红色(0.5透明), 前车: 绿色/白色                  | 区分主体与目标对象                   |
| 车道线颜色       | 白色半透明(其他车道), 红色半透明(中心线), 红/蓝(边界) | 层次分明，突出当前车道               |
| 轨迹渐变色       | 青色→紫色渐变                                         | 表示时间/距离推进                    |

## 公共属性约定

### OverlayText 公共属性

```yaml
action: 0 # ADD/UPDATE
width: 200 # 固定宽度
height: 20-40 # 根据内容调整
text_size: 12-13 # 字体大小
fg_color: # 前景色（红色系）
  r: 0.96
  g: 0.22
  b: 0.06
  a: 1.0
bg_color: null # 无背景色，透明叠加
```

### Marker 公共属性

```yaml
frame_id: "vehicle" # 均以车辆坐标系为基准
frame_locked: false # 不锁定帧
lifetime: null # 持续显示
action: 0 # ADD (action=3 为 DELETE_ALL 用于清空)
```

## 后续维护要点

1. **新增 debug_tool**：按语义归属添加到对应子文档，或新建子文档并在本 README 中注册
2. **属性变更**：同步更新公共属性约定表和对应子文档
3. **Topic 命名**：遵循 `/debug_tool/<module>/<type>` 或 `/debug_tool/<type>` 格式
