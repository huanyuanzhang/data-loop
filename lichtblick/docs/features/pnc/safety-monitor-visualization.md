---
status: draft
owner: AI
source_paths:
  - dump/0276-pnc_safety_monitor.json
  - dump/0007-pnc_safety_control.json
  - dump/0158-v2v_pnc_safety_monitor.json
  - dump/pnc/0016-v2v_pnc_safety_control.json
  - packages/suite-base/src/messageConverters/pncConverters.ts
  - packages/suite-base/src/messageConverters/builtinConverters.ts
  - packages/suite-base/src/messageConverters/colors.ts
last_updated: 2026-08-26
---

# 安全监控可视化

PNC 安全控制的 3D Marker 展示仅支持 `/pnc/safety_control` 与 `/v2v/pnc/safety_control`。safety_monitor 仍由既有信息 Overlay 展示，不经过此 converter。

## 数据类型

- 仅 `/pnc/safety_control` 与 `/v2v/pnc/safety_control` 的 `safety_msgs.msg.SafetyOutput` → 转换为 `visualization_msgs.msg.MarkerArray`

## safety_monitor marker

Topic: `/pnc/safety_monitor`，显示安全风险感知结果。

### 配置

```yaml
topic: /pnc/safety_monitor
namespace: safety
type: TEXT_VIEW_FACING
frame_id: vehicle
fg_color: { r: 0.96, g: 0.22, b: 0.06, a: 1.0 }
```

### text 排版

```
PNC SafetyMonitor | risk_type:X risk_level:X | seq:X error_code:X
```

### 字段释义

| 字段                        | 含义         | 示例值 | 编码说明                                        |
| --------------------------- | ------------ | ------ | ----------------------------------------------- |
| risk_type                   | 风险类型     | 0      | 0=NONE, 1=COLLISION, 2=OCCLUSION, 3=OUT_OF_LANE |
| risk_level                  | 风险等级     | 0      | 0=SAFE, 1=LOW, 2=MEDIUM, 3=HIGH                 |
| emergency_brake_required    | 是否紧急制动 | false  | true/false                                      |
| emergency_steering_required | 是否紧急转向 | false  | true/false                                      |
| error_code                  | 错误码       | 0      | 0=正常                                          |

## safety_control marker

Topic: `/pnc/safety_control`，显示安全控制执行结果。

### 配置

```yaml
topic: /pnc/safety_control
namespace: safety
type: TEXT_VIEW_FACING
frame_id: vehicle
fg_color: { r: 0.96, g: 0.22, b: 0.06, a: 1.0 }
```

### text 排版

```
PNC SafetyControl | risk:X/X | brake:X steer:X | decel:X gear:X turn:X
debug: obs_id:X dist:X d_min:X ttc:X | error_code:X seq:X
```

### 字段释义

| 字段                        | 含义     | 示例值 | 编码说明               |
| --------------------------- | -------- | ------ | ---------------------- |
| risk_type                   | 风险类型 | 0      | 同上                   |
| risk_level                  | 风险等级 | 0      | 同上                   |
| emergency_brake_required    | 紧急制动 | false  | true/false             |
| emergency_steering_required | 紧急转向 | false  | true/false             |
| decelerate                  | 减速度   | 0      | m/s²                   |
| steering                    | 转向角   | 0      | 度                     |
| gear_position               | 档位     | 0      | 0=P, 1=R, 2=N, 4=D     |
| turn_signal                 | 转向灯   | 0      | 0=OFF, 1=LEFT, 2=RIGHT |
| error_code                  | 错误码   | 0      | 0=正常                 |

### safety_control_debug 子字段

| 字段               | 含义                                          | 示例值      |
| ------------------ | --------------------------------------------- | ----------- |
| target_obstacle_id | 目标障碍物 ID                                 | 9999 (无效) |
| current_distance   | 当前距离                                      | 0           |
| warning_distance   | 预警距离                                      | 0           |
| d_min              | 最小安全距离                                  | 0           |
| reserved_8         | LTCP 目标障碍物 X 坐标（显示名 `ltcp_obs_x`） | 0           |
| reserved_9         | LTCP 目标障碍物 Y 坐标（显示名 `ltcp_obs_y`） | 0           |
| ttc                | 碰撞时间                                      | 0           |
| occ_x / occ_y      | 遮挡物坐标                                    | 0           |

## AES 虚拟目标框

Topic: `/pnc/safety_control` 与 `/v2v/pnc/safety_control`。转换器从 `safety_control_debug` 中读取虚拟目标的几何信息，在 `vehicle` 坐标系的地面上绘制定向矩形线框。

| 信号         | 矩形属性               |
| ------------ | ---------------------- |
| `reserved_1` | 中心位置 `x`           |
| `reserved_2` | 中心位置 `y`           |
| `reserved_3` | 长度 `length`          |
| `reserved_4` | 宽度 `width`           |
| `reserved_5` | 朝向 `heading`（弧度） |

- Marker namespace 为 `aes_virtual_target`；在 3D 面板的对应 topic 设置中可独立控制显示或隐藏。
- 默认布局订阅这两个 topic，但将 `safety` 与 `aes_virtual_target` namespace 都设为隐藏；需要时由用户手动开启。
- 其他 `safety_msgs.msg.SafetyOutput` topic 不会由此 converter 输出 MarkerArray。
- 字段缺失、非有限数值，或长度、宽度不大于 0 时不绘制，避免把无效默认值显示为目标框。

## v2v_safety_monitor marker

Topic: `/v2v/pnc/safety_monitor`，显示他车安全监控状态。

### 配置

```yaml
topic: /v2v/pnc/safety_monitor
# 与自车 safety_monitor 相同 marker，增加 vehicle_id 前缀
namespace: safety
fg_color: { r: 0.8, g: 0.4, b: 1.0, a: 1.0 } # 紫色区分
```

### text 排版

```
V2V[E2521_2220] Safety | risk_type:X risk_level:X | error_code:X
```

> `/v2v/pnc/safety_monitor` 不由此 converter 处理；V2V 虚拟目标使用 `/v2v/pnc/safety_control`。

## 与 visualconfig safety 的对比

| 项目     | visualconfig debug_tool                      | PNC                                         |
| -------- | -------------------------------------------- | ------------------------------------------- |
| 数据来源 | `/debug_tool/safety_monitor_overlay`         | `/pnc/safety_monitor` `/pnc/safety_control` |
| 消息类型 | `rviz_overlay_msgs.msg.OverlayText`          | `safety_msgs.msg.SafetyOutput`              |
| 渲染方式 | 直接使用 OverlayText                         | 转换为 MarkerArray                          |
| 分层策略 | safety_monitor + safety_control 两个 Overlay | 同样分两层的 `safety` marker，且增加 V2V 层 |
| 风险编码 | 同源                                         | risk_type 0-3, risk_level 0-3               |

## 清空机制

- 每帧以 `DELETEALL` 清除对应 safety_control topic 的旧 marker，再输出当前文本和（如有效）AES 虚拟目标框。
- 自车与 V2V safety_control topic 都可输出 `aes_virtual_target`。

## 与其他可视化的关系

| 关联模块              | 关系                                                      |
| --------------------- | --------------------------------------------------------- |
| control_overlay       | safety_control 是控制的下游，紧急制动等信号传递给 control |
| planning              | 规划异常时 error_code 反映在 safety 中                    |
| perception/prediction | 感知障碍物触发风险→safety_monitor 输出风险等级            |
