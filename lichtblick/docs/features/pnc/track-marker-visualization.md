---
status: draft
owner: AI
source_paths:
  - dump/0273-pnc_track_marker.json
last_updated: 2026-05-28
---

# 轨迹标记可视化

PNC 轨迹标记（Track Marker）的 3D 可视化。

## 数据类型

- `visualization_msgs.msg.MarkerArray` → SceneUpdate

## viz/track_marker

Topic: `/pnc/track_marker`

### 当前状态

本帧仅包含 DELETEALL（ID 0, action=3），无实际 Marker 数据。说明当前帧没有轨迹标记输出。

### 预期配置（有数据时）

```yaml
# 预期 Marker 结构（需有实际数据帧确认）
track_marker_line:
  type: 4                  # LINE_STRIP（推测）
  ns: "track"
  color: {r: 1, g: 1, b: 0, a: 0.8}     # 黄色（推测）
  scale: {x: 0.15, y: 0.15, z: 0.15}
  frame_id: "vehicle"

track_marker_points:
  type: 8                  # SPHERE_LIST（推测）
  ns: "track_points"
  color: {r: 1, g: 1, b: 0, a: 0.6}     # 黄色半透明
  scale: {x: 0.15, y: 0.15, z: 0.15}
```

### 设计原则

1. **黄色系**区别于规划轨迹（绿色）/ 控制轨迹（红色）/ 参考线（白色）
2. **透明度 0.6-0.8**确保不遮挡主轨迹，但仍可辨识
3. 预留文本标签显示轨迹元数据（长度、速度等）

## 清空机制

- ID 0 DELETEALL 清除上一帧所有 Marker

## 局限

- 当前无有效数据帧，上述配置为推测，需等待含实际标记点的数据帧验证
- 轨迹标记的具体语义（跟踪目标轨迹 vs 历史轨迹）待确认

## 与其他可视化的关系

| 关联模块 | 关系 |
|----------|------|
| predicted_trajectory | track_marker 可能是跟踪 predicted_trajectory 的实际执行标记 |
| planning_trajectory | 也可能是跟踪 planning_trajectory 的执行进度标记 |