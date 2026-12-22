---
status: draft
owner: AI
source_paths:
  - dump/0042-debug_tool_perception_viz_object.json
  - dump/0053-debug_tool_prediction_viz_traj.json
last_updated: 2026-05-28
---

# 感知物体与预测轨迹可视化

本文档整理感知障碍物和预测轨迹的 3D Marker 可视化原则。

## 数据类型

**datatype**: `visualization_msgs.msg.MarkerArray`

---

## 感知物体 perception/viz/object

**Topic**: `/debug_tool/perception/viz/object`

### Marker 结构

| ID | ns | type | 用途 |
|----|----|----|------|
| 0 | "" | 0 | DELETE_ALL 清空 |
| 1 | object_model | 1 (CUBE) | 障碍物 3D 模型 |
| 2 | object_info | 9 (TEXT_VIEW_FACING) | 障碍物 ID 标签 |

### object_model 配置

```yaml
header:
  frame_id: "vehicle"
ns: "object_model"
id: 1
type: 1               # CUBE

pose:
  position: {x: 91.01, y: -0.53, z: 0}   # 相对自车位置
  orientation:
    x: 0
    y: 0
    z: 0.0013          # 航向角偏转
    w: 0.9999

scale:
  x: 18.1              # 长度 (约18m，卡车类)
  y: 2.55              # 宽度
  z: 3.35              # 高度

color:
  r: 1
  g: 1
  b: 1                 # 白色
  a: 0.2               # 20% 透明度（很低）
```

### object_info 配置

```yaml
header:
  frame_id: "vehicle"
ns: "object_info"
id: 2
type: 9               # TEXT_VIEW_FACING

pose:
  position: {x: 91.01, y: -0.53, z: 0}   # 与 object_model 同位置

scale:
  z: 0.6               # 文字高度

color:
  r: 1
  g: 1
  b: 1
  a: 0.2

text: "id:1\n"        # 障碍物 ID
```

### 感知展示原则

1. **白色低透明度**：白色 (1,1,1) + 20% 透明度，不干扰主要场景
2. **ID 标签同位置**：TEXT_VIEW_FACING 在物体上方，始终面向视角
3. **航向角同步**：orientation.z 表示物体朝向偏转
4. **真实尺寸**：scale 对应物体实际大小（此例为大卡车 18m）
5. **位置相对**：position 相对于自车坐标系

---

## 预测轨迹 prediction/viz/traj

**Topic**: `/debug_tool/prediction/viz/traj`

### Marker 结构

| ID | ns | type | 用途 |
|----|----|----|------|
| 0 | "" | 0 | DELETEALL |
| 1 | object_trajectory | 4 (LINE_STRIP) | 预测轨迹线 |
| 2 | object_model | 1 (CUBE) | 物体 3D 模型 |
| 3 | object_info | 9 (TEXT_VIEW_FACING) | 详细信息标签 |

### object_trajectory 配置（轨迹线）

```yaml
header:
  frame_id: "vehicle"
ns: "object_trajectory"
id: 1
type: 4               # LINE_STRIP

points:                # 轨迹点序列（12个点）
  - {x: 91.01, y: -0.53, z: 0}
  - {x: 97.12, y: -0.54, z: 0}
  - {x: 103.24, y: -0.55, z: 0}
  - ...                # 每点约6m间隔

scale:
  x: 0.7
  y: 0.7
  z: 0.7               # 线宽度

colors:
  - {r: 0.16, g: 0.42, b: 1.0, a: 0.52}   # 低速段偏蓝
  - {r: 1.0, g: 0.2, b: 0.08, a: 0.52}    # 高速段偏红
color:
  r: 0.01
  g: 0.82
  b: 0.76
  a: 0.52               # 作为渐变轨迹统一透明度
```

### object_model 配置（预测物体）

```yaml
ns: "object_model"
id: 2
type: 1               # CUBE

pose:
  position: {x: 91.01, y: -0.53, z: 0}
  orientation: {同感知orientation}

scale:
  x: 18.1
  y: 2.55
  z: 3.35

color:
  r: 0
  g: 1                 # 绿色（区别于感知白色）
  b: 0
  a: 0.7               # 70% 透明度
```

### object_info 配置（详细标签）

```yaml
ns: "object_info"
id: 3
type: 9               # TEXT_VIEW_FACING

scale:
  z: 0.5               # 文字高度

color:
  r: 1
  g: 1
  b: 1
  a: 1                 # 完全不透明

text: |
  id:1
  type:VEHICLE st_type:ST_BARRIER_TRIANGLE
  x:91.010 y:-0.531
  heading:0.003 v:12.227
  length:18.100 width:2.550
  maneuver_type:STRAIGHT
  maneuver_pr:0.705
```

### 预测展示原则

1. **轨迹 LINE_STRIP**：用 type=4 绘制连续轨迹线
2. **轨迹颜色按速度渐变**：复用 planning `traj` 的蓝→红映射，低速更冷、高速更热
3. **物体颜色区分**：绿色 (0,1,0) vs 感知白色，表示预测模块输出
4. **透明度分层**：
   - 感知物体: 20%（背景层）
   - 预测物体: 70%（强调层）
   - 预测轨迹: 60%（中等）
   - 信息标签: 100%（最清晰）
5. **轨迹点间隔**：约6m，反映预测时间步长
6. **信息标签内容丰富**：
   - 基础信息：id, type, st_type
   - 位置信息：x, y, heading
   - 动态信息：v, length, width
   - 行为预测：maneuver_type, maneuver_pr（概率）

---

## 感知与预测对比表

| 项目 | 感知 perception | 预测 prediction |
|------|-----------------|-----------------|
| 物体颜色 | 白色 (1,1,1) | 绿色 (0,1,0) |
| 物体透明度 | 0.2 | 0.7 |
| 轨迹线 | 无 | LINE_STRIP 蓝→红速度渐变 |
| 信息标签 | 仅 id | id+type+位置+动态+行为 |
| 标签透明度 | 0.2 | 1.0 |
| ns命名 | object_model, object_info | object_trajectory, object_model, object_info |

---

## 信息标签字段释义

| 字段 | 示例值 | 说明 |
|------|--------|------|
| id | 1 | 障碍物唯一标识 |
| type | VEHICLE | 物体类型 |
| st_type | ST_BARRIER_TRIANGLE | 子类型/形状 |
| x, y | 91.010, -0.531 | 相对自车位置 |
| heading | 0.003 | 航向角(rad) |
| v | 12.227 | 速度(m/s) |
| length, width | 18.100, 2.550 | 物体尺寸 |
| maneuver_type | STRAIGHT | 预测行为类型 |
| maneuver_pr | 0.705 | 行为预测概率 |

---

## 清空机制

同其他 MarkerArray，第一个 Marker 为 DELETEALL (id=0, action=3)。

> 车辆模型详见 [vehicle-model-visualization.md](./vehicle-model-visualization.md)
> 公共属性约定见 [README.md](./README.md#公共属性约定)
