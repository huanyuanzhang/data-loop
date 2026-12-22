---
status: draft
owner: AI
source_paths:
  - dump/0005-debug_tool_chassis_overlay.json
  - dump/0028-debug_tool_control_overlay.json
  - dump/0274-debug_tool_planning_overlay.json
last_updated: 2026-05-28
---

# Overlay 文本覆盖层展示原则

本文档整理所有 RViz OverlayText 的展示格式与内容组织原则。

> 相关：安全监控与控制类 Overlay 见 [safety-control-visualization.md](./safety-control-visualization.md)

## 公共配置

所有 Overlay 共享统一的视觉属性：

```yaml
datatype: rviz_overlay_msgs.msg.OverlayText
action: 0                      # ADD/UPDATE
width: 200                     # 固定宽度
height: 20-40                  # 按信息量调整
text_size: 12-13               # 字体大小
fg_color:                      # 红色调前景
  r: 0.96
  g: 0.22
  b: 0.06
  a: 1.0
bg_color: null                 # 透明背景
```

**设计理由**：红色高对比度便于在复杂 3D 场景中快速定位关键状态信息。

## 模块详细配置

### 1. chassis_overlay - 底盘/定位信息

**Topic**: `/debug_tool/chassis_overlay`
**Height**: 40px（信息最丰富）

#### 内容分组与展示原则

```
Localization:
├── timestamp: 2026-05-18_17:20:29.396 (pub delay: 6ms)
├── lane_id: 6029
├── lon/lat: 117.798717, 39.045612
├── local: (x, y, z)       ← 车辆坐标系
├── UTM: (x, y, z)         ← 全局坐标系
├── global state: 10
└── prediction error_code: 0

Vehicle State:
├── v: 15.44 m/s (56 km/h), a: 0.20 m/s2
├── trailer status: jointed
├── HNP status: 1
├── IptsFuncModeReq: 2-TRAJECTORY_FOLLOW
└── PSM State: READY

Vehicle Info:
├── Vehicle ID: E2521_2221
├── Target speed: 60km/h, THW: 0.8s
└── PSM timestamp

Lead Vehicle Info (V2V-Localize):
├── timestamp
├── UTM position
├── v, a

Deviation Statistics:
├── All Time: Max Pose/Speed, Mean Pose/Speed
├── Current Time: Pose, Speed

Environment:
├── Sensorparam, DelayTime
├── Emlane source: hdmap, quality: 1
└── Traffic_light: Color/Loss
```

**展示原则**：

1. **分组层次**：按定位、车辆状态、车辆信息、前车信息、偏差统计、环境信息分块
2. **时间戳格式**：`YYYY-MM-DD_HH:MM:SS.mmm` + `(pub delay: Xms)` 显示发布延迟
3. **速度双重单位**：同时显示 m/s 和 km/h，便于不同场景理解
4. **坐标系双显示**：local（车辆）+ UTM（全局），满足不同调试需求
5. **前车信息独立块**：V2V-Localize 来源单独标注，区分感知来源

---

### 2. control_overlay - 控制信息

**Topic**: `/debug_tool/control_overlay`
**Height**: 20px

#### 内容展示

```
 control timestamp: 2026-05-18_17:20:29.411 (pub delay: 0ms)
wheel_torque: 6760.00 N·m
accelerate: -0.01 m/s2
decelerate: 0.00 m/s2
yawrate: -0.28 °
standstill brake: false
emergency brake: false
pitch: -0.13 °
steering: -21.50
steering offset: -8.89 °
estimated mass: 45317.27 kg

Control Errors:
├── sl lon err: 0.00 m
├── lateral err: 0.00 m
├── speed err: -0.00 m/s
├── heading err: -0.01 °
├── matched kappa: 0.000000
├── matched acc: -0.03 m/s2
└── solver status: 1

sequence number: 3178
Version:
```

**展示原则**：

1. **执行命令优先**：wheel_torque、steering、yawrate、pitch 等执行器/姿态信息在前
2. **制动状态布尔化**：standstill brake / emergency brake 用 true/false 直观表示
3. **误差分组**：sl lon err、lateral err、heading err 等控制误差集中展示
4. **solver status**：控制器求解状态码，用于诊断控制是否正常
5. **estimated mass**：质量估计值，反映车辆负载状态

---

### 3. planning_overlay - 规划信息

**Topic**: `/debug_tool/planning_overlay`
**Height**: 40px

#### 内容展示

```
IPTS_function_mode: NULL
Planning: Autonomy 
timestamp: 2026-05-18_17:20:29.591 (pub delay: 6ms)

Scenario/Stage:
├── scenario_type: LANE_FOLLOW
├── stage_type: LANE_FOLLOW_DEFAULT_STAGE
├── trajectory_type: NORMAL
├── target_lane_id: 0,   ego lane_id: 0
└── is_replan: true,    reroute

Lane Change/Nudge:
├── lat_shift id: dir: NONE, dis: 0.00
├── lane_change status: LANE_FOLLOW, path_id: 0
└── lane_borrow_status: NONE, Nudge Obtacle: 0

Signal Request:
├── turn_signal: TURN_NONE,    emergency_light: FALSE
└── EPB: FALSE, HORN: NONE

Speed Decision:
├── target_speed: 25.00 (90km/h)
├── limit_speed: 50 km/h
└── target_obs_id: 1, x: 106, type: follow

Version: planning_package..
error_code: RoutingLost
```

**展示原则**：

1. **场景类型优先**：scenario_type、stage_type、trajectory_type 定义当前规划模式
2. **车道状态双显示**：target_lane_id + ego lane_id 对比目标与当前
3. **横向决策集中**：lane_change、lane_borrow、Nudge 合并展示
4. **信号请求布尔化**：turn_signal、emergency_light、epb_request 状态清晰
5. **目标物体标注**：target_obs_id + x + type 标明跟车/避障目标
6. **error_code**：规划错误码，如 RoutingLost 表示路由丢失

---

## 文本组织原则总结

| 原则 | 说明 |
|------|------|
| 时间戳先行 | 每块开头显示 timestamp + pub delay |
| 双单位显示 | 速度(m/s + km/h)、角度(° + raw) |
| 布尔状态文字化 | true/false 代替 1/0 |
| 误差集中展示 | 控制误差、定位误差单独分组 |
| 目标对象标注 | 前车、障碍物 ID + 类型 + 位置 |
| 错误码尾部 | error_code 放在末尾，便于快速扫描 |
| 版本信息 | Version 字段记录模块版本 |

## 3D Marker 中的 Text View

部分 3D Marker (type=9) 使用 text 字段在场景中标注信息：

| Namespace | Text 内容 | 用途 |
|-----------|----------|------|
| object_info | `id:1\n` | 感知物体 ID 标签 |
| lane_id | `0(1)\n` | 车道 ID 标签 |
| virtual_wall_info | `FOLLOW\nFOLLOW_x:...` | 虚拟墙决策标签 |

> 详见各子文档的 3D 可视化部分
