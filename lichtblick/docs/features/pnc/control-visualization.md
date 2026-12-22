---
status: draft
owner: AI
source_paths:
  - dump/0026-pnc_control.json
  - dump/0027-pnc_control_debug.json
  - dump/0065-v2v_pnc_control.json
last_updated: 2026-08-13
---

# 控制可视化

PNC 控制模块的 Overlay 文本与 3D 调试可视化。

## 数据类型

- `control_msgs.msg.Control` → `visualization_msgs.msg.MarkerArray` 文本 marker（0026, 0065）
- `control_msgs.msg.ControlDebug` → `visualization_msgs.msg.MarkerArray` 3D marker（0027）

## control_overlay

Topic: `/pnc/control`，显示控制指令与车辆状态。

### 配置

```yaml
topic: /pnc/control
action: 0
width: 640
height: 40
text_size: 12
fg_color: {r: 0.96, g: 0.22, b: 0.06, a: 1.0}
bg_color: {r: 0, g: 0, b: 0, a: 0.5}
```

### text 排版

```
PNC Control | accel:X m/s² speed:X m/s (X km/h) | steer:X° rate:X°/s
torque:X Nm decel:X | gear:X turn:X mass:X kg | error_code:X seq:X
```

### 字段释义

| 字段 | 含义 | 示例值 | 说明 |
|------|------|--------|------|
| acceleration | 加速度 | -0.013 | m/s² |
| speed | 车速 | 15.44 | m/s，同时显示 km/h |
| steering | 转向角 | -21.5 | 度 |
| steering_rate | 转向速率 | 495 | 度/s |
| wheel_torque | 轮边扭矩 | 6760 | Nm |
| decelerate | 减速度 | 0 | m/s² |
| gear_position | 档位 | 4 | 0=P, 1=R, 2=N, 4=D |
| turn_signal | 转向灯 | 0 | 0=OFF, 1=LEFT, 2=RIGHT |
| vehicle_mass | 车辆质量 | 45317 | kg |
| error_code | 错误码 | 0 | |

## control_debug_marker

Topic: `/pnc/control_debug`。当前 converter 未注册，默认不在 PNC 3D 布局中显示；重新注册并确认数据源后，才通过 converter 输出与 rviz_data_bridge
`/pnc/control/predicted_trajectory_topic` 一致的 MarkerArray。

### 配置

```yaml
topic: /pnc/control_debug
convertTo: visualization_msgs.msg.MarkerArray
```

### Marker 结构

| ID | ns | type | 用途 | 数据字段 |
|----|----|------|------|----------|
| 1 | matched_position_point_marker | 8 POINTS | 位置匹配点 | position_match_point |
| 2 | matched_point_marker | 8 POINTS | 时间匹配点 | time_match_point 触发，坐标与 RViz 一致使用 position_match_point |
| 3 | planning_trajectory | 4 LINE_STRIP | 规划轨迹 | planning_trajectory[] |
| 4 | resample_trajectory | 4 LINE_STRIP | 重采样轨迹 | resample_trajectory[] |
| 5 | predicted_trajectory | 4 LINE_STRIP | 预测轨迹 | predicted_trajectory[] |

### 配色方案

```yaml
matched_position_point_marker:
  color: {r: 0, g: 1, b: 0, a: 1.0}
  scale: {x: 0.2, y: 0.2, z: 0.2}
matched_point_marker:
  color: {r: 0, g: 1, b: 1, a: 1.0}
  scale: {x: 0.2, y: 0.2, z: 0.2}
planning_trajectory:
  color: {r: 0, g: 1, b: 0, a: 1.0}
  scale: {x: 0.1, y: 0.1, z: 0.1}
resample_trajectory:
  color: {r: 1, g: 0, b: 0, a: 1.0}
  scale: {x: 0.1, y: 0.1, z: 0.1}
predicted_trajectory:
  color: {r: 0, g: 0, b: 1, a: 1.0}
  scale: {x: 0.1, y: 0.1, z: 0.1}
```

**设计理由**:
- 与 rviz_data_bridge `planning_debug_tool.cpp` 的活跃输出保持完全一致
- 位置匹配点为绿色，时间匹配点为青色，规划轨迹为绿色，重采样轨迹为红色，预测轨迹为蓝色
- `matched_point_marker` 沿用 RViz 当前的 `position_match_point` 坐标，两套工具显示一致

### 数据说明

该 converter 已注册到 `builtinMessageConverters`。`planning_trajectory`、`resample_trajectory`、`predicted_trajectory`
按原始 (x, y) 输出，z=0；两个匹配点按 RViz 条件输出，z=0。

## v2v_control_overlay

Topic: `/v2v/pnc/control`，显示他车控制指令。

### 配置

```yaml
topic: /v2v/pnc/control
width: 640
height: 20
fg_color: {r: 0.8, g: 0.4, b: 1.0, a: 1.0}  # 紫色区分
```

### text 排版

```
V2V[E2521_2220] Control | steer:X° accel:X speed:X | gear:X error_code:X
```

> V2V 数据无 debug 子字段，仅显示基本控制指令。

## 控制链路

```
safety_monitor → safety_control → control → vehicle actuators
                                      ↓
                              control_debug (轨迹可视化)
```

mpc_sl_debug 中的 `resample_trajectory` 与 control_debug 中的 `resample_trajectory` 数据一致（同一消息的不同路径），MPC Solver 在两者之前完成轨迹重采样。

## 清空机制

- control Overlay：每帧新消息覆盖旧文本
- control_debug 3D Marker：每帧 ID 0 DELETEALL 清除上一帧 Marker

## 与其他可视化的关系

| 关联模块 | 关系 |
|----------|------|
| safety_control_overlay | safety_control 下发 decelerate/steering 等指令 |
| planning | 规划输出作为 control MPC 的参考输入 |
| predicted_trajectory_topic | control_debug 的 resample_trajectory 与 0030 的 resample_trajectory 数据相同 |
