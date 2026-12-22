---
status: done
owner: dw
source_paths:
  - packages/suite-base/src/components/MessagePipeline/index.tsx
  - packages/suite-base/src/components/PlayerManager.tsx
  - packages/suite-base/src/messageConverters/calibrationConverter.ts
  - packages/suite-base/src/messageConverters/pointCloudSourceTypeConverter.ts
  - packages/suite-base/src/messageConverters/coordinateFrames.ts
  - packages/suite-base/src/messageConverters/sensorParamsCameraInfoConverter.ts
  - packages/suite-base/src/messageConverters/radarConverter.ts
  - packages/suite-base/src/messageConverters/colors.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/FrontFourDRadar.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Markers.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/markers/RenderableTextViewFacing.ts
  - packages/suite-base/src/panels/ThreeDeeRender/legendTopicMap.ts
  - proto/inter/interface_msgs/canbus_sensor_msgs/proto/DeepwayFourDRadar*.proto
  - packages/suite-base/src/players/normalizeMessageTimestamps.ts
  - packages/suite-base/src/messageConverters/builtinConverters.ts
  - packages/suite-base/src/players/TopicAliasingPlayer/builtinTopicAliasFunctions.ts
  - packages/suite-base/src/util/sensorParams.ts
last_updated: 2026-09-20
---

# Radar/LiDAR 标定与点云转换

> 用户帮助文档：[radar-lidar 使用说明](../../user-guide/business/3d-visualization/data-interface/sensor/index.md)

## 架构

```
录包数据 ──▶ ebag/MCAP reader ──▶ Message Pipeline ──▶ 3D Renderer
                                       │
                  ┌────────────────────┼─────────────────────┐
                  ▼                    ▼                     ▼
    ┌─ pointCloudSourceTypeConverter ┐ ┌─ calibrationConverter ─┐  ┌─ sensorParamsCameraInfoConverter ─┐
    │ PointCloud2 → PointCloud2      │ │ TransForms → TF        │  │ TransForms(alias) → CameraInfo    │
    │ 按 source_type 写死 frame_id   │ │ 透传真实外参           │  │ 供 Image/Camera 按标准 topic 消费 │
    │ (vehicle_coord → vehicle)      │ └────────────────────────┘  └──────────────────────────────────┘
    └┬───────────────────────────────┘
     │ radarConverter 产出点云同样按 source_type 写死 frame_id
     ▼
    PointCloud2 (frame_id=vehicle) ──▶ PointClouds renderable
                                       ▲
                                       │
                        builtinTopicAliasFunctions
                        /sensorparams → */camera_info
```

## 设计决策

| 决策                      | 选择                                                                                           | 理由                                                                                                                               |
| ------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 雷达空槽位过滤            | `exist_conf > 0`                                                                               | `exist_conf === 0` 表示无检测，无需渲染                                                                                            |
| 前向 4D 雷达航迹过滤      | `id ∈ [1,128]` 且 `track_status ∈ [1,4]`                                                       | 合法 ID 的未初始化槽位仍可能含垃圾坐标；仅协议定义的活跃航迹进入场景                                                               |
| 4D 目标动静配色           | 绝对速度（雷达相对速度 + 自车速度）`≤ 0.5 m/s` 静止红，否则运动黄                              | 雷达上报的是相对速度，加自车速度（`/localization/output` 的 `velocity_in_vehicle`）判断真实静止/运动；未获得自车速度时退回相对速度 |
| 4D 坐标处理               | `lon/long_pos` 与 `lat/lat_pos` 直接按 `vehicle` 坐标系渲染，不再额外平移                      | 当前 4D 雷达数据已按车体系提供，避免重复叠加固定外参偏移                                                                           |
| 4D 目标类别图标           | 按 type 绘制俯视矢量图标：可穿可越→空心圆；障碍→菱形；车/卡车→感知尺寸外框；摩托/行人→实心形状 | 空心=可穿越、实心=不可穿越，图标替代大目标框避免画面杂乱                                                                           |
| 4D 目标标签               | `4D_ID_类型_横向距离_纵向距离`，世界字号 0.16m，屏幕右侧左对锚                                 | 标签沿相机的屏幕右方向偏移，俯视相机旋转或图标转向后仍处于图标正右方                                                               |
| 点云坐标系对齐            | `pointCloudSourceTypeConverter` 按 `header.source_type` 写死 frame_id                          | 点云数据已在 vehicle 坐标系，直接把 frame_id 写为 `vehicle`，不再依赖 TF 恒等变换                                                  |
| 兼容空 source_type        | 空/缺失 → 默认 `vehicle`                                                                       | 兼容存量录包数据（radar source_type 为空）                                                                                         |
| 传感器外参                | `calibrationConverter` 透传真实外参                                                            | LiDAR/Radar 点云已自声明 vehicle 帧，sensorParams 不再做恒等变换的额外处理                                                         |
| Camera 标定接入           | player alias + 标准 `sensor_msgs/CameraInfo` converter                                         | 不修改 `ThreeDeeRender` 私有逻辑，直接复用原有 calibration 订阅链路                                                                |
| 低频 `/sensorparams` 缓存 | MessagePipeline 常驻订阅                                                                       | 避免用户切到图像/3D 相机时拿不到早先的低频标定消息                                                                                 |

## 文件清单

| 文件                                 | 说明                                                                                                                                                                                                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pointCloudSourceTypeConverter.ts`   | `sensor_msgs.msg.PointCloud2` → `sensor_msgs/PointCloud2`，按 `header.source_type` 原地改写 frame_id                                                                                                                                                                           |
| `radarConverter.ts`                  | `DeepwayRadarObsArray` → `sensor_msgs/PointCloud2`，过滤空槽位，按 source_type 写死 frame_id                                                                                                                                                                                   |
| `FrontFourDRadar.ts`                 | `/data_interface/sensor/front_4d_radar` 专用 SceneExtension：按当前主/从板订阅雷达与自车速度（`/localization/output` 的 `velocity_in_vehicle`），直接使用车体系坐标、按绝对速度判动静，按 type 绘制实心/空心俯视矢量图标与感知尺寸外框，生成 MarkerArray 交给顶层 Markers 渲染 |
| `calibrationConverter.ts`            | `/sensorparams` → `foxglove.FrameTransforms`，透传全部真实外参                                                                                                                                                                                                                 |
| `sensorParamsCameraInfoConverter.ts` | alias 后的 `/camera_info` topic → 标准 `sensor_msgs/CameraInfo`                                                                                                                                                                                                                |
| `builtinTopicAliasFunctions.ts`      | 由图像 topic 自动派生 `/camera_info` alias，源消息仍来自 `/sensorparams`                                                                                                                                                                                                       |
| `MessagePipeline/index.tsx`          | 对 `/sensorparams` 做隐藏常驻订阅，缓存低频标定消息                                                                                                                                                                                                                            |
| `PlayerManager.tsx`                  | 给 `TopicAliasingPlayer` 注入 builtin alias functions                                                                                                                                                                                                                          |
| `builtinConverters.ts`               | 注册 converter                                                                                                                                                                                                                                                                 |

## 子文档路由

| 文档                                                               | 内容                                                                                                           |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| [impl-radar-converter.md](./impl-radar-converter.md)               | 雷达点云转换器：字段映射、空槽位过滤、frame_id 处理                                                            |
| [impl-four-d-radar-converter.md](./impl-four-d-radar-converter.md) | 前向 4D 雷达扩展：有效航迹过滤、主从板 topic 路由、车体系坐标、绝对速度、矢量图标/感知尺寸外框、标签与图例映射 |
| [impl-coordinate-fixup.md](./impl-coordinate-fixup.md)             | 点云坐标系处理与 CameraInfo 标准化                                                                             |
| [design.md](./design.md)                                           | 产品思考：为什么这样设计、局限与方向                                                                           |
