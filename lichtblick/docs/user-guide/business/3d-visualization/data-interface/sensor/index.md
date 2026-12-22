---
title: Radar 与 LiDAR
feature_id: radar-lidar
order: 2
source_paths:
  - packages/suite-base/src/messageConverters/radarConverter.ts
  - packages/suite-base/src/messageConverters/pointCloudSourceTypeConverter.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/FrontFourDRadar.ts
ai:
  capabilities:
    - topic.schema
    - topic.sample
---

# Radar 与 LiDAR 总览

> 具体渲染规则已拆分为三个独立页面：普通 [Radar 点云](./radar-topic)、[LiDAR 点云](./lidar-topic)、[前向 4D Radar](./front-4d-radar)。本页只保留共同入口和坐标/标定关系。

![3D 场景中的雷达、点云与传感器数据](../../../../images/three-dee-scene.png)

## 功能是什么

雷达与激光雷达数据的接入渲染：4D 毫米波雷达点迹（含速度/角度着色）、前向 4D 雷达专用图层、各类 LiDAR 点云（含按 `source_type` 归类），以及它们与标定 TF 的坐标系拼接。

## 入口与按钮位置

- 3D 面板设置 → Topics 中勾选（常见）：
  - `/radar/front_4d` 等雷达 topic → **前向 4D 雷达**专用渲染；
  - `/lidar/...` 点云 topic（`PointCloud2`）→ 点云图层，可调 size、颜色模式（高度/强度/统一色）；
- 雷达目标叠加标签、颜色模式在各自 topic 子设置里。

## 展示逻辑与"为什么看不到"排查

1. **点云满屏乱飞/贴在地面下**：frame_id 判定问题——本项目部分点云 topic 按 `source_type` 写死 frame_id（`pointCloudSourceTypeConverter`），若换用未约定的 source_type，点云会落到错误坐标系。
2. **雷达点完全没有**：数据源没录雷达 topic；或 topic schema 不是已知雷达类型（未知类型只按普通点云处理）。
3. **雷达与点云相对位置错**：外参来自 `/sensorparam` 标定链路，见 [SensorParams 标定处理](../sensorparams)。
4. **实时流下雷达闪断**：过期隐藏机制，见 [Topic 过期隐藏](../../common/topic-staleness)。
5. **速度/功率着色异常**：切换颜色模式确认字段是否存在（不同雷达固件字段集不同）。

## 技术备注

### 点云/雷达字段到渲染的规则

- `pointCloudSourceTypeConverter` 和 `radarConverter` 都读取 `header.source_type`：已在车体系的数据写成 `frame_id="vehicle"`；空值回退 `vehicle`，不再额外套一遍 TF。
- `DeepwayRadarObsArray` 的空槽位、无效点和缺失坐标先过滤，再转为 PointCloud2；速度/角度字段进入点云颜色模式，点大小和颜色模式由 topic 设置控制。
- 4D 雷达目标若走 `FrontFourDRadar`，详见[前向 4D 雷达](./front-4d-radar)：它不是普通点云路径，而是按目标类别输出 billboard/框和速度箭头。
- 任意输出仍要求消息时间对应的 frame 能在 3D 面板 Fixed frame 中找到；source_type 只是业务坐标约定，不会补齐缺失的标定链路。

- `radarConverter.ts`（目标/点迹 → Marker/PointCloud2）、`FrontFourDRadar.ts`（专用图层）、`pointCloudSourceTypeConverter.ts`（按 source_type 归一 frame_id）、`calibrationConverter.ts`（透传真实外参）。
- topic 别名与时间归一：`builtinTopicAliasFunctions.ts`、`normalizeMessageTimestamps.ts`。
- 功能文档：`docs/features/radar-lidar/`（坐标修正细节见其 `impl-coordinate-fixup.md`）
