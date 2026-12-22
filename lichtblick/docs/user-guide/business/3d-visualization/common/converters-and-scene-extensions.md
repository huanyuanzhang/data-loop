---
title: 转换器与 SceneExtension
feature_id: perception-3d-visualization
order: 1
source_paths:
  - packages/suite-base/src/messageConverters/builtinConverters.ts
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
  - packages/suite-base/src/messageConverters/laneAndPathConverters.ts
  - packages/suite-base/src/messageConverters/pncConverters.ts
  - packages/suite-base/src/panels/ThreeDeeRender/SceneExtensionConfig.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/
ai:
  capabilities:
    - topic.list
    - topic.schema
    - panel.settings.set
---

# 3D Topic 转换器与 SceneExtension 清单

> 需要逐字段核对“为什么显示/为什么不显示”时，进入各自的 topic / SceneExtension 页面。本页只保留组件清单和所有权关系；[3D 渲染逻辑](./rendering-logic) 只做总览索引，不能替代独立页面中的渲染契约。

## 三处同步约定

后续新增或修改 3D 功能时，必须同步更新：`docs/features/` 中的开发指导、实际源码、以及 `docs/user-guide/business/3d-visualization/` 中对应的用户说明。独立页面至少要记录输入字段、判断条件、输出 namespace/图元、颜色/图例、生命周期和不显示原因；截图缺失时保留截图占位，不能只写一段概括文字。

这页回答“一个 Topic 到底由谁画出来”。Lichtblick 的 3D 数据有两条路径：

```text
业务消息 Topic
  ├─ message converter → visualization_msgs/MarkerArray → foxglove.Markers → 3D 图元
  └─ SceneExtension 直接订阅 schema/topic → 自己维护 renderable → 3D 图层
```

因此，Topics 列表里的名称是数据源 topic；`SceneExtension` 是负责绘制和维护图层的实现，不一定会以同名 topic 出现在列表中。

## 一、业务消息转换器

以下转换器在 `builtinMessageConverters` 中注册。除特别说明外，转换器按消息 schema 匹配 topic，因此同一 schema 下的自定义 topic 也可能被覆盖。转换后的 MarkerArray 通常由 `foxglove.Markers` 按 namespace 分组显示。

### 感知、障碍物和预测

| 转换器                            | 输入消息 / 常见 topic                                                                     | 3D 中显示的内容                         | 典型样式                                                |
| --------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------- |
| `nnObjectsConverter`              | `perception_nn_msgs.msg.Objects`；NN Objects/FUOD/LOD/FU25D topic                         | 目标 3D 框、边线、类别和速度/距离标签   | 按 NN 来源使用不同颜色；topic 中的 namespace 可单独显隐 |
| `emObstaclesConverter`            | `perception_em_msgs.msg.EmObstacles`；常见 `/perception/em/obstacles`                     | EM 融合障碍物框、边线、类别、速度和距离 | 按障碍物类别语义着色                                    |
| `occObstaclesConverter`           | `perception_em_msgs.msg.OccObstacles`                                                     | OCC 障碍物轮廓/目标信息                 | 按 OCC 对象信息绘制轮廓和标签                           |
| `occPolygonsConverter`            | `perception_em_msgs.msg.OccPolygons`；`/perception/em/occ_polygons`                       | OCC 多边形填充和边界                    | 半透明面 + 彩色边界；目标 topic 使用单独颜色规则        |
| `predictionObstaclesConverter`    | `perception_em_msgs.msg.PredictionObstacles`；`/perception/em/prediction`                 | 预测障碍物框、预测轨迹和标签            | 目标框与轨迹分层显示；轨迹可按速度连续着色              |
| `sensorFrameMessageConverter`     | `perception_em_msgs.msg.SensorFrameMessage`                                               | 传感器帧中的检测/跟踪/融合目标          | 按传感器来源和对象类别区分；fusion OCC 单独全量刷新     |
| `predictionLeadVehiclesConverter` | `perception_em_msgs.msg.PredictionLeadVehicles`；`/perception/em/predictionleadervehicle` | 领航车模型，或普通领航车预测框和轨迹    | 领航车使用专用模型/颜色；V2V 等其他 topic 使用诊断样式  |

### 车道、路径、定位和 PNC

| 转换器                      | 输入消息 / 常见 topic                                                     | 3D 中显示的内容                  | 典型样式                                                          |
| --------------------------- | ------------------------------------------------------------------------- | -------------------------------- | ----------------------------------------------------------------- |
| `planningConverter`         | Planning 轨迹消息；常见 `/pnc/planning`                                   | 规划轨迹、速度箭头、轨迹标签     | 按速度使用连续色带，图例显示速度语义                              |
| `nnTrajectoryConverter`     | NN 轨迹消息                                                               | NN 预测/候选轨迹                 | 轨迹线和方向/速度信息                                             |
| `nnLaneLinesConverter`      | NN 车道线消息                                                             | NN 车道线和边界                  | 按车道线类型/来源着色                                             |
| `emLanesConverter`          | EM 车道线消息；常见 `/perception/em/lanes`                                | 车道线、中心线、边界线和相关标签 | 实线/虚线、线宽和颜色表达车道语义                                 |
| `pncRefLinesConverter`      | PNC 参考线消息                                                            | 当前车道、邻车道、转向参考线     | 按 `current_lane`、`other_lane`、`refline_turn` 等 namespace 区分 |
| `pncSafetyConverter`        | PNC safety control；常见 `/pnc/safety_control`、`/v2v/pnc/safety_control` | 安全状态文本、AES 虚拟目标和连线 | 告警文本和虚拟目标使用安全语义颜色                                |
| `routingConverter`          | Routing 消息                                                              | 路由终点/目标标记和文本          | 目标点 + 标签                                                     |
| `localizationPoseConverter` | 定位姿态消息                                                              | 定位姿态/方向                    | 位姿图元和方向信息                                                |

`pncPlanningDebugPlotsConverter`、`pncControlDebugPlotsConverter` 是给 Plot 面板使用的转换器，不属于 3D 场景图层；它们列在注册表中，但不会在 3D Topics 中产生可见图元。

### 坐标、标定和传感器辅助转换器

| 转换器                            | 输入                            | 作用                                                              |
| --------------------------------- | ------------------------------- | ----------------------------------------------------------------- |
| `tfConverter`                     | TF/FrameTransforms 消息         | 建立坐标变换树，供所有带 `frame_id` 的 3D 图层定位                |
| `calibrationConverter`            | `/sensorparams` 外参            | 转换并提供传感器外参/TF                                           |
| `sensorParamsCameraInfoConverter` | `/sensorparams` 相机参数        | 生成 `CameraInfo`，供相机帧视图和图像投影使用                     |
| `pointCloudSourceTypeConverter`   | 带 `source_type` 的 PointCloud2 | 将车端 source type 归一化为 3D 使用的坐标系（如 `vehicle`）       |
| `radarPointCloudConverter`        | 雷达点云消息                    | 将雷达字段转换成标准 PointCloud2 字段，支持位置、强度、速度和概率 |

定位经纬度相关的 `localizeOutputLocationConverter`、`globalLocalizeResultLocationConverter`、`sensorGpsLocationConverter` 输出的是 `foxglove.LocationFix`，主要供 Map 面板使用，不是 3D 图元转换器。

## 二、内置 SceneExtension

SceneExtension 直接订阅标准 schema 或特定业务 topic，并负责自己的缓存、时间对齐、renderable 和设置项。下面的 extension ID 是源码中用于配置覆盖和查找的 ID。

| extension ID                     | 实现                    | 负责的图层/数据                                    | 常见配置或显示方式                                                                 |
| -------------------------------- | ----------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `foxglove.Markers`               | `Markers`               | `Marker` / `MarkerArray`，承接业务 converter 输出  | topic 显隐、namespace 显隐、Marker 的颜色/透明度/尺寸等由消息和 topic 设置共同决定 |
| `foxglove.PointClouds`           | `PointClouds`           | ROS/Foxglove/Draco PointCloud2                     | 点大小、颜色模式、衰减/历史等点云设置                                              |
| `foxglove.VelodyneScans`         | `VelodyneScans`         | Velodyne scan                                      | 点云样式和历史数据                                                                 |
| `foxglove.LaserScans`            | `LaserScans`            | ROS/Foxglove LaserScan                             | 扫描线、点大小、颜色和历史                                                         |
| `foxglove.Images`                | `Images`                | Image/CompressedImage/CompressedVideo + CameraInfo | 图像 topic、相机标定和投影显示                                                     |
| `foxglove.Cameras`               | `Cameras`               | CameraInfo/Calibration                             | 相机帧索引和相机视图方向                                                           |
| `foxglove.Grids`                 | `Grids`                 | 3D 参考网格                                        | 网格显隐、大小、间距和颜色                                                         |
| `foxglove.Grid`                  | `FoxgloveGrid`          | `foxglove.Grid`                                    | 网格平面和纹理/颜色样式                                                            |
| `foxglove.FrameAxes`             | `FrameAxes`             | 坐标轴和 frame 标签                                | 坐标轴显隐、长度和标签                                                             |
| `foxglove.CameraStateSettings`   | `CameraStateSettings`   | 3D 相机状态                                        | 环视/传感器帧视图、相机姿态和跟随                                                  |
| `foxglove.EgoVehicles`           | `EgoVehicles`           | 本车/车身模型和挂车检测关联                        | 本车模型、车身/挂车显示                                                            |
| `foxglove.TrackHistory`          | `TrackHistory`          | 本车和领航车历史轨迹                               | 历史长度、轨迹显隐和颜色                                                           |
| `foxglove.AebTargets`            | `AebTargets`            | AEB 安全目标                                       | 安全目标框、标签和告警颜色                                                         |
| `foxglove.FrontFourDRadar`       | `FrontFourDRadar`       | 前向 4D 雷达目标                                   | 按目标类型显示圆、菱形、车辆/行人等图形及速度颜色                                  |
| `foxglove.TrafficLights`         | `TrafficLights`         | 红绿灯状态和关联停止线                             | 状态颜色、灯体和停止线                                                             |
| `foxglove.TrafficControlAnchors` | `TrafficControlAnchors` | 交通控制锚点                                       | 为红绿灯/抬杆等图层提供空间锚点                                                    |
| `foxglove.TollGates`             | `TollGates`             | 收费站抬杆状态                                     | 抬杆模型、状态颜色和标签                                                           |
| `foxglove.SceneEntities`         | `FoxgloveSceneEntities` | Foxglove SceneUpdate/SceneEntities                 | 场景实体的创建、更新和删除                                                         |
| `foxglove.OccupancyGrids`        | `OccupancyGrids`        | OccupancyGrid                                      | 占用栅格颜色、透明度和高度表达                                                     |
| `perception_nn_msgs.NNOccupancy` | `NNOccupancy`           | NN OCC/VOCC 多边形或栅格                           | OCC 面、边界和颜色                                                                 |
| `foxglove.Polygons`              | `Polygons`              | PolygonStamped                                     | 多边形填充、边界线和透明度                                                         |
| `foxglove.Poses`                 | `Poses`                 | Pose/PoseStamped 等                                | 位姿箭头/模型样式                                                                  |
| `foxglove.PoseArrays`            | `PoseArrays`            | PoseArray、PosesInFrame、NavPath                   | 位姿数组/路径线和箭头                                                              |
| `foxglove.Urdfs`                 | `Urdfs`                 | URDF、JointState 和机器人模型                      | 机器人模型、关节状态和 TF                                                          |
| `foxglove.SceneSettings`         | `SceneSettings`         | 3D 场景通用设置                                    | 坐标系、背景、标签比例和场景选项                                                   |
| `foxglove.PublishSettings`       | `PublishSettings`       | 发布点击/测量相关设置                              | 发布目标 topic 和交互设置                                                          |
| `foxglove.LeadVehicleEmFilter`   | `LeadVehicleEmFilter`   | 领航车与 EM/prediction 图层关联                    | 控制领航车替换/过滤，避免重复显示                                                  |

另外，`foxglove.ImageMode` 是图像模式专用 extension，`foxglove.MeasurementTool` 是测距交互工具，`foxglove.PublishClickTool` 是点击发布交互工具；它们属于面板能力，不属于业务数据图层。`foxglove.TrafficSignalStopLines` 是停止线相关实现，随交通控制链路使用，不单独作为默认业务入口展示。

`MeasurementTool` 和 `PublishClickTool` 是 3D 面板保留的交互工具；`ImageMode` 是图像模式专用 extension。它们不是业务 Topic converter，也不应当作为感知/PNC 图层去排查。

## 三、如何从画面反查实现

1. 在 3D 面板 Settings → Topics 中先记下实际 topic 名称，并确认左侧眼睛/复选框已打开。
2. 如果 topic 的消息 schema 是业务消息，优先在本页第一张表中按 schema 查 converter；若输出是 MarkerArray，继续由 `foxglove.Markers` 绘制。
3. 如果 topic 是 PointCloud2、LaserScan、Image、Pose、OccupancyGrid 等标准消息，优先在第二张表中按 schema 查 SceneExtension。
4. 如果是红绿灯、抬杆、历史轨迹、本车模型、AEB 或 4D 雷达等组合图层，检查对应 SceneExtension 及其关联的 topic；这些图层可能跨多个输入，不是单个 converter 能解释完整。
5. 样式不符合预期时，先检查 topic/namespace 显隐，再检查对应 Topic 的更多操作或 SceneExtension 设置，最后打开图例核对颜色和语义。

![3D 设置、Topic 显隐、坐标系和图例](../../../images/3d-controls-overview.png)
