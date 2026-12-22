---
title: 信息覆盖层
feature_id: three-dee-info-overlay
order: 201
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/InfoOverlayPanel.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/legacyInfoOverlay.ts
ai:
  capabilities:
    - topic.sample
    - panel.settings.set
---

# 信息覆盖层

![3D 场景中的信息覆盖层与实体标注](../../../images/info_overlay.png)

图中标识对应关系：A = Chassis，B = Planning，C = Control，D = Safety Control，E = Safety Guardian，F = 右上角信息覆盖层开关，G = 当前数据源中缺失的 Topic 提示。

## 功能是什么

信息覆盖层是在 3D 画布上叠加的半透明诊断文本。它有两类内容：

- 普通字段：从配置的 message path 直接读取原始消息，可显示 raw、enum 或两者。
- 内置诊断卡：前端根据多个原始 Topic 本地重组 Chassis、Planning、Control 和 Safety 文本，兼容旧的 `/debug_tool/*_overlay` 路径。

覆盖层读取的是 raw message，不读取 converter 生成的 `MarkerArray`。因此画面里的文字值和 3D 图元是两条独立数据链路：某个目标框能显示，不代表它对应的诊断字段一定存在；反过来也一样。

## 入口与按钮位置

- **快捷开关**：3D 面板右上角工具栏的信息图标（图中 F），点击显示或隐藏整个覆盖层。
- **配置入口**：3D 面板设置 → 场景设置 → 信息覆盖层。
- **可配置项**：`visible`、位置（顶部或右下）、列数、字号，以及字段的 `message path`、显示名称、行号、显示模式、颜色规则和默认颜色。
- 自动驾驶预设布局默认打开顶部 Chassis / Planning / Control 三列和右下 Safety 区；这些内容对应图中的 A–E。

## 数据来源与刷新方式

内置诊断卡使用前端 alias，但 alias 不是录包中的真实 Topic。实际订阅和取值来源如下：

| 显示区          | 前端 alias                                                                                     | 原始 Topic                                                                                                                                                                                                                                                                                                         |
| --------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Chassis         | `/__lichtblick/overlay/chassis`                                                                | `/localization/output`、`/data_interface/chassis/chassis_info`、`/data_interface/chassis/vehicle_body`、`/psc/state_output`、`/perception/em/predictionleadervehicle`、`/v2v/localization/output`、`/sensorparam`、`/perception/em/lanes`、`/perception/nn/tlr`、`/perception/nn/tan`、`/perception/em/prediction` |
| Planning        | `/__lichtblick/overlay/planning`                                                               | `/pnc/planning`、`/localization/output`、`/perception/em/lanes`                                                                                                                                                                                                                                                    |
| Control         | `/__lichtblick/overlay/control`                                                                | `/pnc/control`、`/localization/output`、`/data_interface/chassis/chassis_info`、`/data_interface/chassis/vehicle_body`                                                                                                                                                                                             |
| Safety Control  | `/__lichtblick/overlay/safety_control`                                                         | `/pnc/safety_control`                                                                                                                                                                                                                                                                                              |
| Safety Monitor  | `/__lichtblick/overlay/safety_monitor`                                                         | `/pnc/safety_monitor`                                                                                                                                                                                                                                                                                              |
| Safety Guardian | `/__lichtblick/overlay/safety_guardian_alarm`、`/__lichtblick/overlay/safety_guardian_control` | `/pnc/safety_guardian`                                                                                                                                                                                                                                                                                             |

数据随 3D 面板的当前播放时间刷新。seek 或切换覆盖层路径时，前端会清空运行时缓存并按历史帧重建需要累计的统计值；不会把 seek 前的未来数据继续带到当前帧。

## A：Chassis 的取值与计算

### Localization 与车辆状态

Chassis 卡片首先读取 `/localization/output`：

| 显示行                  | 来源与计算                                                                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `timestamp`             | `common_header.timestamp_sec` 转为 `YYYY-MM-DD_HH:mm:ss.SSS`；缺失显示 `—`。`pub delay` = 上一条 localization 的业务时间 − 本条 localization 业务时间（单位 ms，通常为 0 或负一个采集周期）；尚无上一条时显示 `—`。 |
| `lane_id`               | `global_localize_result.lane_level.lane_id`，按整数/字符串原样显示。                                                                            |
| `lon / lat`             | `global_localize_result.global_level.longitude / latitude`，保留 6 位小数。                                                                     |
| `local`                 | `local_localize_result.position.x/y` 和 `euler_ypr.x`，分别表示 x、y、yaw，默认保留 2 位小数。                                                  |
| `UTM`                   | `global_localize_result.global_level.mercator_x/y`；角度取 `global_level.yaw + π/2`。                                                           |
| `global state`          | `global_localize_state` 用整数显示；只有值 `10` 被视为定位就绪，其他值整行**🟠 标橙**。                                                                |
| `prediction error_code` | `/perception/em/prediction.error_code` 截断为整数；非 0 整行**🔴 标红**。                                                                              |
| `v / a`                 | 速度取 `local_localize_result.velocity_in_vehicle.x`，m/s 同时乘 `3.6` 显示 km/h；加速度取 `linear_acceleration_in_vehicle.x`，单位 m/s²；`a < 0`（减速）整行**🟠 标橙**。      |

`/data_interface/chassis/vehicle_body` 补充 `trailer status`、`HNP status` 和 `IptsFuncModeReq`。`is_trailer_jointed` 显示 `jointed / no jointed`；`hnp_work_status` 显示为 `N (HNP_NAME)`（枚举 `HnpStatus`：0 OFF / 1 REJECT / 2 READY / 3 CONTROL / 4-6 MRM_1~3 / 7 FAILURE），其中 REJECT/FAILURE **🔴 标红**、MRM_1~3 **🟠 标橙**，OFF/READY/CONTROL 正常；`leader_vehicle_mode_req` 映射为 `0-NULL`、`1-LANE_CRUISE`、`2-TRAJECTORY_FOLLOW`。

`/psc/state_output` 存在时追加 PSM 区块：

- `psm_state` 按枚举索引映射为 `OFF`、`READY`、`FOLLOW_PLATOONING` 等状态名。
- `vehicle_id` 直接读取 `self_state.vehicle_id`。
- `Target speed` 读取 `target_speed`，按 km/h 显示；`THW` 读取 `target_time_headway`，单位为 s。
- `PSM timestamp` 读取 `common_header.timestamp_sec`，使用同样的时间格式。

### Lead Vehicle 与 Deviation Statistics

Lead Vehicle 优先使用 `/perception/em/predictionleadervehicle`：只有同时存在 `/psc/state_output`，并且车辆 ID 命中 `99990 + vehicle_pos - 1`，才认为找到了当前自车对应的 lead。找不到时才回退到 `/v2v/localization/output`。预测 lead 的速度为 `hypot(velocity.x, velocity.y)`，并同时显示 m/s 和 km/h；加速度取 `perception_obstacle.v2v_chassis_acceleration`。lead 速度行 `a < 0` 时整行**🟠 标橙**；V2V 分支的 `global state` 与自车同规则，非 `10` 整行**🟠 标橙**。

预测 lead 的局部坐标来自 `local_localize_state`，UTM 行来自首条预测轨迹的 `path_point.x/y/theta`。显示的其他字段包括：

- `message source`：`perception_obstacle.message_source` 的整数值。
- `TurnSignal`：左右灯状态组合成 `Both / Left / Right / None`。
- `Trailer`：`towing` 映射为 `invalid / joined / not joined`。
- `Maneuver`：预测轨迹类型映射为 `STATIONARY / MOVING / LEFT_CHANGE / STRAIGHT / RIGHT_CHANGE` 等。

Deviation Statistics 不是当前车辆与起点的距离，而是当前 ego pose 与 lead 历史轨迹匹配点的误差：

1. 默认使用 local 坐标；ego pose 取 `/localization/output.local_localize_result`，lead pose 取预测轨迹首点并转换到 local 坐标。
2. ego 和 lead 历史轨迹只有累计位移超过 `0.5m` 才采样；ego 历史保留最近 `50m`，lead 历史按离当前 ego 最近的点回裁 `50m`。
3. 对 lead 轨迹做最近点/相邻线段插值，得到匹配点；ego 到匹配点的欧氏距离是 pose error。
4. 通过轨迹切向量的叉积确定左右符号：左侧写入 `Left`，右侧写入 `Right`。`Max Pose`、`Max Speed` 使用累计过程中的最大绝对误差，`Mean Pose`、`Mean Speed` 使用累计样本的绝对误差平均值。
5. `Speed Error = ego velocity.x - lead velocity.x`。没有有效 lead 时会清空 lead history，避免旧轨迹污染后续统计。

### Sensorparam、交通灯和收费站

- `Sensorparam` 读取 `/sensorparam.car_id`。`DelayTime` 以当前帧最近一条 `/localization/output` 的业务时间为参考，减去 `/sensorparam.header.timestamp_sec`（不是 `common_header.timestamp_sec`）；没有该 Topic 时显示**🟠 橙色** `Sensorparam: Lost!`。
- `Emlane source` 读取 `/perception/em/lanes.common_header.common_frame_id`，`quality` 读取 `common_header.sequence_num`。`source != "hdmap"` 整行**🟠 标橙**；lanes 数据冻结（业务时间落后参考时钟 >1s）整行**🔴 标红**（优先）。
- 交通灯读取 `/perception/nn/tlr.objects`。类型 `0/1/2` 映射为 `RED/GREEN/YELLOW`，`lane_ids` 使用 `box3d.version`。只有最新交通灯时间距当前帧小于 `0.5s` 时才显示，否则显示 `Color: Loss`。
- 收费站读取 `/perception/nn/tan.toll_gate`。只有 `currentTime - common_header.timestamp_sec < 1.0s` 时显示 `in_plaza`、`in_lane`、`barrier_arm_visible` 和 `barrier_arm_raised`；过期后整段隐藏。

## B：Planning 的取值与计算

Planning 卡片主要读取 `/pnc/planning`，并用 localization 的车速、EM lanes 的限速补充计算：

| 显示行                         | 来源与计算                                                                                                                   |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `IPTS_function_mode`           | `ipts_function_mode` 映射 `0-NULL`、`1-LANE_CRUISE`、`2-PLATOON_FOLLOW`、`3-VEHICLE_FOLLOW`、`4-MRC`。                       |
| `Planning`                     | `pattern_type` 和 `platooning_mode` 组合显示；编队模式下补充 FOLLOW/AUTONOMY/EMERGENCY 等模式。                              |
| `timestamp`                    | 取 `planning.common_header.timestamp_sec`；pub delay = 当前帧最近一条 localization 的业务时间 − planning 业务时间（ms）。                    |
| `scenario_type`                | 映射 `LANE_FOLLOW`、`EMERGENCY_STOP`、`PLATOON`、`VEHICLE_FOLLOW`、`PLATOON_TOLL_GATE` 等枚举。                              |
| `stage_type`                   | 映射默认跟车、换道、停车、收费站 creep/stop 等阶段名称。                                                                     |
| `trajectory_type`              | 映射 `NORMAL`、`PATH_FALLBACK`、`SPEED_FALLBACK`、`TRAJECTORY_FALLBACK`。                                                    |
| `target_lane_id / ego lane_id` | 分别读取 `target_lane_id` 和 `lane_id`。                                                                                     |
| `target_speed`                 | m/s 原值保留 2 位，并乘 `3.6` 显示 km/h；`limit_speed` 使用当前 lane_id 命中的 EM lanes 限速缓存，未命中时沿用上一条有效值。 |
| `min_stop_distance`            | 直接读取 `min_stop_distance`（最小停车距离），保留 2 位小数并带 `m` 单位，不做额外计算。                                     |

其他状态行直接读取或做轻量枚举映射：`is_replan`、`replan_reason`、横向偏移障碍物的 id/direction/distance、lane change 状态、lane borrow 状态、turn signal、emergency light、EPB、HORN、temporary stop request 和 collision risk。

编队模式下，`join_platoon_status` 提供 `THW`、speed difference、front bumper distance（显示为 `inter dist`），以及 `is_in_same_lane` / `has_blocking_obstacles` 两个布尔状态。`inter dist` 取 `front_bumper_distance`（自车与前车保险杠间距，单位 m），超出安全区间时整行着色：过近 `< 4m` **🔴 标红**（追尾风险），过远 `> 30m` **🟠 标橙**（队距过大），`4~30m` 或字段缺失时不着色。

### target obstacle 距离

只取 `obstalce_decision[0]` 作为显示目标。基础距离是 `fence_point.x`，当前自车速度为 localization 的 `velocity_in_vehicle.x`，并使用 `THW = 2.8s`、`safeDistance = 10m`：

- stop（`decision_type=1`）：`x = baseX + safeDistance`。
- merge from left/right（`decision_type=4`）：`x = baseX - (speed × THW + safeDistance)`。
- ignore/follow/yield/overtake/nudge：`x = baseX + speed × THW + safeDistance`。

`decision_type` 映射为 `ignore / stop / follow / yield / overtake / nudge`。`error_code` 是 bitmask：每一位映射为 `LocalizationLost`、`RoutingLost`、`PathOptimizerFailed` 等错误名，多位同时出现时用 `A | B | C` 连接；非 0 整行**🔴 标红**。`is_estop` 或 `collision_risk` **🔴 标红**，`emergency_light` 和 `temporary_stop_request` **🟠 标橙**。`IPTS_function_mode` 为 `NULL` **🔴 标红**、`MRC` **🟠 标橙**；`EPB` 请求 `TRUE` **🔴 标红**、`FALSE` 正常、未设置/非法 **🟠 标橙**；`lat_shift` 方向非 `NONE`（正在横向避让）整行 **🟠 标橙**。

## C：Control 的取值与计算

Control 卡片读取 `/pnc/control`，并从 localization、chassis_info、vehicle_body 补充车辆状态：

| 显示行                                              | 来源与计算                                                                                             |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `control timestamp`                                 | `/pnc/control.common_header.timestamp_sec` 格式化；pub delay = 最近一条 `/localization/output` 业务时间 − control 业务时间（ms，可为负；无 localization 时 `—`）。      |
| `wheel_torque / accelerate / decelerate / steering` | 直接读取 control 对应字段，分别使用 N·m、m/s²、m/s² 和 °。                                             |
| `wheel_torque_actual`                               | 仅在 chassis_info 存在时显示，取 `motor_torque_actual`。                                               |
| `compensating dec / brake`                          | dec 取 `debug.longitudinal_debug.acc_after_phase_two`；brake 在 `acc_after_phase_one == 1` 时为 true。 |
| `EPB brake`                                         | `parking_brake == 1` 为 true。                                                                         |
| `yawrate / pitch`                                   | localization 的角速度 z、姿态 pitch y 从 rad 乘 `57.3` 转为角度。                                      |
| `gear cmd`                                          | `gear_position` 映射 `1=P`、`2=R`、`3=N`、`4=D`。                                                      |
| `steering_actual`                                   | chassis 的 `steer_angle_actual` 从 rad 乘 `180/π` 转为 °。                                             |
| `estimated mass`                                    | 取 `control.vehicle_mass`，单位 kg。                                                                   |
| `estimated mass(ebs)`                               | 取 `vehicle_body.vehicle_mass_kg`，单位 kg。                                                           |
| `sl lon/lateral/speed/heading err`                  | 取 `debug.mpc_sl_debug`；heading error 从 rad 乘 `57.3`。                                              |
| `matched kappa`                                     | 取 `matched_point.path_point.kappa`，保留 6 位小数。                                                   |
| `matched acc / solver status`                       | 分别取 matched point 的 `a` 和 `solve_status`。                                                        |
| `sequence number / Version`                         | sequence 取 `common_header.sequence_num`；版本取 `common_header.version`。                             |

`emergency brake: true`、非 0 `error_code`、`EPB brake: true`、转角绝对值超过 `70°` 的 `steering`/`steering_actual`、`steering offset` 超过 `±3°`（方向盘需重新标零）、`estimated mass` 与 `estimated mass(ebs)` 差值超过 `5000kg` 时整行**🔴 标红**；`accelerate < 0`（减速）和 `standstill brake: true` **🟠 标橙**。`wheel_torque`、`decelerate`、`steering_isvalid` 等 FSM 状态字段不因 false 自动标红，因为 false 可能只是当前不在 control 状态。

## D/E：Safety Control 与 Safety Guardian

### Safety Control / Safety Monitor

两张卡分别读取 `/pnc/safety_control` 和 `/pnc/safety_monitor`，显示 `risk_type`、`risk_level`、`sequence number` 和 `error_code`。Safety Control 额外显示：

- `emergency_brake_required`、`decelerate`、`emergency_steer_required`、`steering_angle_deg`。
- `obs id`、`obs distance`、`d_min`，来源是 `safety_control_debug.target_obstacle_id/current_distance/d_min`。
- `ltcp_obs_x/y`，来源是 `safety_control_debug.reserved_8/reserved_9`。
- `aes_lon_distance_buffer`、`aes_lat_distance_buffer`、`aeb_lon_distance_buffer`。

Safety 卡片的 sequence 是例外：这里取 `header.seq`，不是其他 overlay 使用的 `common_header.sequence_num`。`risk_level > 0` 时 Safety Control 整卡为红色，Safety Monitor 整卡为橙色；未触发时使用灰色。

### Safety Guardian

`/pnc/safety_guardian` 被拆成右下两张卡：

- **Safety Guardian 报警**：遍历 `alarms` 实际字段，只列出值为 `true` 或 `1` 的字段并显示为 `field: 1`；没有激活项时显示“没有激活项”。
- **Safety Guardian 控制**：显示 `control.emergency_brake_required`、`emergency_steering_required`、`decelerate` 和 `steering`。布尔请求显示 `0/1`，数值保留 2 位。

颜色优先级为：紧急制动/转向请求为真 → 红色；否则任意报警为真 → 橙色；否则 → 灰色。报警卡和控制卡共用这一整卡颜色，不做单行着色。

## 普通字段、格式化和缺失值

普通字段按配置的 message path 读取。常见格式规则如下：

- 数值默认保留 2 位小数；`formatInt()` 使用 `Math.trunc()` 截断浮点数，模拟 C++ `int()`。
- 本文中的 🔴 / 🟠 图例与覆盖层实际渲染色一致：🔴 = 红 `#ff0000`（严重），🟠 = 橙 `#ff8000`（提示）；行级标色作用于整行文字。
- 布尔值通常显示 `true/false`，需要对齐安全协议的字段显示为 `0/1`。
- 缺失字段显示 `—`；缺失 Topic 会在卡片底部以灰色列出（图中 G）。
- `timestamp_sec` 是业务时间。pub delay 已改用数据内时间基准：Planning/Control 用最近一条 localization 业务时间相减，Chassis 用上一条 localization，**不再使用播放器 `receiveTime`**（回放时它是机器时间，会退化成解析耗时）；localization 从未到达时显示 `—`，回放中若消息比所取 localization 更新会显示负值，属正常。
- 旧布局中的 `/debug_tool/*_overlay.text` 仍兼容，但前端会把它映射到相同的原始 Topic；原始 Topic 不存在时不会凭空生成数据。

## 展示逻辑与“为什么看不到”排查

1. **整层没有**：检查图中 F 的快捷开关，以及布局配置中的 `visible`。
2. **某个字段显示 `—`**：Topic 存在，但当前时间没有消息或字段为空；尝试播放、seek 到有数据的时间点。
3. **底部出现缺失 Topic**：该 Topic 不在当前录包/车型数据源中，字段不会有值。不同车型的 topic 集合可以不同。
4. **Traffic light 显示 `Color: Loss`**：没有对象，或最新交通灯消息距当前帧已超过 `0.5s`。
5. **收费站信息不显示**：`/perception/nn/tan` 消息不存在、没有 `toll_gate`，或业务时间已超过 `1s`。
6. **Deviation 全是 0**：没有有效 localization/lead 历史，或 lead 没有命中 `99990 + vehicle_pos - 1`；这不是把当前车辆与起点比较的结果。
7. **Safety Guardian 显示“没有激活项”**：表示报警字段都为 false/0，是正常状态，不代表 Topic 缺失。
8. **文本重叠或被裁剪**：面板高度不足时顶部字号会临时缩小到最低 8px；右下 Safety 区会保持完整并可能遮挡 3D 场景，放大面板可缓解。

## 技术备注

- 覆盖层 alias 使用 `/__lichtblick/overlay/*.text`，明确表示它们是前端合成的 synthetic view，不是录包中的真实 Topic。
- overlay 订阅复用 3D 面板的数据生命周期，但只缓存 schema 匹配的 raw message；`visualization_msgs.msg.MarkerArray` 等 converter 输出会被过滤。
- 顶部按 Chassis / Planning / Control 三列布局；右下按 Safety Control 与 Guardian 相关内容两列布局，并为右上角视角 gizmo 预留点击区域。
- 行级颜色只应用于 Chassis、Planning、Control；Safety 系列按整卡状态着色。
- 统计值在 seek/初次加载时按历史帧重建，并按约 `20ms` 的定时采样语义累计，避免只按消息条数计算导致均值偏差。
