# 雷达点云转换器 — 技术实现

## 背景

Deepway 前雷达消息 `canbus_sensor_msgs.msg.DeepwayRadarObsArray` 包含固定 32 个跟踪槽位，
其中有效目标通常只有几个。原始 proto 定义 35 个字段（位置、速度、加速度、分类、置信度、外扩尺寸等），
需要转为标准 `sensor_msgs/PointCloud2` 在 3D 面板中渲染。

## 数据流

```
雷达数据源 (ebag/MCAP)
  → protobuf 解码: DeepwayRadarObsArray (32 个 radar_obs 槽位)
  → radarConverter:
      1. 过滤 exist_conf === 0 的空槽位
      2. 提取 7 个字段 → PointCloud2 Float32Array
  → 3D 面板 PointClouds handler
  → GPU buffer → 渲染
```

## 字段映射

| PointCloud2 字段 | Proto 字段 (index) | 说明 |
|---|---|---|
| `x` | `long_pos` (5) | 车辆坐标系纵向前方 |
| `y` | `lat_pos` (3) | 车辆坐标系横向左侧 |
| `z` | `height` (17) | 目标高度 |
| `intensity` | `exist_conf` (18) | 存在置信度 |
| `vx` | `long_vel` (9) | 纵向速度 (m/s) |
| `vy` | `lat_vel` (7) | 横向速度 (m/s) |
| `obs_prob` | `obstacle_probability` (21) | 障碍物概率 (0-1) |

POINT_STEP = 28 bytes (7 floats × 4 bytes)。

## 空槽位过滤

雷达硬件固定输出 32 个跟踪槽位，未占用的槽位特征：

```
obj_id: 0
track_status: 7
exist_conf: 0
lat_pos ≈ 0, long_pos ≈ 0, lat_vel ≈ 0, long_vel ≈ 0
```

过滤条件：`exist_conf > 0`。`exist_conf === 0` 表示该槽位没有有效检测目标，
剔除后避免 3D 场景中出现幽灵点。

过滤后无有效点时，converter 返回 `undefined`，不产出空 PointCloud2 消息。

## 坐标系

雷达数据坐标已在车身坐标系（vehicle frame），但 `frame_id` 标注为传感器帧名、`source_type` 为空。
`radarConverter` 按 `getFrameIdForSourceType` 规则直接写死输出 `frame_id = "vehicle"`，点云在
vehicle frame 下直接渲染，不再依赖 `calibrationConverter` 的恒等变换。

## 3D 面板交互

新增字段（`vx`、`vy`、`obs_prob`）自动出现在面板 "Color By" 下拉框中，
无需修改面板代码。用户可按以下维度着色：

| 着色字段 | 视觉效果 |
|---|---|
| `vx` | 接近速度（负值 = 靠近）、远离速度（正值） |
| `vy` | 横向运动方向 |
| `obs_prob` | 威胁等级（0-1） |
| `intensity` | 检测置信度 |

点击点云实例时，detail panel 展示原始消息的全部 35 个字段（`obj_id`、`obj_dyn_class`、
`heading`、`long_acc` 等未编入 PointCloud2 的字段），无需将全部字段写入 GPU 显存。

## 性能

Radar 点云规模很小（≤ 32 点/帧），逐点浮点写入不影响性能。

## 影响范围

- `radarConverter.ts` — 雷达点云转换 + frame_id 写死
- `pointCloudSourceTypeConverter.ts` — 点云按 source_type 写死 frame_id（共享规则）
- `calibrationConverter.ts` — 透传真实外参
- `builtinConverters.ts` — 注册 converter
- `PointClouds.ts` — 3D 面板 "Color By" 自动发现新字段（无需改动）

> 产品思考见 [design.md](./design.md)
