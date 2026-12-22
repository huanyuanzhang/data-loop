---
status: draft
owner: AI
source_paths:
  - dump/0272-debug_tool_viz_planning_debug.json
  - dump/0274-debug_tool_planning_overlay.json
last_updated: 2026-05-28
---

# 规划路径/轨迹/虚拟墙可视化

本文档整理规划模块输出的路径、轨迹、虚拟墙等 3D Marker 可视化原则。

> Overlay 文本信息见 [overlay-text-principles.md](./overlay-text-principles.md) 的 planning_overlay 部分

## 数据类型

**datatype**: `visualization_msgs.msg.MarkerArray`

---

## viz/planning_debug - 规划调试可视化

**Topic**: `/debug_tool/viz/planning_debug`

### Marker 结构概览

| ID | ns | type | 用途 |
|----|----|----|------|
| 0 | "" | 0 | DELETEALL |
| 1 | path | 7 (SPHERE_LIST) | 规划参考路径点（带渐变色） |
| 2 | traj | 4 (LINE_STRIP) | 规划轨迹线（速度渐变蓝→红） |
| 3 | parking_space | 4 | 泊车位（空数据） |
| 4 | virtual_wall | 1 (CUBE) | 虚拟墙（决策边界） |
| 5-6 | virtual_wall_info | 9 (TEXT_VIEW_FACING) | 虚拟墙信息标签 |

---

## path - 参考路径点

### 配置

```yaml
ns: "path"
id: 1
type: 7               # SPHERE_LIST（点序列）

points:                # 约110个点
  - {x: 0, y: 0, z: 0}
  - {x: 0.23, y: 0, z: 0}
  - {x: 110.99, y: -1.41, z: 0}

colors:                # 每点独立颜色（渐变）
  - {r: 0, g: 1, b: 1, a: 0.85}    # 起点：青色
  - {r: 0.01, g: 0.99, b: 1, a: 0.85}
  - ...
  - {r: 1, g: 0, b: 1, a: 0.85}    # 终点：紫色

scale:
  x: 0.35
  y: 0.35
  z: 0.35              # 点大小
```

### 渐变色原理

```
起点 → 终点
青色(0,1,1) → 紫色(1,0,1)

渐变过程：
  r: 0 → 1     (递增)
  g: 1 → 0     (递减)
  b: 1 → 1     (不变)
  a: 0.85      (固定)
```

**设计理由**：
1. **青→紫渐变**：表示时间/距离推进，直观理解路径延伸
2. **SPHERE_LIST**：每个点可视化，便于检查路径连续性
3. **透明度0.85**：高可见性但不遮挡背景

---

## traj - 规划轨迹线

### 配置

```yaml
ns: "traj"
id: 2
type: 4               # LINE_STRIP

points:                # 约110个点（与 path 对应）
  - {x: 0, y: 0, z: 0}
  - {x: 0.31, y: 0, z: 0}
  - ...

colors:                # 每点按速度着色（蓝→红）
  - {r: 0.16, g: 0.42, b: 1.0, a: 0.72}   # 低速段偏蓝
  - ...
  - {r: 1.0, g: 0.2, b: 0.08, a: 0.72}    # 高速段偏红

scale:
  x: 1.3
  y: 0
  z: 0                 # 线宽度
```

### traj 与 path 对比

| 项目 | path | traj |
|------|------|------|
| type | SPHERE_LIST | LINE_STRIP |
| 渐变色 | 青→紫 | 蓝→红（按速度 0→35 m/s） |
| 透明度 | 0.85 | 0.72 |
| scale | 0.35（点） | 1.3（线宽） |
| 用途 | 参考路径点 | 规划轨迹线 |

**设计理由**：
- **颜色区分**：path 青-purple 表示空间推进 vs traj 蓝-红表示速度变化，区分参考与实际
- **速度渐变**：低速点蓝色，高速点红色，直观反映轨迹上的速度规划
- **线宽差异**：traj 线更宽（1.3），突出实际轨迹
- **透明度差异**：traj 72% vs path 85%，traj 为背景参考

---

## virtual_wall - 虚拟墙

### 配置

```yaml
ns: "virtual_wall"
id: 4
type: 1               # CUBE

pose:
  position: {x: 52.54, y: -0.31, z: 0}
  orientation:
    z: -0.0061         # 朝向调整
    w: 0.9999

scale:
  x: 0.2               # 墙厚度
  y: 6                 # 墙宽度
  z: 4                 # 墙高度

color:
  r: 0
  g: 1                 # 绿色
  b: 0
  a: 0.4               # 40% 透明度
```

### virtual_wall_info 标签

```yaml
ns: "virtual_wall_info"
type: 9               # TEXT_VIEW_FACING

# 标签1: 决策类型
id: 5
pose: {x: 52.54, y: -2.11, z: 0}
scale: {z: 1}
text: "FOLLOW"

# 标签2: 详细信息
id: 6
pose: {x: 52.54, y: -2.71, z: 0}
scale: {z: 0.2}
text: |
  FOLLOW_x:52.538247
  FOLLOW_y:-0.308408
  id:1
```

### 虚拟墙展示原则

1. **绿色半透明**：绿色表示"可穿越"或"跟车"决策，40% 透明度
2. **位置对应障碍物**：virtual_wall 位置与 target_obs_id 对应
3. **双层标签**：
   - 第一层：决策类型（FOLLOW, STOP, YIELD 等）
   - 第二层：详细坐标 + 障碍物 ID
4. **尺寸标准化**：厚度 0.2m，宽度 6m，高度 4m
5. **朝向调整**：orientation.z 微调使墙面向自车

---

## 虚拟墙决策类型

| 决策 | text 内容 | 含义 |
|------|----------|------|
| FOLLOW | "FOLLOW" | 跟车行驶 |
| STOP | "STOP" | 停止决策 |
| YIELD | "YIELD" | 让行决策 |
| NUDGE | "NUDGE" | 绕行决策 |
| PARKING | "PARKING" | 泊车决策 |

---

## parking_space - 泊车位

```yaml
ns: "parking_space"
id: 3
type: 4               # LINE_STRIP
scale: {x: 0.3, y: 0.3, z: 0.3}
color:
  r: 0.3
  g: 1
  b: 0.3               # 浅绿色
  a: 0.5
points: []            # 示例为空（无泊车场景时）
```

---

## 路径/轨迹点分布

- **点数**：约 110 个
- **覆盖范围**：0m 至约 111m（向前约 110m）
- **间隔**：约 1m（path）或 1.5m（traj）

对比：
- **prediction trajectory**: 约 12 个点，间隔 6m，覆盖约 70m
- **planning path/traj**: 约 110 个点，间隔 1m，覆盖约 110m

**理由**：规划轨迹更精细，每米一个点便于控制模块跟踪。

---

## 清空机制

第一个 Marker 为 DELETEALL (id=0, action=3)。

---

## 与其他可视化的关系

| 可视化 | 用途 | 关系 |
|--------|------|------|
| viz/em_lanes | 道路结构 | 背景/参考 |
| viz/planning_debug | 规划输出 | 主内容 |
| prediction/viz/traj | 物体预测 | 叠加在规划轨迹上 |
| planning_overlay | 文本信息 | 补充场景/决策说明 |

> 车道线详见 [lane-path-visualization.md](./lane-path-visualization.md)
> 预测轨迹详见 [perception-prediction-visualization.md](./perception-prediction-visualization.md)
> Overlay 文本详见 [overlay-text-principles.md](./overlay-text-principles.md)