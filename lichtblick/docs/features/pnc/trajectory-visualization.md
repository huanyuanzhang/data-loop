---
status: draft
owner: AI
source_paths:
  - dump/0030-pnc_control_predicted_trajectory_topic.json
last_updated: 2026-05-28
---

# 预测/重采样轨迹可视化

MPC 控制器输出的重采样轨迹与控制匹配点的 3D 可视化。

## 数据类型

- `visualization_msgs.msg.MarkerArray` → SceneUpdate

## viz/predicted_trajectory

Topic: `/pnc/control/predicted_trajectory_topic`，ROS 标准 MarkerArray。

### Marker 结构

| ID | ns | type | action | 用途 | 点数 |
|----|----|------|--------|------|------|
| 0 | "" | 0 | 3 | DELETEALL | 0 |
| 1 | matched_point_marker | 8 | 0 | SPHERE_LIST 当前定位匹配点 | 1 |
| 2 | resample_trajectory | 4 | 0 | LINE_STRIP 重采样轨迹 | 31 |

### 配置

```yaml
# Marker ID 1 — 匹配点
matched_point_marker:
  type: 8          # SPHERE_LIST
  color: {r: 0, g: 1, b: 1, a: 1.0}     # 青色
  scale: {x: 0.2, y: 0.2, z: 0.2}
  frame_id: "vehicle"

# Marker ID 2 — 重采样轨迹
resample_trajectory:
  type: 4          # LINE_STRIP
  color: {r: 1, g: 0, b: 0, a: 1.0}     # 红色
  scale: {x: 0.1, y: 0.1, z: 0.1}
  frame_id: "vehicle"
```

### 匹配点坐标

```
x: 8.520e-7, y: -0.00079, z: 0  # 几乎在原点 — 自车刚启动或静止
```

### 重采样轨迹概况

31 个点，x 从 0 到 84.7m（覆盖约 85m），y 从 0 渐变到 -0.73m（车辆前方偏左）。

轨迹曲率特征：
- x: 0-20m 区间 y 变化平缓（接近直线）
- x: 20-50m 区间 y 加速向左偏移
- x: 50-85m 区间 y 偏移趋于线性（-0.3 到 -0.73）

**设计理由**:
- 红色高亮：这是 MPC 实际计算的控制参考轨迹，与绿色规划轨迹区分
- 青色匹配点：表示当前定位在轨迹上的投影位置
- 线宽 0.1：适中，不与其他 LINE_STRIP 混淆
- `/pnc/control_debug` converter 输出 `z=0`，与 rviz_data_bridge 的实际 MarkerArray 一致

## 与其他轨迹的对比

| 轨迹类型 | Topic | 颜色 | 点数 | 覆盖范围 | 来源 |
|----------|-------|------|------|----------|------|
| 规划轨迹 | /pnc/planning | 绿色渐变 | 119 | ~110m | 规划模块 |
| 重采样轨迹 | /pnc/control/predicted_trajectory_topic | 红色 | 31 | ~85m | MPC Solver |
| 控制调试轨迹 | /pnc/control_debug | 红/绿/蓝轨迹 + 绿/青匹配点 | 31 | ~85m | control 模块 |

> `/pnc/control_debug` 的 converter 已按 rviz_data_bridge 输出对齐，重采样轨迹和 predicted_trajectory_topic 同色同坐标。

## 清空机制

- ID 0 DELETEALL 清除上一帧所有 Marker

## 与其他可视化的关系

| 关联模块 | 关系 |
|----------|------|
| planning_trajectory | 规划轨迹 → MPC 重采样 → predicted_trajectory |
| control_debug | 同源数据，不同 topic，调试用 |
| control_overlay | 匹配点反映当前控制定位状态 |