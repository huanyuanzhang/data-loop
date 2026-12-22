---
status: draft
owner: AI
source_paths:
  - dump/0278-pnc_ref_lines.json
  - dump/0279-pnc_debug_marker.json
last_updated: 2026-07-06
---

# 参考线可视化

PNC 参考线（Reference Lines）的 3D 可视化，展示高精地图/路由模块生成的引导线几何。

## 数据类型

- `planning_msgs.msg.ReferenceLines` → SceneUpdate（0278，原始数据）
- `visualization_msgs.msg.MarkerArray` → SceneUpdate（0279，ROS 标准 Marker）

## viz/ref_lines（从 planning_msgs.msg.ReferenceLines 转换）

Topic: `/pnc/ref_lines`，包含 5 条参考线。

### 数据规模

| 参考线 | 点数 | 覆盖范围 |
|--------|------|----------|
| line 0 | ~500 | x: -94 到 ~+85（约 180m） |
| line 1-4 | ~500 每条 | 类似范围 |

### Marker 结构

| ns | type | 用途 | 数据来源 |
|----|------|------|----------|
| current_lane | 4 LINE_STRIP | 主参考线几何 | `reference_lines[0].reference_points[]` |
| other_lane | 4 LINE_STRIP | 候选参考线几何 | `reference_lines[i>0].reference_points[]` |
| refline_turn | 2 SPHERE + 0 ARROW | 变道/转向提示球和方向箭头 | `reference_lines[i].turn_point / turn_signal / turn_theta` |

### 配色方案

```yaml
current_lane:
  color: {r: 0.85, g: 0.34, b: 0.34, a: 0.76}
  scale: {x: 0.25, y: 0.25, z: 0.25}
other_lane:
  color: {r: 0.56, g: 0.35, b: 0.35, a: 0.50}
  scale: {x: 0.18, y: 0.18, z: 0.18}
refline_turn:
  color: {r: 1.0, g: 0.65, b: 0.0, a: 1.0}
  scale: {x: 2.0, y: 2.0, z: 2.0}
  arrow_color: {r: 1.0, g: 0.65, b: 0.0, a: 1.0}
  arrow_length: 5.0
  arrow_shaft_diameter: 0.5
```

**设计理由**:
- 当前车道参考线参考 Dreamview Plus 的 `planning_reference_line`，改成更深的暖红主线
- 其他候选参考线保持同色系但降饱和，统一使用不透明线条，避免深色主题下消失
- `turn_point + turn_signal + turn_theta` 额外生成橙色球体和侧向箭头，对齐 RViz 在左/右变道提示时的视觉语义

### reference_line 元数据字段

| 字段 | 含义 | 示例值 |
|------|------|--------|
| id | 参考线 ID | - |
| length | 参考线长度 | m |
| type | 参考线类型 | - |
| turn_signal | 转向灯关联 | 0 |
| turn_point | 转向点坐标 | {x, y} |
| turn_theta | 转向角度 | 弧度 |

### 变道/转向提示生成规则

- 仅当 `turn_signal != 0` 且 `turn_point.{x,y}` 为有效数值时生成提示 marker
- `turn_signal = 1` 时箭头朝 `turn_theta + π/2`
- `turn_signal = 2` 时箭头朝 `turn_theta - π/2`
- 球体与箭头共用橙色，视觉上与 RViz 的 lead-vehicle refline turn marker 对齐

## viz/debug_marker_refline（从 MarkerArray 直接转换）

Topic: `/pnc/debug_marker`，ROS 标准 MarkerArray 格式的参考线。

### Marker 结构

| ID | ns | type | action | 用途 | 点数 |
|----|----|------|--------|------|------|
| 0 | "" | 0 | 3 | DELETEALL | 0 |
| 1 | refline | 4 | 0 | LINE_STRIP 参考线 0 | 501 |
| 2 | refline | 8 | 0 | SPHERE_LIST 占位（空） | 0 |
| 3 | refline | 4 | 0 | LINE_STRIP 参考线 1 | 501 |
| 4 | refline | 8 | 0 | SPHERE_LIST 占位（空） | 0 |
| 5 | refline | 4 | 0 | LINE_STRIP 参考线 2 | 501 |
| 6 | refline | 8 | 0 | SPHERE_LIST 占位（空） | 0 |
| 7 | refline | 4 | 0 | LINE_STRIP 参考线 3 | 430 |
| 8 | refline | 8 | 0 | SPHERE_LIST 占位（空） | 0 |

### 配色方案

```yaml
refline LINE_STRIP:
  color: {r: 1, g: 1, b: 1, a: 0.5}    # 与 ref_lines 一致
  scale: {x: 0.1, y: 0.1, z: 0.1}       # 参考原始 Marker scale
```

> debug_marker 中的 SPHERE_LIST 均为空（0 points），可能是规划模块预留的离散点显示开关。

## ref_lines vs debug_marker 重复处理策略

两者包含相同的参考线几何数据，但来自不同 topic 和消息格式：

| 维度 | ref_lines (0278) | debug_marker (0279) |
|------|-----------------|---------------------|
| 消息类型 | 自定义 `ReferenceLines` | 标准 `MarkerArray` |
| 参考线数 | 5 | 4（+4 个空 SPHERE_LIST） |
| 元数据 | id, length, type, turn_signal, turn_point, turn_theta | 无 |
| 渲染选择 | **主渲染源**（含变道提示几何） | 备选（如不想做自定义消息转换） |

**选择策略**：优先使用 `ref_lines` 做渲染（数据更完整），`debug_marker` 作为 ROS 标准格式可直接复用 MarkerArray 转换逻辑。

## 清空机制

- ref_lines：`_prevIds` 清除上一帧 LINE_STRIP 和 TEXT 实体
- debug_marker：首 marker action=3 (DELETEALL) 清除上一帧

## 与其他可视化的关系

| 关联模块 | 关系 |
|----------|------|
| planning_trajectory | 规划路径基于参考线（通常是 line 0）生成 |
| em_lanes (visualconfig) | em_lanes 是感知侧的车道线，ref_lines 是地图/路由侧的引导线，互补 |
| routing (visualconfig) | 路由终点标记在参考线上，参考线引导至目的地 |
