---
status: draft
owner: AI
source_paths:
  - dump/0001-debug_tool_safety_monitor_overlay.json
  - dump/0008-debug_tool_safety_control_overlay.json
last_updated: 2026-05-28
---

# 安全监控与控制可视化

本文档整理安全监控和安全控制的 Overlay 文本展示原则。

> 通用 Overlay 配置见 [overlay-text-principles.md](./overlay-text-principles.md)

---

## safety_monitor_overlay - 安全监控

**Topic**: `/debug_tool/safety_monitor_overlay`
**datatype**: `rviz_overlay_msgs.msg.OverlayText`

### 公共配置

```yaml
action: 0
width: 200
height: 20
text_size: 12
fg_color:
  r: 0.96
  g: 0.22
  b: 0.06               # 红色调
  a: 1.0
bg_color: null
```

### 内容展示

```yaml
text: |
  risk_type: 0.00
  risk_level: 0.00
  sequence number: 599
  error_code: 0.00
```

### 字段释义

| 字段 | 示例值 | 说明 |
|------|--------|------|
| risk_type | 0.00 | 风险类型编码（0=无风险） |
| risk_level | 0.00 | 风险等级（0=安全，>0=风险递增） |
| sequence number | 599 | 序列号（帧计数） |
| error_code | 0.00 | 安全监控错误码（0=正常） |

### 展示原则

1. **精简信息**：仅显示核心安全指标
2. **数值直观**：风险值直接显示，无需单位转换
3. **错误码尾部**：便于快速扫描异常状态
4. **sequence number**：用于诊断消息连续性

---

## safety_control_overlay - 安全控制

**Topic**: `/debug_tool/safety_control_overlay`
**datatype**: `rviz_overlay_msgs.msg.OverlayText`

### 公共配置

```yaml
action: 0
width: 200
height: 20
text_size: 12
fg_color:
  r: 0.96
  g: 0.22
  b: 0.06               # 红色调（与 safety_monitor 一致）
  a: 1.0
bg_color: null
```

### 内容展示

```yaml
text: |
  risk_type: 0.00
  risk_level: 0.00
  emergency_brake_required: 0.00
  decelerate: 0.00 m/s2
  sequence number: 599
  error_code: 0.00
  obs id: 0.00
  obs distance: 0.00
  d_min: 0.00
```

### 字段释义

| 字段 | 示例值 | 说明 |
|------|--------|------|
| risk_type | 0.00 | 风险类型编码 |
| risk_level | 0.00 | 风险等级 |
| emergency_brake_required | 0.00 | 是否需要紧急制动（0=否，1=是） |
| decelerate | 0.00 m/s2 | 减速度命令 |
| sequence number | 599 | 序列号 |
| error_code | 0.00 | 安全控制错误码 |
| obs id | 0.00 | 触发风险的障碍物 ID |
| obs distance | 0.00 | 障碍物距离 |
| d_min | 0.00 | 最小安全距离 |

### 展示原则

1. **决策优先**：emergency_brake_required 在风险等级之后
2. **执行命令**：decelerate 带单位 (m/s2)
3. **障碍物关联**：obs id + obs distance + d_min 表示风险来源
4. **安全距离阈值**：d_min 表示最小安全距离，用于判断是否触发减速/制动

---

## 安全监控 vs 安全控制对比

| 项目 | safety_monitor_overlay | safety_control_overlay |
|------|------------------------|------------------------|
| 用途 | 监控风险状态 | 控制决策输出 |
| 信息量 | 4 字段 | 9 字段 |
| 决策信息 | 无 | emergency_brake_required, decelerate |
| 障碍物关联 | 无 | obs id, obs distance, d_min |
| 依赖关系 | 上游（感知风险） | 下游（控制执行） |

---

## 风险值编码约定

### risk_type 编码（推断）

| 值 | 类型 | 说明 |
|----|------|------|
| 0 | NONE | 无风险 |
| 1 | COLLISION | 碰撞风险 |
| 2 | DISTANCE | 距离过近 |
| 3 | SPEED | 速度过快 |
| 4 | PATH | 路径偏离 |

### risk_level 编码（推断）

| 值 | 等级 | 说明 |
|----|------|------|
| 0 | SAFE | 安全状态 |
| 1-3 | LOW | 低风险 |
| 4-6 | MEDIUM | 中风险 |
| 7-9 | HIGH | 高风险 |
| 10 | CRITICAL | 紧急 |

---

## 与其他模块的关系

| 模块 | Overlay | 关系 |
|------|---------|------|
| 感知 | perception/viz/object | 安全监控基于感知障碍物 |
| 预测 | prediction/viz/traj | 安全监控考虑预测轨迹 |
| 规划 | planning_overlay | safety_control 可能覆盖规划决策 |
| 控制 | control_overlay | safety_control 输出进入控制执行 |

---

## 紧急制动判断逻辑

```
if emergency_brake_required == 1.00:
    执行紧急制动
    decelerate 输出最大减速度
elif risk_level > threshold:
    执行减速
    decelerate 输出计算减速度
else:
    正常行驶
    decelerate = 0.00
```

---

## 清空机制

OverlayText 通过 `action: 0` (ADD) 覆盖上一帧，无需 DELETEALL。

> 公共属性约定见 [README.md](./README.md#公共属性约定)
> 控制信息详见 [overlay-text-principles.md](./overlay-text-principles.md) 的 control_overlay 部分