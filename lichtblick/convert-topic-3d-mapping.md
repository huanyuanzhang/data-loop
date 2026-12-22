# Convert 涉及的 Topic 与 3D 展示清单

> 说明：Lichtblick 的 converter 主要按照 `schemaName` 匹配，topic 通常由录包和 layout 决定。下表同时列出当前默认 layout 中的实际 topic，以及代码支持但 topic 不固定的转换器。

## 1. 3D 中实际使用的转换数据

| 3D 展示内容 | 原始 topic | 原始 schema / converter | 具体展示 |
|---|---|---|---|
| EM 障碍物 | `/perception/em/obstacles` | `EmObstacles → MarkerArray` | 3D 包围盒、边框、朝向、速度、加速度、轨迹、测量点、标签 |
| 安全相关障碍物 | `/perception/em/safety_related_obstacles` | `EmObstacles → MarkerArray` | 障碍物几何和标签，使用安全告警颜色 |
| OCC 占用障碍物 | `/perception/em/occ_polygons`、`/perception/em/vocc_polygons`、`/perception/em/occ_polygons_target`、`/perception/em/occ_points_target` | `OccObstacles → MarkerArray` | 占用区域填充、轮廓、朝向、速度、加速度、标签 |
| 预测障碍物 | `/perception/em/prediction` | `PredictionObstacles → MarkerArray` | 障碍物包围盒、标签、最高概率预测轨迹 |
| 领航车/编队前车 | `/perception/em/predictionleadervehicle`、`/v2v/perception/em/predictionleadervehicle` | `PredictionLeadVehicles → MarkerArray` | 金色包围盒、重点轮廓、标签、预测轨迹 |
| LiDAR/Radar 内部目标 | `/perception/em/inner/obstacles` | `SensorFrameMessage → MarkerArray` | LiDAR 包围盒、Radar 球体和速度，按来源合并 |
| 挂车检测轮廓 | `/perception/em/inner/lidar_trailer_detection`、`/v2v/perception/em/inner/lidar_trailer_detection` | `TrailerDetection → MarkerArray` | 牵引车轮廓、挂车轮廓、铰接角和状态标签 |
| NN 目标 | `/perception/nn/fond`、`/perception/nn/fuod`、`/perception/nn/lod`、`/perception/nn/fu25d` | `Objects → MarkerArray` | 3D bbox、边框、朝向、ID、距离、置信度和类型 |
| NN 车道线 | `/perception/nn/vld` | `LaneLines → MarkerArray` | 3D 车道线、曲线回退、颜色/类型标签、虚实线 |
| EM 车道线 | `/perception/em/lanes` | `EmLanes → MarkerArray` | 车道标线、中心线、左右边界、Lane ID、Stop line |
| 规划路径和轨迹 | `/pnc/planning`，必要时包括 `/v2v/pnc/planning` | `Planning → MarkerArray` | path、trajectory、速度渐变、路径锚点、规划决策 fence/icon |
| 参考线 | `/pnc/ref_lines` | `ReferenceLines → MarkerArray` | 当前参考线、其他参考线、左右变道球和箭头 |
| 安全状态文字 | `/pnc/safety_control`、`/pnc/safety_monitor`、`/v2v/pnc/safety_monitor` | `SafetyOutput → MarkerArray` | 风险等级、制动、错误码、V2V 安全信息文字 |
| 控制状态文字 | `/pnc/control`、`/v2v/pnc/control` | `Control → MarkerArray` | 挡位、速度、转向和控制状态文字 |
| 路由终点方向 | `/map/routing` | `RoutingInfo → MarkerArray` | `L/R/S` 转向文字和剩余距离 |
| 雷达点云 | `/data_interface/sensor/*_radar` | `DeepwayRadarObsArray → PointCloud2` | 雷达目标点，可按 intensity、速度、概率着色 |
| TF 坐标变换 | `/tf`、`/tf_static` 等 | `TFMessage → foxglove.FrameTransforms` | 3D 坐标系和传感器 frame 变换 |
| 传感器标定 | `/sensorparams` | `TransForms → foxglove.FrameTransforms` | 相机外参；LiDAR/Radar 使用 vehicle 到传感器的恒等变换 |
| CameraInfo | `/data_interface/sensor/*/camera_info` alias | `TransForms → sensor_msgs/CameraInfo` | 3D 相机模型、图像投影和 Camera frustum |

## 2. 3D 中使用但不是普通 converter 的派生图层

| 内部 3D 图层 | 实际数据来源 | 展示内容 |
|---|---|---|
| `ego_model` | `/localization/output`、`/perception/em/inner/lidar_trailer_detection` | 自车牵引车和挂车模型 |
| `lead_vehicle_model` | `/psc/state_output`、`/perception/em/predictionleadervehicle`、挂车检测 topic | 当前领航车及挂车模型 |
| `track_history` | `/localization/output`、`/perception/em/predictionleadervehicle`、`/psc/state_output` | 自车和领航车历史轨迹 |
| `traffic_light_state` | `/localization/output`、`/perception/em/lanes`、`/perception/nn/tlr` | 红绿灯球体、颜色和状态文字 |
| `toll_gate_state` | `/perception/em/lanes`、`/perception/nn/tan` | 收费杆几何和抬杆/落杆状态 |
| `NNOccupancy` | `/perception/nn/occ` | 3D OCC voxel，不经过 MarkerArray converter |
| LiDAR 点云 | `/data_interface/sensor/*_lidar/pointcloud` | 原生 PointCloud2 点云 |
| 原始 Marker | `/pnc/debug_marker`、`/pnc/control/predicted_trajectory_topic`、`/pnc/track_marker` | 直接渲染上游 MarkerArray |

## 3. 非 3D converter

| 原始 topic / topic 类型 | Converter | 消费面板 | 用途 |
|---|---|---|---|
| `localization_msgs.msg.LocalizeOutput`，当前主要是 `/localization/output` | `→ foxglove.LocationFix` | Map、BMap | 经纬度轨迹，GCJ-02 转 BD-09 |
| `localization_msgs.msg.GlobalLocalizeResult` | `→ foxglove.LocationFix` | Map、BMap | 经纬度轨迹 |
| `canbus_sensor_msgs.msg.SensorGps` | `→ foxglove.LocationFix` | Map、BMap | GPS 经纬度轨迹 |
| `localization_msgs.msg.LocalLocalizeResult` | `→ foxglove.PoseInFrame` | Poses / 3D | local 坐标系位姿 |
| `/pnc/planning` | `Planning → lichtblick.PlanningDebugPlots` | Plot / DynamicCharts | 规划调试曲线 |
| `/pnc/control` | `Control → lichtblick.ControlDebugPlots` | Plot / DynamicCharts | 控制误差、轨迹和延迟曲线 |

## 4. 自定义 Panel

| 自定义 Panel | topic | 是否使用 converter | 展示内容 |
|---|---|---|---|
| BMap | 所有可转换为 `foxglove.LocationFix` 的 topic | 是 | 百度地图车辆位置和轨迹 |
| Map | 所有可转换为 `foxglove.LocationFix` / `NavSatFix` 的 topic | 是 | 地图位置和轨迹 |
| DynamicCharts | `/pnc/planning.debug.charts` | 否，直接读取 chart 数组 | 动态规划曲线和 polygon |
| StatusPanel | `/vehicle/diagnostic_summary` | 否 | 车辆诊断汇总；当前代码仍启用 mock 数据 |
| DataCollectionDebug | `/record_bag_st` | 否 | 主从板、磁盘和录包状态 |
| SensorFrequency | 9 路 Camera、3 路 LiDAR、5 路 Radar | 否 | 传感器频率曲线 |
| Plot | 用户配置的任意 topic/path，可选 `convertTo` | 可选 | 任意字段曲线 |
| RawMessages / Table | 用户配置的任意 topic/path | 可选 | 原始消息或表格字段 |

## 5. 当前默认布局中的 topic 总表

```text
/perception/em/obstacles
/perception/em/lanes
/perception/em/occ_polygons
/perception/em/vocc_polygons
/perception/em/occ_polygons_target
/perception/em/occ_points_target
/perception/em/prediction
/perception/em/predictionleadervehicle
/perception/em/inner/obstacles
/perception/em/safety_related_obstacles
/perception/em/inner/lidar_trailer_detection

/perception/nn/fond
/perception/nn/fuod
/perception/nn/lod
/perception/nn/fu25d
/perception/nn/vld
/perception/nn/tan
/perception/nn/tlr
/perception/nn/occ

/pnc/planning
/pnc/ref_lines
/pnc/control
/pnc/control/predicted_trajectory_topic
/pnc/debug_marker
/pnc/track_marker

/v2v/pnc/planning
/v2v/pnc/control
/v2v/pnc/safety_monitor
/v2v/perception/em/predictionleadervehicle

/map/routing
/localization/output
/psc/state_output

/data_interface/sensor/front_long_lidar/pointcloud
/data_interface/sensor/left_lidar/pointcloud
/data_interface/sensor/right_lidar/pointcloud
/data_interface/sensor/front_radar
/data_interface/sensor/leftfront_radar
/data_interface/sensor/rightfront_radar
/data_interface/sensor/leftrear_radar
/data_interface/sensor/rightrear_radar
```

## 6. 旧版兼容 topic

以下 topic 仍可能出现在旧 layout 中，但当前主要数据链路已经迁移：

```text
/debug_tool/perception/viz/object
/debug_tool/viz/em_lanes
/debug_tool/viz/planning_debug
/debug_tool/viz/routing
```

## 7. 主要代码和文档入口

- [builtinConverters.ts](packages/suite-base/src/messageConverters/builtinConverters.ts)
- [perception-3d-visualization](docs/features/perception-3d-visualization/README.md)
- [pnc](docs/features/pnc/README.md)
- [radar-lidar](docs/features/radar-lidar/README.md)
- [baidumap-panel](docs/features/baidumap-panel/README.md)
- [autodrive-layouts](docs/features/autodrive-layouts/impl.md)
