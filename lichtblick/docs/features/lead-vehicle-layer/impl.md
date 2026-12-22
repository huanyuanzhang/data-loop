# 领航车图层 — 实现细节

> 产品思考见 [design.md](./design.md) · 功能概览见 [README.md](./README.md)

## Converter 路由

`predictionLeadVehiclesConverter` 是 `PredictionLeadVehicles → MarkerArray` 的唯一注册路由。
converter 先按精确 topic 判断：

- `/perception/em/predictionleadervehicle`
- `/slave/perception/em/predictionleadervehicle`

两个 topic 使用领航车模型分支；其他同 schema topic 继续使用原有 box、edge、heading、focus 与轨迹诊断样式。输出是完整快照，每条消息以 `DELETEALL` 开始并在同一 MarkerArray 中发布全部替换 marker。

## 几何

每个条目只读取 `prediction_obstacle.perception_obstacle` 的位置、航向、尺寸、速度、分类和轨迹：

- 整车长度：`perception_obstacle.length`；
- 后轴中心：`position + (length / 2 - 3.9875 - 2.5335) × heading`；
- 牵引车尺寸：`7.975 × 2.55 × 3.95m`；
- 牵引车中心：后轴中心向前偏移 `7.975 / 2 - 1.454`；
- 带挂条件：`length > 7.975`；
- 挂车长度：`length - 3.9875 - 2.5335 - 0.3`，小于等于 `0.1m` 时不创建；
- 铰接点：后轴中心向后 `0.3m`；
- 挂车航向：`theta + trailerAngle`。

`pred_v2v_hmi_veh_conf.vehicle_length/towing` 被明确忽略。`tralier_valid=true` 且
`tralier_angle` 是有限数值时使用该角度；否则角度为零，但只要整车长度满足条件仍绘制挂车。

缺失或非有限的位置、航向、长宽高会跳过该条目，不生成虚构几何。条目按外层 `id` 排序后分配稳定 marker slot；标签 ID 优先使用内嵌 obstacle ID，分类按消息顶层版本选择 taxonomy。轨迹按概率选择第一条并复用统一的速度渐变样式。

## 时间、TF 与清除

marker 使用 `getEffectiveEventTime(event)` 得到的源消息有效时间，并使用消息归一化后的 frame。converter 不保留跨 topic 状态；`LeadVehicleEmFilter` 在 3D 播放帧内管理 prediction 和 EM 的时间关联。

## 主从板与默认布局

默认 layout 打开 canonical `/perception/em/predictionleadervehicle`，显式打开
`lead_vehicle`、`trailer`、`prediction_trajectory` 和 `label` namespace。全局板卡切换通过
`switchBoardTopicVisibility()` 把显隐配置迁移到 `/slave/perception/em/predictionleadervehicle`。

`lead_vehicle_model` 配置、SceneExtension 注册和文件均已删除。图例直接匹配主、从两个真实 topic，并且规则位于通用 EM 匹配之前。

`LeadVehicleEmFilter` 精确订阅当前板的 EM 和 prediction 原始 topic，prediction 以 `{ count, receiveTime }` 保存至多 4096 条有序样本。每个 `startFrame(currentTime)` 只考虑 `receiveTime <= currentTime` 的 prediction，从中选择最接近当前 EM 的样本；仅在 prediction topic 可见、数量大于零且 `abs(emReceiveTime - predictionReceiveTime) <= 150ms` 时过滤 `platoon_veh_order=0`。它复用 `buildEmObstacleMarkers()` 构造完整快照，并通过 `Markers.addMarkerArray(emTopic, ...)` 覆盖原 EM topic 的 marker，而不创建 synthetic topic。extension 注册在 `Markers` 前，保证同一帧完成覆盖和位姿更新。seek、面板清理和数据源切换清空本地状态，等待回放 backfill 重建。
