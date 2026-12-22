# 3D Panel 信息覆盖层 — 技术实现

> 总览见 [README.md](./README.md)

## 一、配置模型

配置挂在 `RendererConfig.scene.infoOverlay` 下，分两层：

1. 面板级
   `visible`、`position`、`columns`、`fontSize`
2. 字段级
   `label`、`path`、`row`、`sectionTitle`、`displayMode`、`colorMode`、`fallbackColor`、`rules[]`

`infoOverlay.ts` 负责：

- 配置类型定义
- 默认值与 `normalizeInfoOverlayConfig()`
- Settings Tree 节点构建
- `perform-node-action` 的增删改移动作
- 展示值与规则颜色的格式化

## 二、数据流

`ThreeDeeRender.tsx` 增加了一条 overlay 专用的轻量数据流，但仍然复用 3D panel 自己的订阅机制：

1. 从 `scene.infoOverlay.items[].path` 解析出 topic
2. 普通 path 直接订阅 `topicName`；legacy overlay path 通过 `legacyInfoOverlay.ts` 展开成原始 source topics
3. 当前帧到来时，以“topic -> 最新 raw message”形式缓存
4. 普通字段在 render 时用 `simpleGetMessagePathDataItems()` 轻量解码
5. legacy overlay 在 render 时按 C++ `planning_debug_tool` 规则本地拼出多行文本
6. 最终统一生成 `InfoOverlayFieldValue[]`

这样做的好处是：

- 不依赖 `MessagePipeline` React context，适合 3D panel 的独立 sync root
- 跟随 3D panel 的 seek / currentFrame 生命周期
- 不需要新增独立 player hook 或额外 panel context

### 2.1 Raw message cache

3D 场景本身会为 `/pnc/planning`、`/pnc/control` 等 topic 注册 converter，把原始消息转成 `visualization_msgs.msg.MarkerArray` 供渲染层使用。信息覆盖层不能直接复用这份“按 topic 聚合的最后一条消息”，否则 converted marker 会把 raw message 顶掉，导致 overlay 读到 `markers[]` 而不是原始 proto 字段。

当前实现约束为：

- overlay 缓存只保留 raw message
- overlay cache 只接受 `schemaName` 与原始 topic schema 完全一致的消息
- `visualization_msgs.msg.MarkerArray` 一类 converted 消息继续被显式拦截，作为额外保险
- 3D renderables 继续消费 converted 消息，两条链路分离

## 三、显示层

`RendererOverlay.tsx` 在 HUD 之前插入 `<InfoOverlay />`：

- 绝对定位在 canvas 上层
- `pointer-events: none`
- 先按 `position` 分组，再按 `row` 分组
- `sectionTitle` 作为每一行的可选标题
- 每一行内部再按 `min(columns, itemCount)` 做 grid
- 每个字段卡片内用 `label + value` 的 inline 结构压缩密度
- `bottom-right` 位置用于附加安全信息：双列组整体相对右/下边界保留安全边距，Safety Control 位于接近右列宽度的左列；右列贴底从上到下排列 Guardian 报警、Guardian 控制和 Safety Monitor。Guardian 报警增加时只向上扩展右列，而不会挤压底部两张状态卡。Guardian 报警取消底部 legacy 卡片的 `32ch` 上限，长报警字段不被卡片宽度上限强制换行
- legacy overlay（多行文本）的 value 使用等宽字体 + `pre-wrap`，贴近 rviz `OverlayText` 排版；顶部 overlay 的单卡宽度上限约为 `40ch`，`bottom-right` 卡片宽度上限为 `32ch`、小屏容器上限 `min(36vw, 520px)`（更宽视口分档放宽至 560/640px），同时右下角卡片的内部 padding 和列间距更大，避免长 key 把整行撑满且不触发自然换行
- legacy overlay 的 value 在 DOM 中按可收窄块级元素渲染，长行会在卡片宽度内自然换行，而不是把整行撑出卡片
- `ThreeDeeRender` 用 `renderState.topics` 判断普通字段及 legacy overlay 源 topic 是否存在，并把缺失 topic 列表传给 `InfoOverlayFieldValue`
- `InfoOverlayPanel` 在每个位置的 overlay 内容底部以弱化文字显示 `缺失 Topic` 和逐行 topic 列表；当 topic 存在但没有当前消息时，仍只显示 `—`
- 每个字段行使用带最小列宽的响应式 flex 布局；可用宽度不足时自动换行，不再压缩或裁剪后续列。Guardian 报警的激活字段在报警卡片内按单列逐行排列，优先保持长字段名可读
- `RendererOverlay` 提供快捷切换按钮，通过 `scene.infoOverlay.visible` 的设置 action 更新配置并持久化
- Safety Control / Safety Monitor legacy overlay 按源消息的 `risk_level > 0` 动态着色：分别为红色 / 橙色，未触发时均为绿色；没有对应消息时回退到字段配置的 `fallbackColor`
- `InfoOverlay` 使用 `ResizeObserver` 测量顶部根节点相对 3D 容器的高度；面板变小时只按顶部可用高度临时缩小字号，最低为 8px。右下 Safety 根节点始终使用 `position: absolute` 锚定在面板底部并完整展开，不参与顶部的字号或高度计算；空间不足时覆盖场景内容而不压缩或滚动顶部诊断文字。顶部 legacy 卡片优先利用三列的可用宽度减少折行。`scene.infoOverlay.fontSize` 不会被写回
- Safety 右下区会在最右侧预留 `ViewHelperOverlay` 的 128px 点击区域，避免 Safety 文本和滚动层遮住调整视角 gizmo。

## 四、Legacy Overlay 对齐规则

`legacyInfoOverlay.ts` 是旧 overlay 兼容层，职责不是“随便拼文字”，而是参考原 C++ 输出结构重建可读文本；其中 `Deviation Statistics` 不再把 C++ 数值结果视为绝对金标准，因为已确认 C++ 在部分录包里会累计出明显失真的 `Max Pose / Left / Right`（量级可达数千，而当前轨迹窗口和局部坐标量级只有几十米）。

1. 默认 layout 使用前端 alias `/__lichtblick/overlay/*.text`
2. 旧 layout path 继续兼容，仍允许 `/debug_tool/*_overlay.text`
3. 多板渲染会把 legacy overlay path 标记为 `:main` 或 `:slave`；按 alias/path 编排布局时必须同时兼容该 board 后缀
4. 订阅阶段把 overlay alias 展开成 C++ 实际使用的原始 topic
5. 渲染阶段按 overlay 类型分别执行 `buildChassisOverlay()`、`buildPlanningOverlay()`、`buildControlOverlay()`、`buildSafetyOverlay()`
6. 字段名、换行结构、部分枚举字符串和状态码文案尽量贴近 C++ 输出

### 4.1 Chassis overlay

- 主要由 `/localization/output`、`/vehicle_body`、`/psc/state_output`、`/sensorparam`、`/perception/*` 等消息拼接
- `Deviation Statistics` 不是写死常量
- **时间戳仅读 `common_header.timestamp_sec`**：对齐 C++ `planning_debug_tool`，不再有 fallback 链。允许 `timestamp_sec === 0`：proto3 未设置时默认 0，C++ 直接显示 epoch 时间，前端不再回退为 `—`。
- `Sensorparam` 行保持单行输出，格式为 `Sensorparam: <car_id>, DelayTime: ...`；即使 DelayTime 不可算（时间戳缺失），也会先显示 `car_id`（车辆编号），DelayTime 退化为 `—`，不再整体回落成 `Lost!`
- **Lead Vehicle 选择必须对齐 C++ `PredictionLeadVehicleCallback`**：只有 `/psc/state_output` 存在时才挑 lead，且只接受 `id == 99990 + psm.self_state.vehicle_pos - 1` 的那一条；旧实现直接取 `prediction_lead_vehicle[0]`，多车场景会选错车，导致 Deviation / Lead Vehicle Info 全错。dump 比对：本 bag `prediction_lead_vehicle` 为空且 `vehicle_pos=0`（期望 id 99989），C++ 与前端都正确得出 0 个 lead 帧。
- **Lead Vehicle 文本保留上一条命中的 prediction lead**：即使当前帧 `psm` 缺失或未命中 `id == 99990 + vehicle_pos - 1`，前端仍沿用上一条命中的 lead 文本，直到下一条有效 lead 到来；这与 C++ `lead_vehicle_` 不清空、只对 marker 发 `DELETEALL` 的行为一致。
- **Lead Vehicle 显示增加 local 坐标**：Prediction lead 从 `local_localize_state` 取（x, y, theta），V2V lead 从 `local_localize_result.position/euler_ypr` 取，与 ego 的 local 行格式一致；C++ overlay 文本只显示 UTM，前端主动增加 local 行便于快速比对前车与自车相对位置。
- `pub delay` 参考时钟统一改用**数据内时间**（2026-09-24 变更）：Planning/Control 用当前帧最近一条 `/localization/output` 的 `common_header.timestamp_sec`；Chassis 的 localization 行用 runtime state 里的 `prevLocalizationTimestamp`（上一条 localization），因此该行 delay ≈ 0 或负一个采集周期。localization 从未收到时全部回退为 `—`，**不再使用消息 `receiveTime`（播放器机器时间）**。`Sensorparam DelayTime` 与交通灯新鲜度改用同一 `overlayNowSec`（localization 时间，缺失时才回退 `currentTime ?? getFrameNowSec()`）。
- 前端会在 `ThreeDeeRender.tsx` 维护 `LegacyOverlayRuntimeState`
- 运行时状态在 seek 或 overlay path 变化时清空，避免历史值串帧
- `Deviation Statistics` 延续 C++ `HandlePoseHistory()` / `DataStatistics()` 的整体结构，但不把 C++ 输出值本身当作真值：
  - `position_error`
  - `left/right_position_error`
  - `mean_position_error`
  - `speed_error`
  - `mean_speed_error`
- **已确认 C++ 存在异常大 `Max Pose / Left / Right`**：在当前调试结论里，C++ `all_statistics_` 会把某些异常帧累计成数千量级的 `position_error / left / right_position_error`，这与该算法的 50m 历史窗口、局部坐标量级和当前轨迹几何都不一致。前端不应为了“复刻”这一异常值而主动放宽自己的轨迹窗口或坐标保护。
- **Deviation 不是和车辆起点比较**：这段算法比较的是“当前 ego pose”与“lead 历史轨迹上的匹配点”，不是车辆相对自身出发点的位移；因此如果看到 `2000m` 量级，优先视为异常累计而不是“车辆跑远了”。
- **坐标系默认走 local，不走 UTM**：对齐 C++ 默认 `FLAGS_rviz_use_utm_coordinate = false`。ego pose 使用 `local_localize_result.position / euler_ypr.x`；lead pose 取预测轨迹首点后，再用 `PredictionLeadVehicles.local_localize_state` 做 `TransformVehicleToLocalCoord()`。
- **Lead local 坐标补 2.535m shift**：当 `message_source == 2` 或 (`message_source == 1 && id == 0`) 且 `towing != 2` 时，按车头方向前移 `2.535m`，与 C++ `HandlePoseHistory()` 一致。
- **pose history 采样门槛对齐 C++**：ego / lead 历史都要求累计位移增量 `> 0.5m` 才入队；ego 历史按最新点裁剪到 50m，lead 历史按“离当前 ego 最近的点”回裁 50m，避免前端因过密采样或过长窗口把 Deviation 放大。
- **lead 缺失时清空 lead history**：只要当前帧没有命中 `id == 99990 + vehicle_pos - 1` 的 lead，前端就清空 `leadPoseHistory`，避免旧轨迹残留把后续 `Deviation Statistics` 拉偏。
- **seek / 初始加载会从 `renderState.allFrames` 回放历史**：C++ `all_statistics_` 是持续累积的；前端如果只看当前帧后的增量消息，`Max Pose / Mean Pose` 会长期偏小。现在 legacy overlay 在 seek 或首次拿到 `renderState.allFrames + currentTime` 时，会把 watched source topics 按时间顺序回放到当前时刻，重建 `LegacyOverlayRuntimeState` 和最新 raw topic cache。注意这里必须使用面板从播放器拿到的 `renderState.allFrames`，不能误用 3D 自己的 transform preload buffer。
- **历史重建按 20ms 定时采样，不按消息条数采样**：C++ `PublishTrackMarker()` 是固定 20ms timer 驱动；如果前端只在“某条 source message 到来时”才调一次 `updateLegacyOverlayRuntimeState()`，`mean_speed_error / mean_position_error` 会天然偏小或偏大。现在 seek / 初始加载会先按 watched source topics 取出 `<= currentTime` 的历史消息，再用 20ms 步长推进“最新消息快照”，把累计统计重建到当前时刻。这里的目标是对齐采样机制，不是复制 C++ 已知异常峰值。
- **legacy overlay source topics 必须 preload**：`renderState.allFrames` 只包含 `preload: true` 的 topic；如果 `/localization/output`、`/psc/state_output`、`/perception/em/predictionleadervehicle` 这类 legacy overlay 来源只走 `latest-per-render-tick`，历史回放会拿不到累计轨迹，表现为 `/debug_tool/chassis_overlay` 的 `Max Pose / Mean Pose` 已经很大，前端本地重建仍长期停在 `0.x`。
- **实时累计也按 `currentTime` 推进，不按消息事件推进**：当前帧 source topic 更新时，前端只刷新“最新 raw topic cache”；真正的 `Deviation Statistics` 累计改为随 3D panel 的 `currentTime` 变化每步推进一次，语义更接近 C++ timer 每 20ms 对“当前最新消息”采样。但若 C++ 因异常帧把 `all_statistics_` 冲到离谱量级，前端不以该结果作为追平目标。
- **自车加速度来源**：C++ 只在 `chassis_info_` 存在时追加 `, a: ...`，且值取 `chassis_info_->acceleration`；前端已对齐，不再误用 `localization.local_localize_result.linear_acceleration_in_vehicle.x`
- **前车加速度来源**：C++ 从 `perception_obstacle.v2v_chassis_acceleration` 取；前端已对齐，不再误用 `perception_obstacle.acceleration.x`
- **交通灯新鲜度检查**：通过 `runtimeState.lastTrafficLightTimestamp` 记录最新交通灯时间戳，仅当 `frameNow - lastTrafficLightTimestamp < 0.5` 时才显示交通灯颜色，否则显示 `"Color: Loss"`（对齐 C++ `NowInSeconds() - last_traffic_lights_timestamp_ < 0.5`）
- **收费站新鲜度检查**：`/perception/nn/tan` 只有在 `currentTime - toll_access.common_header.timestamp_sec < 1.0` 时才显示收费站信息；过期后隐藏，对齐 C++ `NowInSeconds() - last_toll_access_timestamp_ < 1.0`
- **`Sensorparam DelayTime` 是特例**：这行不走 `common_header.timestamp_sec`，而是直接读 `/sensorparam.header.timestamp_sec`，对齐 C++ `HandleSensorParamsTopic()`；该 topic 在样本里 `header.timestamp_sec` 常为 `0`，因此前端必须允许显示极大 delay，而不是回退成 `—`。
- **`formatInt()` 强转**：新增 `formatInt()` 辅助函数，用 `Math.trunc()` 截断浮点数，对齐 C++ `int()` 行为。已应用于 `global_localize_state`、`prediction error_code`、`hnp_work_status`、`message_source` 等枚举字段
- **`projectedS` 在 local 模式下不用 ego local yaw**：C++ `LocalizationCallback()` 在 `FLAGS_rviz_use_utm_coordinate = false` 时把 `theta_1_` 置成 `0`，`DataStatistics()` 里的 `s = match_pt.s + position_error * cos(theta_1_ - match_pt.theta)` 因此不会使用 `local_localize_result.euler_ypr.x`。前端现在已改为同样语义；此前误用 ego local yaw，会让 `s` 的有效区间判断和 C++ 不一致，直接拉偏 `position_error / mean_position_error`。

### 4.2 Planning overlay

- 数据主体来自 `/pnc/planning`
- `/pnc/planning` 在 3D 面板中也会被 converter 转成 `visualization_msgs.msg.MarkerArray`
- 如果 overlay cache 不区分 raw / converted，同 topic 的 marker 会覆盖原始 planning proto，表现为顶层出现 `markers[]`，文本区块则变成 `UNKNOWN`、`—` 或完全不更新
- 当前实现已经显式过滤掉这类 converted message，overlay 只读 raw planning message
- `scenario_type`、`stage_type`、`trajectory_type`、`ipts_function_mode` 等数值会转成 proto 对应的枚举文本
- `target_obstacle` 行的 `x`（纵向距离）固定两位小数，与录包对齐
- `error_code` 不按普通数字显示，而是按 bitmask 解码成错误名组合
- 错误名来源对齐 `pnc/modules/planning/common/alarm/error_code.h`
- 当多个 bit 同时置位时，前端会用 `A | B | C` 方式组合显示
- `lane_change_status`、`lane_borrow_status`、`lat_shift direction` 等空值回退按 C++ 默认语义处理，优先显示 `LANE_FOLLOW / NONE`，而不是前端自定义的 `UNKNOWN`
- **stop 决策距离**：`decision_type == 1`（stop）时距离只加 `safeDistance`，不加 `v * thw`；其他类型（ignore/follow/yield/overtake/nudge）则加 `v * thw + safeDistance`；`decision_type == 4`（merge from left/right）为 `baseX - extra`。曾误统一为所有类型都加 `v * thw`。
- **`limit_speed`**：前端维护一份与 C++ `max_speed_limit_` 对齐的缓存，只在 `em_lanes` 命中当前 `planning.lane_id` 时更新；未命中时沿用上一条有效值，而不是直接回落成 `0`
- **编队信息块**：编队模式（`pattern_type == PLATOONING`）时显示 `THW/speed diff/inter dist/is_in_same_lane/has_blocking_obstacles`，来自 `planning.join_platoon_status`；`inter dist` 超出 `[4m, 30m]` 时该行着色（<4 红、>30 橙）
- **标签与空格对齐 C++**：`Planning: Autonomy `、`target_lane_id` 与 `ego lane_id` 之间的额外空格、`is_replan` / `turn_signal` 行里逗号后的缩进，以及 `EPB` 大写标签都按 C++ 原字符串保留
- **`is_estop` 行**：`planning.estop.is_estop` 为 true 时显示 `is_estop: true, reason: <reason>`
- **`min_stop_distance` 行**：直接读取 `planning.min_stop_distance`，`formatFixed` 保留 2 位并附 `m` 单位，不做任何派生计算或着色

### 4.3 Control overlay

- 依赖 topic：`/pnc/control`、`/localization/output`、`/data_interface/chassis/chassis_info`、`/data_interface/chassis/vehicle_body`
- `control timestamp` 与 `pub delay` 保持单行文本，由 overlay 卡片按宽度自然折行
- `sequence number` 一律取 `common_header.sequence_num`，不优先 `header.seq`；部分 bag 中 `header.seq` 长期为 0，会覆盖真实递增计数（与 C++ `planning_debug_tool` 行为对齐）
- `standstill brake` 显示在 `emergency brake` 上一行，对齐新版本录包中的 overlay 文本
- `pitch` 从 `localization.local_localize_result.euler_ypr.y` 读取，并乘 `57.3` 转成角度，对齐 C++ `pitch_ * 57.3`
- `wheel_torque_actual` 和 `steering_actual` 为条件行，仅当 chassis*info 消息存在时显示（C++ 有 `chassis_info*` 检查才显示）
- `estimated mass` 与 `estimated mass(ebs)` 都带 `kg`，标签格式贴近 C++ overlay；数据源分别是 `control.vehicle_mass` / `/data_interface/chassis/vehicle_body.vehicle_mass_kg`
- `matched kappa` 按六位小数格式化（`formatFixed(..., 6)`），贴近 C++ `std::to_string(...)` 的输出风格

### 4.4 Safety overlays

- `/__lichtblick/overlay/safety_control`（兼容 `/debug_tool/safety_control_overlay`）对应 `/pnc/safety_control`
- `/__lichtblick/overlay/safety_monitor`（兼容 `/debug_tool/safety_monitor_overlay`）对应 `/pnc/safety_monitor`
- `/__lichtblick/overlay/safety_guardian_alarm`（兼容 `/debug_tool/safety_guardian_alarm_overlay`）对应 `/pnc/safety_guardian`
- `/__lichtblick/overlay/safety_guardian_control`（兼容 `/debug_tool/safety_guardian_control_overlay`）对应 `/pnc/safety_guardian`
- 默认布局里这四个 overlay 都在右下角：`Safety Control` 位于较窄的左列，较宽的右列从上到下为 `Safety Guardian 报警 / 控制 / Safety Monitor`。该编排按 alias/path 识别，因此已保存 layout 的原始 item 顺序无需迁移。
- `safety_control` / `safety_monitor` 当前保持“贴近 C++ 原文”的策略：
  - `safety_control` 首行显示 `SafetyControlInfo:`，与 RViz `PublishSafetyControlOverlayText()` 保持一致
  - `risk_type / risk_level / error_code` 按数值格式化
  - `sequence number` 从 `header.seq` 读取（C++ safety 用 `safety_command_->header.seq`，与其他 overlay 不同；其他 overlay 使用 `common_header.sequence_num`）
  - 即使 `emergency_brake_required` 是 bool，也保留 C++ 风格的数值显示
  - `obs id / obs distance / d_min` 从 `safety_control_debug.target_obstacle_id / current_distance / d_min` 读取，曾误用 `reserved_5 / reserved_1 / reserved_3`
  - 追加显示 `safety_control_debug.reserved_8 / reserved_9`，分别命名为 `ltcp_obs_x / ltcp_obs_y`，对应测试要求的 LTCP 目标坐标
  - 追加显示 `safety_control_debug.aes_lon_distance_buffer / aes_lat_distance_buffer / aeb_lon_distance_buffer` 三个 AES 缓冲距离字段
- 在 `pavaro_record_0_2026-06-22-17_13_14_2026-06-22-17_14_14` 这类样本包中，`safety_control` 原始数据本身大多为 0，仅 `sequence number` 连续递增；如果界面看起来“变化很少”，这通常是原始数据特征，不一定是前端取值错误
- `safety_guardian`（`safety_guardian_msgs.msg.SafetyGuardian`）没有 C++ overlay 参考，按前端自有格式展示：
  - `safety_guardian_alarm` 遍历 `alarms` 的实际字段，只输出值为 `true` 或 `1` 的项，保留原始字段名并统一显示为 `1`；这使旧、新 `AlarmOutput` 字段命名均可显示，且不会依赖字段号或前端白名单。没有激活项时 builder 输出“没有激活项”，报警卡仍显示以明确正常状态
  - `safety_guardian_control` 完整输出 `control` 的 `emergency_brake_required / emergency_steering_required / decelerate / steering`；两个紧急请求显示 `0/1`，`decelerate / steering` 是 `double` 用 `formatFixed` 显示
  - 颜色规则（`getLegacyInfoOverlayColor`，两列共用）：任一报警为真 → 整块橙色 `#ff8000`；`emergency_brake_required` 或 `emergency_steering_required` 为真 → 整块红色 `#ff0000`（红色优先）；否则默认灰 `#90a4ae`

### 4.5 字段级标色（chassis / planning / control）

内置 overlay 从"单块文本"改为**行级结构化输出**：`legacyInfoOverlay.ts` 的 builders 返回 `LegacyOverlayLine[]`（`{ text, color? }`），通过 `InfoOverlayFieldValue.legacyValue` 传给 `InfoOverlayPanel`，逐行渲染、行级 `color` 优先于整卡 `item.color`。判定集中在 `legacyInfoOverlay.ts`：

> 颜色只有两档：红 `#ff0000`（`LEGACY_OVERLAY_COLOR_ERROR`）/ 橙 `#ff8000`（`LEGACY_OVERLAY_COLOR_WARNING`），2026-09-24 确认不再新增黄色。字段/枚举依据见 `task.md`。

- **planning**（`buildPlanningOverlay`）：
  - `error_code` 非 0 一律红 `#ff0000`（`getPlanningErrorCodeColor` 不分级；0 无色，维持现状不引入轻/重位分组）
  - `IPTS_function_mode`：`NULL(0)` → 红；`MRC(4)` → 橙；1/2/3 正常（`Planning.proto:77` IptsFunctionMode）
  - `EPB:`（`epb_request`）：`1` TRUE → 红；`2` FALSE → 无色；其余/未设置(0) INVALID → 橙（`getPlanningEpbRequestColor`，语义对齐 `planning_debug_tool.cpp:3207`）
  - `lat_shift`：`lateral_shift_obstacle.direction !== NONE(0)` → 橙（正在横向避让；dis 不设阈值）
  - 编队 `THW/speed diff/inter dist` 行：`join_platoon_status.front_bumper_distance < 4m` → 红（过近），`> 30m` → 橙（队距过大）；字段缺失不判定（`getPlatoonInterDistColor`，2026-09-24 追加）
  - `is_estop: true` → 红；`collision_risk: true` → 红；`emergency_light: TRUE`、`temporary_stop_request: true` → 橙
- **control**（`buildControlOverlay`）：
  - `accelerate` `acceleration < 0` → 橙（不收紧阈值，2026-09-24 确认接受常亮）
  - `EPB brake` `parking_brake === 1` → 红
  - `steering` / `steering_actual` `|角度| > 70°` → 红（steering_actual 由 rad 换算为 deg，不照抄 C++ 未换算的 bug）
  - `steering offset` `|debug.lateral_debug.steering_offset| > 3°` → 红（口径=方向盘零点偏移，>3 需重新标零）
  - `estimated mass` / `estimated mass(ebs)` `|vehicle_mass − vehicle_mass_kg| > 5000kg` → 红（两行同步）
  - `emergency brake: true` → 红；`error_code != 0` → 红；`standstill brake: true` → 橙。`*_isvalid` 不做标色（FSM 状态而非错误）
- **chassis**（`buildChassisOverlay`）：
  - `prediction error_code != 0` → 红；`global state !== 10` → 橙（AHRS 枚举 10 唯一就绪）
  - `v/a` 速度行：`linear_acceleration_in_vehicle.x < 0` → 橙
  - `HNP status`：显示 `N (HNP_NAME)`，用 `VehicleBodyInfo.HnpStatus` 枚举名；`REJECT(1)/FAILURE(7)` → 红，`MRM_1~3(4/5/6)` → 橙，`OFF/READY/CONTROL` 正常
  - Lead Vehicle 速度行（Prediction `v2v_chassis_acceleration` 与 V2V 分支 `linear_acceleration_in_vehicle.x`）`< 0` → 橙；V2V 分支 `global state !== 10` → 橙
  - `Emlane source`：`quality 冻结`（`common_header.timestamp_sec` 落后参考时钟 >1s）→ 红（优先）；否则 `common_frame_id !== "hdmap"` → 橙
  - `Sensorparam: Lost!` → 橙。`PSM State` 与交通灯 `Color: Loss` 不做字段级标色
- **safety / safety_guardian 系列不含行级色**：整卡颜色保持由 `getLegacyInfoOverlayColor` 决定，行为不变

无行级色的行回落到整卡 `item.color`（`getLegacyInfoOverlayColor(...) ?? fallbackColor #90a4ae`）。`buildLegacyInfoOverlayValue` 保持导出、输出文本不变（由 `buildLegacyInfoOverlayLines` join 而来），既有测试与兼容性不受影响。

## 五、维护要点

1. `SceneSettings` 中 item/rule 的 path 下标是固定的：
   item index 在 `path[3]`，rule index 在 `path[5]`。
2. overlay 规则目前依赖字符串匹配；如果以后要加数值比较，优先扩展 `InfoOverlayRule` 和 `getInfoOverlayFieldValue()`。
3. 当前轻量解码链路只稳定提供 raw value；如果要恢复 enum 常量名，需要引入不依赖 `MessagePipeline` hook 的 schema 解码方案。
4. overlay 数据状态在 `didSeek` 和 path 变化时会清空，避免 seek 后残留未来值。
5. overlay alias 组合逻辑目前集中在 `legacyInfoOverlay.ts`；如果后续还要迁移更多 `/debug_tool/*_overlay` 文本，优先继续沿用这层，并先核对对应 C++ 组合代码与 proto 定义。
6. `normalizeInfoOverlayConfig()` 需要继续承担旧布局兼容职责，新字段应在这里补默认值。
7. `LEGACY_INFO_OVERLAY_SOURCES` 属于兼容协议的一部分；新 alias 和旧 `/debug_tool/*_overlay` 会共用同一份映射，修改来源 topic 前先确认 C++ 是否真的改过，不能只按录屏或截图调整。
8. 如果 overlay 字段突然读成 `markers`、`points`、`ns` 这类可视化结构，优先检查 message converter 是否把同 topic 的 raw message 覆盖掉了。
9. `Safety Control` / `Safety Monitor` 看起来“变化少”时，先核对 raw dump 是否本来就全 0；不要仅凭 UI 现象推断取值错误。
10. `getSequenceNumber` 仅读 `common_header.sequence_num`（对齐 C++ control/planning/chassis），不设 fallback 链——proto3 未设置时默认 0，C++ 直接输出 0，前端 fallback 到 `header.seq` 会导致与 C++ 值不一致。**注意**：safety overlay 的 `sequence number` 例外，C++ `planning_debug_tool` 中 safety control 直接用 `safety_command_->header.seq`，不是 `common_header.sequence_num`，因此 safety overlay 直接读 `header.seq`，不经过 `getSequenceNumber`。
11. `getMessageTimestampSec` 对齐 C++，仅读 `common_header.timestamp_sec`，无 fallback 链。允许 `timestamp_sec === 0`：proto3 未设置时默认 0，C++ 直接显示 epoch 时间，前端不再回退为 `—`。
12. `pub delay` 参考时钟（2026-09-24 起）：**不再用 receiveTime**。Planning/Control 取当前帧 `/localization/output` 的 `timestamp_sec`（`buildPlanningOverlay`/`buildControlOverlay` 内的 `referenceNowSec`）；Chassis localization 行取 `runtimeState.prevLocalizationTimestamp`（上一条，由 `updateLegacyOverlayRuntimeState` 在 localization 时间戳变化时维护，已纳入 seek/复用比较）。localization 从未到达时 `formatPubDelay` 返回 `—`。回放中消息可能比所取 localization 更新，delay 会显示为负值，属预期，便于排查取帧时机。
13. Lead Vehicle 必须按 `id == 99990 + psm.vehicle_pos - 1` 选车，且依赖 `/psc/state_output` 存在；否则 Deviation 会因选错车而出错。
14. `Sensorparam DelayTime` 是例外，必须读取 `sensorparam.header.timestamp_sec`；不要复用 `getMessageTimestampSec()`。
15. **overlay 字号使用 CSS px 且有 8px 下限**：`InfoOverlayPanel` 不按浏览器窗口宽度直接换算字号，而是通过 `ResizeObserver` 根据顶部区域的实际可用高度临时缩小字号。面板宽度不超过 1600px 或高度不超过 900px 时，先将偏好字号上限收至 11px；CSS 使用 `max(..., 8px)` 保证标签、字段值、legacy 文本和缺失 Topic 提示不小于 8px。顶部 legacy 卡片会优先使用三列的可用宽度减少折行；右下 Safety 区绝对定位、完整展开并覆盖场景内容，不参与顶部布局计算。该值不持久化，面板恢复空间后可回到配置字号；调整默认偏好仍只改 `scene.infoOverlay.fontSize`。
16. **Safety 布局按 alias/path 识别，而非 items 下标**：Safety Control 固定在左列，Guardian 报警、Guardian 控制和 Monitor 在右列贴底堆叠；不要依赖默认 layout 中的 item 数组顺序。Guardian 报警没有激活项时应显示“没有激活项”，而不是隐藏卡片或显示全 0 列表。
