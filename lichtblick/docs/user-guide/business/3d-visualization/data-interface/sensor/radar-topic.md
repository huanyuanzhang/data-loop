---
title: 普通 Radar 点云
order: 20
feature_id: radar-lidar
source_paths:
  - packages/suite-base/src/messageConverters/radarConverter.ts
  - packages/suite-base/src/messageConverters/pointCloudSourceTypeConverter.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/PointClouds.ts
last_updated: 2026-09-14
---

# 普通 Radar 点云

![普通 Radar 点云设置与渲染结果标注图](../../../../images/3d-radar.png)

## 功能是什么

将 `canbus_sensor_msgs.msg.DeepwayRadarObsArray` 的有效雷达目标转换为标准 `PointCloud2`，在 3D 面板以点云形式显示。该页面讲的是雷达点云，不是按目标类型绘制车辆图标的[前向 4D 雷达](./front-4d-radar)图层。

## 入口与按钮位置

3D 面板 → Settings → Topics，打开对应 Radar topic；展开 topic 后，在 PointCloud 设置中选择点大小和 `Color By` 字段。可选字段包括 `intensity`、`vx`、`vy`、`obs_prob` 等。

## 展示逻辑与“为什么看不到”排查

### 字段到点云的映射

| 输出 PointCloud2 字段 | 原始字段               | 含义           |
| --------------------- | ---------------------- | -------------- |
| `x`                   | `long_pos`             | 车体系纵向位置 |
| `y`                   | `lat_pos`              | 车体系横向位置 |
| `z`                   | `height`               | 目标高度       |
| `intensity`           | `exist_conf`           | 存在置信度     |
| `vx`                  | `long_vel`             | 纵向速度       |
| `vy`                  | `lat_vel`              | 横向速度       |
| `obs_prob`            | `obstacle_probability` | 障碍物概率     |

硬件通常固定输出 32 个槽位。converter 只保留 `exist_conf > 0` 的槽位，空槽位不会进入点云；全部槽位无效时返回 `undefined`，因此不会生成一个空点云。每个点占 7 个 Float32，`point_step=28`。

坐标规则由 `header.source_type` 决定：空值或包含 `vehicle` 时输出 frame 为 `vehicle`；其他 source type 保留原始 frame，交给 TF 链路。消息有效时间进入 PointCloud2 header。

如果完全没有点，先检查 `exist_conf`；如果点在错误位置，检查 `source_type`、`frame_id` 和 `/sensorparam`；如果只有颜色不对，检查 `Color By` 字段是否在当前消息中存在。该页面不负责渲染 `track_status`、`obj_id`、类别图标等未写入 PointCloud2 的字段。

## 技术备注

普通 Radar 的 3D 输出由 `radarPointCloudConverter` 和 `PointClouds` 接力完成：前者负责槽位过滤、字段打包和坐标系声明，后者负责 GPU 点云、颜色模式和点大小。点击点云目标时，原始消息中的完整字段仍可在详情面板查看。
