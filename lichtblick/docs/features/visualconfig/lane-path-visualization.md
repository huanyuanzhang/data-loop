---
status: draft
owner: AI
source_paths:
  - dump/0087-debug_tool_viz_em_lanes.json
last_updated: 2026-05-28
---

# 车道线与道路边界可视化

本文档整理 EM 车道线和道路边界的 3D Marker 可视化原则。

## 数据类型

**datatype**: `visualization_msgs.msg.MarkerArray`

---

## viz/em_lanes - EM 车道线

**Topic**: `/debug_tool/viz/em_lanes`

### Marker 结构概览

| ID | ns | type | 用途 | 数量 |
|----|----|----|------|------|
| 0 | "" | 0 | DELETEALL | 1 |
| 1-4 | other_lane | 4 (LINE_STRIP) | 其他车道边界线 | 4条 |
| 5,10,15 | center_line | 4 (LINE_STRIP) | 车道中心线 | 3条 |
| 6-9,11-14,16-19 | lane_id | 9 (TEXT_VIEW_FACING) | 车道 ID 标签 | 12个 |
| 20 | left_road_boundary | 4 (LINE_STRIP) | 左道路边界 | 1条 |
| 21 | right_road_boundary | 4 (LINE_STRIP) | 右道路边界 | 1条 |

---

## 车道线类型与颜色

### other_lane - 其他车道边界

```yaml
ns: "other_lane"
type: 4               # LINE_STRIP
scale: {x: 0.15, y: 0.15, z: 0.15}   # 线宽
color:
  r: 1
  g: 1
  b: 1                 # 白色
  a: 0.5               # 50% 透明度
```

**用途**：显示非当前车道的边界线（id=1,2,3,4 对应不同车道）

### center_line - 车道中心线

```yaml
ns: "center_line"
type: 4               # LINE_STRIP
scale: {x: 0.15, y: 0.15, z: 0.15}
color:
  r: 1
  g: 0
  b: 0                 # 红色
  a: 0.2               # 20% 透明度（很低）
```

**用途**：显示车道中心参考线（id=5,10,15 对应不同车道）

### left_road_boundary - 左道路边界

```yaml
ns: "left_road_boundary"
id: 20
type: 4               # LINE_STRIP
color:
  r: 1
  g: 0
  b: 0                 # 红色
  a: 0.8               # 80% 透明度（高）
```

### right_road_boundary - 右道路边界

```yaml
ns: "right_road_boundary"
id: 21
type: 4               # LINE_STRIP
color:
  r: 0
  g: 0
  b: 1                 # 蓝色
  a: 0.8               # 80% 透明度
```

---

## lane_id 标签

### 配置

```yaml
ns: "lane_id"
type: 9               # TEXT_VIEW_FACING

pose:
  position: {x: <车道起点/中点/终点 x>, y: <对应 y>, z: 0}

scale:
  z: 1.5               # 文字高度

color:
  r: 0
  g: 1
  b: 1                 # 青色
  a: 0.6

text: "0(1)"          # 格式: lane_id(index)
```

### 标签分布原则

每条 center_line 在以下位置放置 lane_id 标签：
- 起点（如 x=-98）
- 近处（如 x=4）
- 中远处（如 x=107）
- 终点（如 x=197）

**目的**：沿车道均匀分布标签，确保在任意视角下可见至少一个标签。

---

## 车道线透明度层次

| 类型 | 颜色 | 透明度 | 层次 |
|------|------|--------|------|
| left_road_boundary | 红色 | 0.8 | 最高（边界强调） |
| right_road_boundary | 蓝色 | 0.8 | 最高（边界强调） |
| other_lane | 白色 | 0.5 | 中等（背景参考） |
| lane_id 标签 | 青色 | 0.6 | 中等（标签） |
| center_line | 红色 | 0.2 | 最低（参考线） |

**设计理由**：
1. **边界高透明度**：道路边界是安全约束，需要高可见性
2. **中心线低透明度**：参考线，不干扰主要场景
3. **左右边界颜色区分**：红色(左) vs 蓝色(右)，快速识别方向
4. **标签青色**：区别于道路线颜色，突出标识

---

## 车道 ID 格式说明

```
text: "0(1)"
       ↓   ↓
    lane_id(index)
```

- **lane_id**: 车道唯一标识（如 0, 4, 5）
- **index**: 车道在当前路段的索引（如 1, 2, 3）

示例数据：
- `"0(1)"` - lane_id=0, index=1（当前车道）
- `"4(2)"` - lane_id=4, index=2（左侧车道）
- `"5(3)"` - lane_id=5, index=3（更左侧车道）

---

## 轨迹点分布

每条 LINE_STRIP 包含约 40-50 个点，覆盖约 200m 范围（-100m 至 +100m）：

```yaml
points:
  - {x: -59.73, y: 1.31, z: 0}
  - {x: -53.68, y: 1.29, z: 0}
  - {x: 197.56, y: 1.17, z: 0}   # 最后一个点
```

**间隔**：约 6m（与 prediction trajectory 相同）

---

## 与规划路径的关系

EM 车道线为静态/半静态道路信息，规划模块输出的路径/轨迹叠加在其上：

- **viz/planning_debug**: 输出规划路径(path)、轨迹(traj)、虚拟墙(virtual_wall)
- **viz/em_lanes**: 提供道路结构参考

> 规划路径详见 [planning-trajectory-visualization.md](./planning-trajectory-visualization.md)

---

## 清空机制

第一个 Marker 为 DELETEALL (id=0, action=3)，每次发布清空上一帧。

> 公共属性约定见 [README.md](./README.md#公共属性约定)