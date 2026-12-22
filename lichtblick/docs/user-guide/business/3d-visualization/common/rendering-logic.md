---
title: 3D 渲染逻辑
order: 2
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/messageConverters/builtinConverters.ts
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/messageConverters/pncConverters.ts
  - packages/suite-base/src/messageConverters/markerHelpers.ts
  - packages/suite-base/src/messageConverters/colors.ts
  - packages/suite-base/src/panels/ThreeDeeRender/SceneExtensionConfig.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/
last_updated: 2026-10-13
---

# 3D 渲染逻辑

这页是 3D 业务图层的“可核对实现说明”。每个图层都按下面的链路解释：

```text
原始 topic + schema
  → converter / SceneExtension 选择输入
  → 字段有效性与业务条件判断
  → MarkerArray namespace 或 Renderable
  → 颜色、线宽、图标、标签和生命周期
```

代码中的变量名、namespace 和判断顺序以当前实现为准。截图只用于确认界面位置；要判断“为什么显示/不显示”，应优先对照本页字段条件。

## 统一规则

### Converter 输出

注册在 `builtinMessageConverters` 中的业务 converter 通常输出 `visualization_msgs.msg.MarkerArray`。`markerHelpers.ts` 提供 `makeCube`、`makeBoxEdges`、`makeLineStrip`、`makeWideLineStrip`、`makeLineLoop`、`makeArrow`、`makeText`、`makeMeshResource` 等构造函数。

- `marker.ns` 是 3D 设置树中的子图层名称，展开 topic 后可以单独控制显隐。
- `marker.id` 在同一 topic + namespace 内必须稳定或在整帧清理后重新编号。
- 普通帧通常先发 `makeDeleteAll()`，跨帧缓存图层则使用稳定 ID、精确 `makeDelete()` 或 `lifetime`。
- `normalizeVehicleFrameId(header)` 将业务消息的 frame 归一化到 3D 使用的 `vehicle`；没有有效 TF 时，消息可能存在但无法落到当前坐标系。
- `getEffectiveEventTime(event)` / `getEffectiveEventTimeNs(event)` 决定 Marker 的业务时间；缓存保活和 stale 回收按各模块规定的播放时间轴执行。

### 图例如何对应

图例不是重新计算一套颜色，而是根据 topic、namespace 和 `colors.ts` 中的颜色常量生成语义项。常见对应关系：

| 图例语义             | 代码来源                                                                |
| -------------------- | ----------------------------------------------------------------------- |
| 规划路径、速度色带   | `PLANNING_PATH_COLOR`、`speedToTrajectoryColor`                         |
| NN/FUOD/LOD 目标     | `NN_COLORS`                                                             |
| EM 障碍物类别        | `colorForObstacle`、`EM_TYPE_COLORS`                                    |
| NN/VLD/AVM 车道线    | `VLD_LINE_COLORS`、`VLD_CURB_COLOR`、`AVM_LINE_COLOR`                   |
| EM 车道线            | `EM_LANE_*_COLOR`                                                       |
| 参考线 / 转向        | `REF_LINE_CURRENT_COLOR`、`REF_LINE_OTHER_COLOR`、`REF_LINE_TURN_COLOR` |
| 决策 fence           | `PLANNING_DECISION_COLORS` 和 Dreamview 图片资源                        |
| 自车 / 领航车 / 挂车 | `EGO_*_COLOR`、`LEAD_*_COLOR`                                           |

## Converter 渲染契约

### `planningConverter`：`/pnc/planning`

输入 schema：`planning_msgs.msg.Planning`。这是目前字段判断最多的图层，topic 展开后主要检查 `path`、`traj`、`candidate_traj`、`parking_space`、`planning_info`、`main_decision`、`object_decision`。

#### 路径和轨迹

| 输入字段                              | 判断                                                                  | 输出                                                    | 样式                                                                   |
| ------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------- |
| `path_point[]`                        | 点数 `> 1` 才显示                                                     | `ns="path"`，`makeWideLineStrip`                        | `PLANNING_PATH_COLOR`，alpha `0.85`，宽 `0.35`                         |
| `path_point[]`                        | 长度 `>120` 时每 `12` 个取一个，否则每 `8` 个取一个；始终保留最后一点 | `ns="path_anchor"`，`SPHERE_LIST`                       | 点大小 `0.14`，从青绿色逐点轻微渐变                                    |
| `trajectory_point[].path_point.{x,y}` | 点数 `> 1` 才显示                                                     | `ns="traj"`，`LINE_STRIP` + `RIBBON_LINE_MESH_RESOURCE` | z=`0.1`，宽度 scale=`1.3`，每点颜色来自 `trajectory_point[].v`         |
| `candidate_trajectory[]`              | 每条的有效点数 `>1`                                                   | `ns="candidate_traj"`，最多 3 条线及各自 cost 标签                        | 按 `cost` 升序粉 / 绿 / 亮青蓝，alpha=`0.8 / 0.45 / 0.4`；宽 `0.11～0.25m`，z=`1.5 / 1.4 / 1.3m`；同色 14px cost 小字在各自轨迹上方 `0.15m` |

`path` 是规划路径的几何线；`traj` 是带速度信息的执行轨迹。两者不是同一组点，`traj` 故意抬高，避免和 `path` 重叠时 z-fighting。

候选轨迹的选择逻辑是：

1. 读取 `candidate_trajectory[].cost` 和 `trajectory_point[].path_point.x/y`；跳过非有限 x/y 点，有效点数不足 2 时不输出该候选。
2. `cost` 不是有限数时按 `Infinity` 排序，但仍可作为候选的低优先级回退。
3. 按 cost 升序排列，cost 相同时保持原始 `sourceIndex` 顺序。
4. 只取前 `MAX_CANDIDATE_TRAJECTORIES = 3` 条。
5. 按 cost 排名使用 `CANDIDATE_TRAJECTORY_COLORS` 的粉色 / 绿色 / 亮青蓝，线条 alpha 依次为 0.8 / 0.45 / 0.4（80% / 45% / 40% 不透明度）。有限 cost 的最小/最大值归一化为 `importance`，只用于线宽 `(0.22 + 0.28 * importance) * 0.5`。
6. 按 cost 升序将候选点设为 z=`1.5 / 1.4 / 1.3m`，最低 cost 候选最高，高于执行轨迹 `0.1m` 和通常 `1m` 的领航车预测轨迹（领航车原始 z 加 `1m`，候选固定层高以原始车体平面 z=0 为约定）；每条线在点列 25% / 50% / 75% 处插值生成同色、不透明的 14px `cost=0.00` 文本，z 为所属轨迹高度加 `0.15m`（`1.65 / 1.55 / 1.45m`）。非法 cost 显示 `cost=N/A`。线和文本共用 namespace，并在候选消失时同步删除。

#### 停车位和规划摘要

| 输入字段                                      | 显示条件                                        | 输出                                                    |
| --------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------- |
| `parking_space.id`、`parking_space.polygon[]` | `id` 是 number、`id >= 0` 且 polygon 点数 `>=3` | `ns="parking_space"`，绿色半透明 `LINE_LOOP`，宽 `0.3`  |
| `trajectory_point[]`                          | 至少有一个点                                    | `ns="planning_info"`，贴在轨迹起点的 `TEXT_VIEW_FACING` |

`planning_info` 文本由这些字段拼出：

```text
target_speed → km/h
stage_type   → getStageTypeName()
scenario_type → getScenarioTypeName()
lane_id → target_lane_id
error_code
```

格式为 `PLAN <speed>km/h <stage> <scenario> lane:<lane_id>-><target_lane_id> err:<error_code>`。因此只有 `path_point[]` 而没有 `trajectory_point[]` 时，路径会显示，但摘要文字不会显示。

#### 主决策：`main_decision`

主决策不是一个独立的 proto 结构，而是由 `Planning` 顶层字段合成。

停车决策按优先级判断：

| 优先级 | 条件                              | 文本 / 资源                                  |
| ------ | --------------------------------- | -------------------------------------------- |
| 1      | `estop.is_estop === true`         | `E-STOP` + `iconReasonEmergency`             |
| 2      | `reach_destination_stop === true` | `DESTINATION STOP` + `iconReasonDestination` |
| 3      | `pull_over_hold_req === true`     | `PULL OVER` + `iconReasonPullover`           |
| 4      | `temporary_stop_request === true` | `TEMP STOP` + `iconReasonObstacle`           |

命中任一条件后，`pushMainDecisionStop()` 输出 `ns="main_decision"`：

- `id=3998`：红色半透明窄长方体 fence，尺寸约 `0.35 × 11.625 × 3m`。
- `id=3999`：fence 边框。
- `id=4000`：`fence-main-stop.png` 图片平面。
- `id=4001`：`main-stop.png` billboard 图标，屏幕尺寸 `18px`。
- `id=4002`：可选的原因图标。
- `id=4003`：白色文本标签。

主决策 fence 的朝向来自 `getMainDecisionHeading()`：优先 `trajectory_point[0].path_point.theta`，没有时回退 `path_point[0].theta`，都没有则为 `0`。

变道/横向移动不生成主决策 fence，只生成图标和文字。方向优先级是：

1. `lateral_shift_obstacle.direction`：`1=LEFT`、`2=RIGHT`。
2. `lane_change_status.turn_signal`。
3. 顶层 `turn_signal`。

状态 `lane_change_status.status` 为字符串 `LANE_CHANGE_PREPARE` / `LANE_CHANGE`，或数值 `2` / `3` 时生成相应标签；如果只有 `lateral_shift_obstacle.direction`，生成 `SHIFT LEFT/RIGHT`。

#### 障碍物决策：`obstalce_decision`

注意当前代码字段名就是拼写错误的 `obstalce_decision`，文档和排查时不能写成 `obstacle_decision`。

真正进入渲染的 `decision_type` 只有：

|   值 | 语义        | 结果                                   |
| ---: | ----------- | -------------------------------------- |
|  `1` | STOP        | fence + icon                           |
|  `2` | FOLLOW      | fence + icon                           |
|  `4` | OVERTAKE    | fence + icon，必要时增加到障碍物的虚线 |
|  `3` | YIELD       | 当前实现跳过，不生成 fence             |
|  `5` | NUDGE       | 当前实现跳过                           |
| 其他 | IGNORE/未知 | 当前实现跳过                           |

在读取 fence 坐标前，必须满足 `obstalce_decision[].fence_point` 存在，且 `fence_point.x/y` 是有限数。缺失或非法时直接跳过，不能把 fence 画到原点；`z` 缺失回退 `0`，`fence_heading` 缺失回退 `0`。

每个有效决策的基础 ID 为 `100 + abs(trunc(obstacle_id)) * 10`，无效的 `obstacle_id` 回退到该数组项的 `i`。fence 中心使用 `fence_point`，尺寸为 `0.35 × 11.625 × 3m`。有 Dreamview 图片资源时使用：

```text
fenceObjectStop / fenceObjectFollow / fenceObjectOvertake
iconObjectStop  / iconObjectFollow  / iconObjectOvertake
```

没有图片资源时使用 `getFallbackDecisionBadgeResource()` 生成内联 SVG。`OVERTAKE` 只有在 `findPerceptionObstacleForDecision()` 找到对应障碍物，且障碍物中心与 fence 点的平面距离超过 `0.6m` 时，才绘制 `LINE_LIST` 虚线关联。

object decision 的 Marker 使用 `timePolicy.planningObjectDecision`，当前为约 `300ms`：短暂缺少决策时保留上一帧 fence/icon；决策集合缩小时，通过 `planningMarkerIdentitiesByTopic` 发送精确 DELETE 清理已经消失的 ID。不要用“下一帧没有 fence”直接判断代码错误。

### `pncRefLinesConverter`：`/pnc/ref_lines`

读取 `reference_lines[]`，每条的 `reference_points[]` 转成二维地面线：

- 第 `0` 条且点数 `>1`：`current_lane`，暖红色，宽 `0.25`。
- 其余且点数 `>1`：`other_lane`，暖棕色，宽 `0.18`，ID 从 `otherIdx=0` 递增。
- `turn_signal === 0`、`turn_point` 缺失或 x/y 非有限：不绘制转向图标。
- 有效转向点：`refline_turn` namespace 下先画球，再画箭头；`1` 为左转，`2` 为右转，箭头方向由 `turn_theta ± π/2` 得到。

`current_lane`、`other_lane`、`refline_turn` 是独立子项；参考线显示不代表规划执行轨迹 `traj` 一定存在。

### `pncSafetyConverter` 和 `routingConverter`

`pncSafetyConverter` 读取安全消息中的安全状态，输出：

- `safety`：状态文本，来自风险、等级、档位、转向灯和安全调试字段的枚举转换。
- `aes_virtual_target`：当 topic 是 `/pnc/safety_control`、`/slave/pnc/safety_control` 或 `/v2v/pnc/safety_control` 且 AES 调试目标有效时，绘制青色闭合轮廓/连线。
- V2V topic 的文本和几何使用紫色 `COLOR_V2V`，自车使用橙红色 `COLOR_EGO`。

`routingConverter` 读取 `routing_msgs.msg.RoutingInfo`：`direction=1/2` 映射为 `L/R`，其他为 `S`；`remain_distance > 0` 时显示 `方向 (剩余距离/总距离)`，否则只显示方向。输出是 `routing` namespace 的橙色 `TEXT_VIEW_FACING`，当前位置暂固定在 vehicle 原点上方约 5m，不是地图真实终点。

## 感知与车道 converter

### NN Objects

- `nnObjectsConverter` 读取 `objects[].box3d.center/dimensions/yaw/id`；点数不是数组时不生成目标。颜色按 topic 来源固定：`FUOD=NN_COLORS.FUOD`、`LOD=NN_COLORS.LOD`、`FU25D=NN_COLORS.FU25D`，不是按目标类别换色。
- 标签类型优先从业务 `od_obj_type` 映射，再回退 `type.type`；置信度优先 `box3d.score`，缺失时回退 `objects[].score`。

这些目标通常由 `foxglove.Markers` 的 `box`、`edge`、`label` 子项承载。坐标 frame 不是 `vehicle` 或无法通过 TF 时，消息仍可能在 Raw Messages 中可见，但 3D 不落图。

### `emObstaclesConverter`

每个 `em_obstacle[]` 的主要字段映射如下：

| 字段                                         | 作用                                                 |
| -------------------------------------------- | ---------------------------------------------------- |
| `position` + `length/width/height` + `theta` | 3D CUBE 和边框；z 为底面位置，模型中心按高度抬升     |
| `type` / `sub_type`                          | `colorForObstacle()` 选择类别颜色，sub_type 优先     |
| `velocity`                                   | 速度箭头；长度按速度缩放并限制范围，颜色使用速度色带 |
| `acceleration`                               | 橙色加速度箭头                                       |
| `polygon_point[]`                            | 橙色 `LINE_LOOP` 轮廓                                |
| `trajectory.trajectory_points[]` / 曲线      | 蓝色历史/预测轮廓线                                  |
| `measurements[].position`                    | 绿色传感器测量点                                     |
| `id`、`message_source`、距离、速度、尺寸     | 三行 label                                           |

label 的来源名为 `HOST`、`V2X`、`FUSION`；安全相关 topic 会使用醒目的安全颜色。`showDebugObstacles` 为 false 的 debug obstacle 不生成，也不会留在 AEB 合成层中。

### `predictionObstaclesConverter` / `predictionLeadVehiclesConverter`

预测对象先复用 `perception_obstacle` 的 box、label 和来源信息，再处理 `prediction_trajectory[]`：

- 每个对象只选 `probability` 最高的一条轨迹，不同时显示全部候选。
- 轨迹点取 `path_point.x/y`，颜色按 `trajectory_point[].v` 复用 planning 速度色带。
- `is_static` 为 true 时 box 使用灰色，并在 label 增加 `STATIC`；否则为 `MOVING`。
- `is_caution` 当前不参与颜色或显隐判断。

`PredictionLeadVehicles` 额外用 `LEAD#<id>` 标签和金色目标框表示 V2V 领航车；`control_command`、`chassis_info` 等字段目前只作为数据来源，不展开成 3D 图元。

### `sensorFrameMessageConverter`

普通 SensorFrame 按 `sensor_id` 优先、`frame.sensor_info.frame_id` 回退判断来源：包含 `lidar`、`radar`、`lod`、`fuod/fond/foud` 时进入对应来源分支。不同来源使用独立缓存和 namespace：

```text
lidar/{box,edge,label}
radar/{box,edge,label}
lod/{box,edge,label}
fuod/{box,edge,label}
```

`frame.detected_objects`、`tracked_objects`、`objects` 会合并处理；目标 ID 优先 `track_id`，缺失回退 `id`。LiDAR/LOD/FUOD 使用短 TTL，Radar 使用最近邻槽位匹配和独立槽位保活，避免不同来源交替到达时互相清除。

Fusion OCC 是例外：topic 精确匹配 `/perception/nn/fusion_occ` 后只读取 `frame.objects`，不进入 inner 多源缓存；`polygon` 生成 `fusion_occ/polygon`，`center + velocity` 生成 `fusion_occ/velocity`，`track_id → id → 数组下标` 生成 `fusion_occ/label`。该分支每帧全量 `DELETEALL`，polygon 不足两点、速度低于 `0.1m/s` 或坐标非有限时分别跳过对应图元。

### `occObstaclesConverter`、`occPolygonsConverter`

- `OccObstacles` 没有完整 3D box 字段，使用 `occ_points[]` 生成 footprint 填充和闭合边线；速度/加速度存在时分别生成箭头，避免把 OCC 当成 EmObstacle 立方体。
- `OccPolygons` 按普通/目标 topic 使用 `OCC_POLYGON_COLOR` / `OCC_TARGET_POLYGON_COLOR`，填充和边界是独立 namespace。

## NN / EM converter

### `nnLaneLinesConverter`

每个 `lanelines[]` 的每个 `line3d[]` 独立输出线条：

- 有 `line3d.points[]` 时直接使用点；没有点时对 `line_curve.{xmin,xmax,curve[]}` 采样。
- `type` 为 `2/4/8` 时使用虚线参数 `dashLength=1.2`、`gapLength=0.8`；其他类型为实线。
- `color=1` 为白色，`color=2` 为黄色，未知使用灰白色；`type=9` 路沿使用 `VLD_CURB_COLOR`。
- `position` 决定线宽和标签优先级；`EGO_L/EGO_R`、`ADJ_L/ADJ_R` 才会显示 label。
- `/perception/nn/vld` 的标签前缀为 `[VLD]`；当前分支 `/perception/nn/avm_edge` 使用 points-only，普通线为固定 `AVM_LINE_COLOR` 品红色，`type=9` 路沿为蓝色，并使用 `[AVM]` 前缀。

### `emLanesConverter`

`lane_mark[]`、`lane_info[]`、左右道路边界分成不同 namespace：

- `lane_mark.pts_vehicle_coord` 或曲线：普通 `lane_mark`；虚线按 lane marking 类型绘制。
- `lane_info.pts_center` 或 `curve_center`：`lane_center`，红色低透明度。
- `lane_info.lane_type === 3` 关联的左右线：`emergency_lane`，白色强化线。
- `left_road_boudary[]` / `right_road_boudary[]`：分别是红色 `left_boundary` 和蓝色 `right_boundary`。
- `roadmark_id != 0` 且 `roadmark_type` 为 `5` 或 `301` 时，先把 `mark_center` 投影到中心线，再生成白色 `stop_line` 和隐藏 anchor；没有足够中心线点或投影失败时不生成。
- 车道 ID label 沿线按距离稀疏放置，格式为 `lane_id(lane_order)`；`stop_line_info` 的文字为 `STOP_LINE`，默认隐藏。

`TrafficControlAnchors`、`TrafficLights`、`TollGates` 会消费这些 stop-line/定位关系，但隐藏 anchor 本身不是用户要看的业务图元。

### `nnTrajectoryConverter`、`localizationPoseConverter`

- `nnTrajectoryConverter` 只读取 `points[].x/y`，有效点数 `>1` 时生成 `trajectory` namespace 的青色宽线；没有有效点时只输出清理结果。
- `localizationPoseConverter` 将定位结果的位姿和方向转成 pose 图元；它依赖消息的定位字段和 TF，字段缺失时不会凭空创建方向箭头。

## SceneExtension 渲染契约

### 业务组合扩展

| extensionId                      | 输入和判断                                                                                                                   | 输出/显示                                                                                                        |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `foxglove.EgoVehicles`           | `/hmi/vehicle_config` 的 `towing`、`vehicle_length`；共享 `/perception/em/inner/lidar_trailer_detection` 的 `valid/angle`    | 向 `foxglove.Markers` 发布 `ego_model`；牵引车红色，挂车白色；只有 towing 有效且挂车长度超过阈值才画挂车         |
| `foxglove.TrackHistory`          | 活动板 `localization/output`、领航车预测、共享 `/psc/state_output`；按播放时间和距离抽样                                     | `track_history` 下 `ego_vehicle_path` / `lead_vehicle_path`，白/红离散点线；板卡切换清缓存                       |
| `foxglove.AebTargets`            | 安全 topic 数组槽位 `1/3/5` 的 ID 与普通 EM obstacles 按 ID 关联；障碍物需存在且通过 debug 过滤                              | 合成 `safety_aeb_targets` 的 `aeb` 文本标记；无 ID、无匹配目标或 debug 被过滤时不显示                            |
| `foxglove.LeadVehicleEmFilter`   | 只有 EM obstacle 与对应 prediction topic 都可见，并且时间偏差在允许范围内才工作                                              | 在原 EM topic 上替换/过滤领航车 marker，避免 EM 与 prediction 重复画同一对象                                     |
| `foxglove.FrontFourDRadar`       | `/data_interface/sensor/front_4d_radar` 的 `radar_obs[]`，ID、type、位置、速度有限；另订阅活动板定位用于姿态关联             | 俯视 polygon/图标、速度箭头和 label；静止/运动按速度阈值分红/黄，行人/摩托使用 PNG billboard                     |
| `perception_nn_msgs.NNOccupancy` | `sparse.voxels` 或 dense `occ_state`；压缩必须为 `COMPRESSION_NONE`；按 `showFree/showUnknown/showType*` 和 `maxVoxels` 过滤 | 单个共享 BoxGeometry 的 InstancedMesh；颜色按 semantic/surface/state，默认隐藏 free/unknown，occupied 等默认显示 |
| `foxglove.TrafficLights`         | 共享 `/perception/em/lanes` 提供 stop-line anchor，活动板定位 + `/perception/nn/tlr` 提供灯态；按 lane ID/关联关系匹配       | 合成交通灯图层和停止线状态，灯色来自状态枚举；缺定位、anchor 或灯态不显示                                        |
| `foxglove.TollGates`             | `/perception/nn/tan` 状态与 `TrafficControlAnchors` 的 toll anchor 匹配；状态必须可渲染                                      | `TopicEntities` 中生成抬杆模型/状态颜色/标签；状态不合法或没有 anchor 时为空                                     |
| `foxglove.TrafficControlAnchors` | 直接读取原始 EM lanes 的 stop-line 几何和车道关联，不依赖隐藏 marker 唯一提供关系                                            | 为 TrafficLights/TollGates 提供空间锚点；anchor 本身通常不可见                                                   |

### 标准 schema 扩展

这些扩展不是业务字段 converter，但也属于 3D 渲染链路。判断主要由 schema、frame、消息有效性和用户设置决定：

| extensionId                                       | 输入                                            | 关键显示条件                                                                     |
| ------------------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------- |
| `foxglove.Markers`                                | `visualization_msgs/Marker(Array)`              | topic 和 namespace 可见；ADD/DELETE/DELETEALL、lifetime 和 frame/TF 决定最终图元 |
| `foxglove.PointClouds` / `foxglove.VelodyneScans` | PointCloud2 / Velodyne                          | 点云字段能解码、frame 可变换；点大小、颜色场、历史长度由设置决定                 |
| `foxglove.LaserScans`                             | LaserScan                                       | ranges/angle 有效，按 frame 投影到 3D；点大小和颜色由设置决定                    |
| `foxglove.Images` / `foxglove.Cameras`            | Image、CompressedImage、CameraInfo、Calibration | 图像可解码且 CameraInfo/标定匹配；投影模式还需要相机 frame 的 TF                 |
| `foxglove.OccupancyGrids`                         | OccupancyGrid                                   | 栅格尺寸、resolution、data 有效；透明度/颜色映射由设置决定                       |
| `foxglove.Polygons`                               | PolygonStamped                                  | 点数足够形成线/面；透明度和边界由 topic 设置决定                                 |
| `foxglove.Poses` / `foxglove.PoseArrays`          | Pose、PoseArray、PosesInFrame、NavPath          | pose 数组和 frame 有效；箭头/路径按 schema 类型绘制                              |
| `foxglove.SceneEntities`                          | Foxglove SceneUpdate/SceneEntities              | create/update/delete 操作按 entity ID 维护，缺 delete 可能保留旧实体             |
| `foxglove.Urdfs`                                  | URDF、JointState、TF                            | 模型资源可加载、关节名能匹配；资源或 TF 缺失时模型部分为空                       |
| `foxglove.FrameAxes` / `foxglove.SceneSettings`   | TF、3D 场景设置                                 | frame 显示、坐标轴、背景、跟随模式等由设置控制                                   |

## 按画面反查的最短路径

1. 展开 **Settings → Topics → topic → namespace**，先确认对应子项没有被隐藏。
2. 打开图例小三角，确认图例语义是否对应实际 namespace；图例有条目但画面为空，继续检查字段条件和 TF。
3. 用 Raw Messages 查看上表中的原始字段，不要只看 converter 生成后的 `markers[]`。
4. 对 `planning` 特别检查：`trajectory_point[]`、`candidate_trajectory[]`、`parking_space.id/polygon`、`estop`、`lane_change_status`、`obstalce_decision[].decision_type/fence_point`。
5. 对 SceneExtension 检查其全部输入是否同一时间点可用；组合扩展通常不会用主板数据补齐从板缺失输入。
6. 若“上一帧残留”或“偶发不显示”，再看 `DELETEALL`、稳定 marker ID、`lifetime` 和播放时间，而不是先改颜色或线宽。

各业务页负责操作入口和样例；本页负责实现级渲染契约。新增或修改 converter/SceneExtension 时，应同步更新对应表格和字段判断。
