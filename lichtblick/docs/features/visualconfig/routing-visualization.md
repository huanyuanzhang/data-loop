---
status: draft
owner: AI
source_paths:
  - dump/0006-debug_tool_viz_routing.json
last_updated: 2026-05-28
---

# 路由终点可视化

本文档整理路由终点的 3D Marker 可视化原则。

## 数据类型

**datatype**: `visualization_msgs.msg.Marker`

> 注意：这是单个 Marker，不是 MarkerArray

---

## viz/routing - 路由终点标记

**Topic**: `/debug_tool/viz/routing`

### Marker 配置

```yaml
header:
  frame_id: "vehicle"
  timestamp_p: 1779096029402126600
  seq: 2982

ns: ""
id: 0
type: 9               # TEXT_VIEW_FACING
action: 0             # ADD

pose:
  position:
    x: -342.75         # 路由终点 X（相对于起点）
    y: -0.23           # 路由终点 Y
    z: 0
  orientation: {x: 0, y: 0, z: 0, w: 1}

scale:
  x: 0
  y: 0
  z: 3                 # 文字高度（较大）

color:
  r: 1
  g: 0.55              # 橙色
  b: 0
  a: 1                 # 完全不透明

text: "S"             # 路由终点标识（Stop/Start）
```

---

## 展示原则

### 1. 单个 Marker 设计

路由终点使用单个 Marker（非 MarkerArray），因为：
- 路由终点只有一个
- 不需要每帧清空（DELETEALL 机制不适用）
- 状态相对稳定

### 2. TEXT_VIEW_FACING 类型

```yaml
type: 9               # TEXT_VIEW_FACING
```

**特点**：
- 文字始终面向观察者视角
- 无论从哪个角度看都清晰可见
- scale.z 控制文字高度

### 3. 颜色与透明度

```yaml
color:
  r: 1
  g: 0.55              # 橙色（RGB: 255, 140, 0）
  b: 0
  a: 1                 # 100% 不透明
```

**设计理由**：
- **橙色高对比**：区别于车道线（白色/红色）、规划轨迹（青/绿）
- **完全不透明**：路由终点是全局目标，需要最高可见性

### 4. 位置含义

```yaml
position:
  x: -342.75           # 路由终点相对位置
  y: -0.23
```

**解释**：
- `x: -342.75` 表示路由终点在自车后方约 343m（或前方负值表示相对偏移）
- 实际语义取决于路由发布时机（起点/终点）

### 5. 文字标识

```yaml
text: "S"
```

**含义**：
- `"S"` 可能表示 Stop（停止点）或 Start（起点）
- 其他可能的标识：`"E"` (End), `"D"` (Destination), `"R"` (Routing)

---

## 与其他可视化的关系

| 可视化 | 用途 | 关系 |
|--------|------|------|
| viz/routing | 路由终点 | 全局目标 |
| viz/planning_debug | 规划路径 | 局部路径，指向路由终点 |
| viz/em_lanes | 车道线 | 道路结构，路由终点在车道上 |
| planning_overlay | 规划文本 | 包含 error_code: RoutingLost |

---

## routing 状态诊断

当 `planning_overlay` 显示 `error_code: RoutingLost` 时：
- 路由终点标记可能消失或位置异常
- 规划无法获取全局目标
- 需检查路由模块是否正常发布

---

## 清空机制

单个 Marker 不使用 DELETEALL 机制，通过以下方式更新：
- `action: 0` (ADD) 每次发布覆盖上一个
- 路由变更时重新发布新位置
- 路由取消时不发布（Marker 自动过期）

> 公共属性约定见 [README.md](./README.md#公共属性约定)
> 规划路径详见 [planning-trajectory-visualization.md](./planning-trajectory-visualization.md)