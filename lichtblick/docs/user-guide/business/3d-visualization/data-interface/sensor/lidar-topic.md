---
title: LiDAR 点云
order: 21
feature_id: radar-lidar
source_paths:
  - packages/suite-base/src/messageConverters/pointCloudSourceTypeConverter.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/PointClouds.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/LaserScans.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/VelodyneScans.ts
last_updated: 2026-09-14
---

# LiDAR 点云

![LiDAR 点云设置与渲染结果](../../../../images/lidar_points.png)

## 功能是什么

在 3D 面板显示 LiDAR 的 `PointCloud2`、LaserScan 或 Velodyne scan 数据。LiDAR 页面只说明点/扫描线如何进入场景；目标框、雷达点迹和 4D Radar 图标分别由对应页面负责。

## 入口与按钮位置

3D 面板 → Settings → Topics，打开 `/lidar/...`、`/velodyne/...` 或 LaserScan topic。展开后可调整点大小、颜色模式、历史/衰减和扫描显示；若需要切换传感器观察方向，使用场景设置中的 Follow Topic/坐标系。

## 展示逻辑与“为什么看不到”排查

### 坐标和渲染路径

| 输入                          | 处理                                                                  | 3D 输出                                              |
| ----------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------- |
| `sensor_msgs.msg.PointCloud2` | 读取字段定义、二进制点数据和 header                                   | `PointClouds` GPU 点云；颜色可按高度、强度或统一颜色 |
| `sensor_msgs.msg.LaserScan`   | 按 angle_min、angle_increment、range_min/max 将有效 range 转为扫描点  | `LaserScans` 扫描线/点                               |
| Velodyne scan                 | 使用 Velodyne 专用字段和点缓冲                                        | `VelodyneScans` 点云与历史                           |
| `header.source_type`          | `vehicle`、`vehicle_coord` 或空值归一为 `vehicle`；其他值保留原 frame | 决定点云后续是否依赖 TF                              |

PointCloud2 的 `fields` 必须能解析出位置字段；非有限点、超出 LaserScan 有效范围的 range 不产生可见点。LiDAR 数据已在车体系但仍标注传感器 frame 时，`pointCloudSourceTypeConverter` 会在车体系约定下改写为 `vehicle`，避免再套一遍恒等 TF；真正的传感器坐标系则保留 frame 走标定链。

### 看不到时怎么排查

1. topic 不在列表中：检查录包是否包含对应 LiDAR/scan schema。
2. topic 有消息但画面为空：检查 `fields`、点数量、range 有效范围以及当前时间点是否真的有数据。
3. 点云整体偏移或贴地：检查 `source_type`、`frame_id` 和 `/sensorparam` 外参；不要只调点大小。
4. 点云颜色不对：确认 `Color By` 对应字段存在，强度/高度字段缺失时切换统一颜色验证几何是否正常。
5. 只有短暂画面：检查动态 topic 是否被 1 秒过期隐藏，或是否打开了历史/衰减设置。

## 技术备注

LiDAR 不使用普通 Radar 的 `exist_conf` 槽位过滤；每种输入由对应 renderable 依据自身 schema 解析。`calibrationConverter` 提供真实传感器外参，`pointCloudSourceTypeConverter` 只处理车端已声明为 vehicle 的坐标约定。需要查看目标级类别、速度和图标时，请进入[前向 4D 雷达](./front-4d-radar)或相应障碍物文档。
