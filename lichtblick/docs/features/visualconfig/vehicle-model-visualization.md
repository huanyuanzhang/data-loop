---
status: draft
owner: AI
source_paths:
  - dump/0004-debug_tool_viz_ego_model.json
  - dump/0055-debug_tool_viz_lead_vehicle_model.json
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/EgoVehicles.ts
last_updated: 2026-09-07
---

# 车辆模型 3D 可视化

本文档整理自车模型和前车模型的 3D Marker 可视化原则。

## 数据类型

** datatype**: `visualization_msgs.msg.MarkerArray`

## 自车模型 viz_ego_model

**Topic**: 历史 RViz 为 `/debug_tool/viz/ego_model`；当前前端在 3D renderer 内部派生显示名为 `ego_model`

### Marker 结构

| ID | ns | type | 用途 |
|----|----|----|------|
| 0 | "" | 0 (ARROW) | action=3, DELETE_ALL 清空命令 |
| 1 | "tractor" | 1 (CUBE) | 自车 3D 立方体模型 |

### 自车 CUBE 配置

```yaml
header:
  frame_id: "vehicle"
ns: "tractor"
id: 1
type: 1               # CUBE
action: 0             # ADD

pose:
  position: {x: 2.5335, y: 0, z: 0}    # 车辆中心偏前
  orientation: {x: 0, y: 0, z: 0, w: 1}

scale:
  x: 7.975             # 长度 (约8m)
  y: 2.55              # 宽度 (约2.5m)
  z: 3.95              # 高度 (约4m)

color:
  r: 1
  g: 0
  b: 0                 # 红色
  a: 0.5               # 50% 透明度
```

### 展示原则

1. **坐标系基准**：以 `vehicle` 坧为基准，便于叠加在定位坐标系上
2. **位置偏移**：position.x=2.5335 表示模型中心相对于车辆参考点偏前（车头方向）
3. **尺寸真实**：scale 对应实际车辆尺寸（长×宽×高）
4. **红色半透明**：红色高对比度，50% 透明度避免遮挡内部细节
5. **命名约定**：`ns: "tractor"` 区分主车与其他车辆

### 前端派生策略

默认自动驾驶布局中的 Drive / Perception / PNC 3D 面板现在使用前端本地派生的 `ego_model` 显示层，不再依赖后端发布 `/debug_tool/viz/ego_model`：

1. **前端本地派生**：`EgoVehicles.ts` 在前端订阅自车 `/hmi/vehicle_config` 和 `/perception/em/inner/lidar_trailer_detection`，直接向 `Markers` 渲染链注入兼容的 `MarkerArray`
2. **显示名已去掉 debug_tool**：面板设置里看到的是 `ego_model`，不再复用 legacy debug topic 名
3. **主车体固定语义**：主车 `tractor` 仍保持 `frame_id="vehicle"`、`pose.x=2.5335`、`scale=(7.975, 2.55, 3.95)`，和原 RViz 语义一致
4. **HMI 定义自车结构**：自车 `/hmi/vehicle_config.vehicle_length` 是整车长度，`towing=1` 表示已挂接；挂车长度由整车长度扣除固定牵引车与铰接尺寸计算。`/v2v/hmi/vehicle_config` 不参与自车显示。
5. **挂车按原始角度组合**：`towing=1` 时始终显示挂车；有效且未超时（1s）的 `lidar_trailer_detection.angle` 只决定铰接角，失效或超时按零角度显示。尚未收到有效 HMI 配置时，保留原有兼容行为：仅在有效检测存在时显示固定尺寸挂车。
6. **本地层持续保活**：即使 `angle` 没变化，`EgoVehicles.ts` 也会持续刷新本地层时间戳，避免被 3D stale-topic 机制在 1 秒后自动隐藏
7. **始终按当前帧取 vehicle 坐标**：本地派生的 `tractor/trailer` marker 使用 `frame_locked=true`，避免 marker 绑在旧消息时间戳上，导致后续 TF 无法回查时整车偶发消失
8. **只在 3D 本地可见**：`ego_model` 不是全局消息流里的真实 topic，因此 Raw Messages 看不到它
9. **旧布局自动升级**：已保存的自动驾驶 3D 布局在迁移时会移除旧 `foxglove.EgoVehicle` custom layer，并把 `/debug_tool/viz/ego_model` 自动迁移为 `ego_model`

---

## 前车模型 viz_lead_vehicle_model

**Topic**: `/debug_tool/viz/lead_vehicle_model`

### Marker 结构

| ID | ns | type | 用途 |
|----|----|----|------|
| 0 | "" | 0 | action=3 DELETE_ALL |
| 1+ | - | - | 前车模型（示例数据为空） |

### 前车模型配置原则（推断）

基于 perception/prediction 中的 object_model 配置：

```yaml
header:
  frame_id: "vehicle"
ns: "lead_vehicle"
type: 1               # CUBE

pose:
  position: {x: <relative_x>, y: <relative_y>, z: 0}
  orientation: {匹配前车航向}

scale:
  x: <前车长度>
  y: <前车宽度>
  z: <前车高度>

color:
  r: 0
  g: 1                 # 绿色（区别于自车红色）
  b: 0
  a: 0.7               # 更高透明度（70%）
```

### 展示原则

1. **颜色区分**：绿色 vs 自车红色，快速区分主体与目标
2. **透明度差异**：前车透明度更高（70%），减少对自车视角遮挡
3. **位置相对**：以自车坐标系计算相对位置
4. **航向同步**：orientation 匹配前车实际航向角

---

## 车辆模型设计决策表

| 决策项 | 自车 | 前车 | 理由 |
|--------|------|------|------|
| 颜色 | 红色 (1,0,0) | 绿色 (0,1,0) | 快速区分主体与目标 |
| 透明度 | 0.5 | 0.7 | 前车更透明避免遮挡 |
| ns命名 | tractor | lead_vehicle | 区分车辆类型 |
| position.x偏移 | 2.5335 | 相对距离 | 自车固定偏移，前车动态更新 |
| scale单位 | 真实尺寸(m) | 真实尺寸(m) | 符合实际车辆大小 |

## 与感知物体的关系

前车模型通常与以下数据关联：

- **perception/viz/object**：感知模块输出的障碍物模型
- **prediction/viz/traj**：预测模块输出的物体+轨迹

当感知检测到前车时：
1. `perception/viz/object` 输出 object_model (type=1 CUBE)
2. `prediction/viz/traj` 输出 object_model + object_trajectory + object_info
3. `viz/lead_vehicle_model` 可能单独输出前车模型（用于 V2V 场景）

> 物体详细信息见 [perception-prediction-visualization.md](./perception-prediction-visualization.md)

## 清空机制

所有 MarkerArray 第一个 Marker 为 DELETE_ALL：

```yaml
id: 0
type: 0               # ARROW (任意类型)
action: 3             # DELETE_ALL
ns: ""
```

**目的**：每次发布前清空上一帧所有 Marker，避免残留。

> 公共属性约定见 [README.md](./README.md#公共属性约定)
