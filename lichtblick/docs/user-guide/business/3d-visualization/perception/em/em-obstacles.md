---
title: EM 障碍物
sidebar_topic: /perception/em/obstacles
order: 31
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Markers.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/LeadVehicleEmFilter.ts
  - packages/suite-base/src/panels/ThreeDeeRender/legendTopicMap.ts
last_updated: 2026-09-20
---

# EM 障碍物（/perception/em/obstacles）

本页只打开两个图层：`ego_model` 作为自车基线，以及 `/perception/em/obstacles`。截图中左侧 topic 已展开，图例的“障碍物”分类和 topic 右侧小三角也已展开，所以可以直接对照颜色、类型和渲染结果。

![EM 障碍物 topic、3D 结果与展开后的完整图例](../../../../images/3d-em-obstacles.png)

## 这张图怎么看

- 左侧 `/perception/em/obstacles` 展开后，`accel`、`box`、`edge`、`heading`、`label`、`measurement`、`polygon`、`velocity` 是该 topic 的显示开关；本页截图保留了默认可见项。
- 图例分类“障碍物”要先点分类小三角，再点 topic 行右侧的小三角，才能看到 `VEHICLE`、`PEDESTRIAN`、`BICYCLE`、`TRAFFICCONE`、`UNKNOWN`、`UNKNOWN_MOVABLE`、`UNKNOWN_UNMOVABLE`、前车模型、运动信息和标签说明。
- 右侧画布中的彩色框、类型标签、朝向箭头和速度箭头共同构成障碍物渲染结果；`ego_model` 的牵引车、挂车只用于提供稳定的自车参照。

## 数据如何组成

`/perception/em/obstacles` 由 EM 障碍物消息直接转换为 `foxglove.Markers` 可渲染的 Marker 集合。障碍物类型/子类型决定语义颜色；长宽高决定 box 尺寸；航向字段决定白色 heading 箭头；速度字段决定速度箭头的方向和颜色；ID、类型、距离、速度、尺寸等字段组成标签文本。领航车重复目标的剔除由 `LeadVehicleEmFilter` 根据同板卡的 `predictionleadervehicle` 状态决定。

## 看不到时怎么排查

### 每个障碍物的渲染判断

| 字段                                               | 判断/计算                                                                    | 输出                                                          |
| -------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `position.{x,y,z}`、`length/width/height`、`theta` | 几何必须能得到有限位置和尺寸                                                 | `box` 半透明 CUBE、`edge` 边框；`theta` 转为 yaw 四元数       |
| `type`、`sub_type`、`common_header.version`        | 先按版本选择 taxonomy，再按子类型取颜色；`safety_related` topic 覆盖为橙红色 | 框、边框颜色与图例类型一致                                    |
| `velocity.{x,y,z}`                                 | 速度模长大于 `0.1m/s`                                                        | `velocity` 箭头，从车头前方发射，方向为 `atan2(vy,vx)`        |
| `acceleration.{x,y,z}`                             | 加速度模长大于 `0.05m/s²`                                                    | `accel` 橙色箭头，长度按模长缩放并封顶                        |
| `polygon_point[]`                                  | 至少 3 点                                                                    | `polygon` 闭合轮廓；少于 3 点不以原点降级                     |
| `trajectory.trajectory_points`                     | 大于 1 点                                                                    | `trajectory` 蓝色历史轨迹，线宽 `0.06`、alpha `1`             |
| `trajectory.trajectory_curve`                      | `end > start`，采样后至少 2 点                                               | `traj_curve` 黄色 CubicCurve 采样线，线宽 `0.04`、alpha `1`  |
| `measurements[].position`                          | 数组非空                                                                     | `measurement` 绿色点列                                        |
| `id`、距离、速度、尺寸、`message_source`           | `id` 无效时回退数组下标                                                      | `label`，包含 `#id`/来源、距离、速度、子类型和尺寸            |

`showDebugObstacles=true` 时，只保留 `is_debug_obstacle` 缺失或等于 `1` 的目标；关闭后全量显示。与领航车重合且已被领航车过滤的目标不会重复绘制。

### 目标过滤和领航车重复目标过滤

普通 EM topic 有两层过滤，分别由不同位置负责：

1. **debug 目标过滤**由 `emObstaclesConverter` 在逐目标生成 marker 前执行 `shouldShowDebugObstacle()`。3D 设置中的 `showDebugObstacles` 默认是开启；开启时，`is_debug_obstacle` 缺失或数值为 `1` 的目标保留，存在且不为 `1` 的目标会连同 `box`、`edge`、`heading`、`velocity`、`accel`、`polygon`、`trajectory`、`measurement` 和 `label` 一起跳过。关闭时不检查该字段，全部目标保留。
2. **领航车重复目标过滤**由 `LeadVehicleEmFilter` SceneExtension 在 `/perception/em/obstacles` 已显示，并且同一板卡的 `/perception/em/predictionleadervehicle` 也显示且有非空 `prediction_lead_vehicle[]` 时触发。它以播放时间轴中不超过 `150ms` 的最近 prediction 样本作为判断依据；样本有效时，普通 EM 中 `platoon_veh_order == 0` 的目标被过滤，让领航车只由 predictionleadervehicle 图层绘制，避免出现两套重叠框。

主板匹配关系是：

```text
/perception/em/obstacles
  ↔ /perception/em/predictionleadervehicle
```

从板匹配关系是：

```text
/slave/perception/em/obstacles
  ↔ /slave/perception/em/predictionleadervehicle
```

主/从板切换后，extension 会用当前板卡对应的 topic；不会把主板的 prediction 状态拿来过滤从板 EM 目标。prediction topic 隐藏、prediction 数组为空、两条消息的接收时间相差超过 `150ms`，或当前播放时间还没有到该样本时，`filterPlatoonLead=false`，普通 EM 会继续绘制包括 `platoon_veh_order == 0` 在内的全部目标。

1. 确认左侧 `/perception/em/obstacles` 的复选框已打开；如果只关闭 `box`，仍可能看到标签或箭头，但不会看到障碍物框。
2. 确认播放时间点存在该 topic 的消息，并检查时间基准、主/从板选择是否与消息来源一致。
3. 检查 Settings 中的目标过滤器：`measurement`、`polygon` 等默认可能关闭；关闭 `label` 或 `heading` 只会隐藏相应标注，不代表障碍物数据为空。
4. 如果只多出一套与领航车重叠的普通 EM 框，检查对应板卡的 `predictionleadervehicle` 是否可见、是否有非空数据，以及两条消息是否在 `150ms` 时间窗口内；这是领航车过滤未触发的预期原因。
5. 如果 topic 有消息但图例没有条目，通常是 schema 不匹配、转换器没有注册或消息字段缺失；如果图例有条目但画布为空，优先检查坐标系/TF 和消息时间戳。
