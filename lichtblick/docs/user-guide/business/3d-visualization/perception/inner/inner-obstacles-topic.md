---
title: Inner 障碍物
sidebar_topic: /perception/em/inner/obstacles
order: 47
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/messageConverters/obstacleConverters.ts
last_updated: 2026-09-14
---

# Inner 传感器障碍物（/perception/em/inner/obstacles）

保持 `ego_model`，只打开 `/perception/em/inner/obstacles`，并展开 Topic 下的 FUOD、LOD、Radar 以及画布左下角的图例。截图中的红色标注分别指出来源图层和画面中的目标：FUOD/LOD 以矩形框显示，Radar 以目标点、速度箭头和标签显示。

![Inner 障碍物中 FUOD、LOD、Radar 来源及图例](../../../../images/3d-inner-obstacles.png)

## 数据组成与渲染规则

`sensorFrameMessageConverter` 将 `frame.detected_objects[]`、`frame.tracked_objects[]` 和 `frame.objects[]` 合并后，按 `sensor_id` 或 `frame.sensor_info.frame_id` 识别来源，分为 LiDAR、Radar、LOD、FUOD 和 generic 图层。转换结果是 `visualization_msgs.msg.MarkerArray`，最终由 `foxglove.Markers` 按 namespace 显示。各来源 namespace 独立控制，并按缓存 TTL 回收旧图层。

注意：Inner Obstacles 是一个 `SensorFrameMessage` topic，不是 LiDAR 点云 topic。它显示的是感知模块已经输出的障碍物框/目标信息；如果要看原始 LiDAR 点云，应打开对应的 `/data_interface/sensor/*lidar*/pointcloud`。

### 来源识别、缓存和图元

来源优先读取消息顶层 `sensor_id`，缺失时回退 `frame.sensor_info.frame_id`；字符串匹配顺序是 `fuod/fond/foud` → `lod` → `radar` → `lidar`，都不匹配时进入 generic。`detected_objects`、`tracked_objects`、`objects` 会先合并，但每个对象会保留数组来源标记，避免同一 topic 内某个来源的空数组把其他来源的缓存清掉。

| 来源    | namespace                        | 主要输入                                                                | 显示规则                                                                          |
| ------- | -------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| lidar   | `inner/lidar/{box,edge,label}`   | `center`、`size`、`theta`、`type/sub_type`、`id/track_id`、`velocity`   | 立方体填充 + 盒体边线 + 多行标签；颜色按目标类型/子类型映射                       |
| radar   | `inner/radar/{box,edge,label}`   | 目标位置、`velocity`、`id`                                              | 目标点集合 + 速度箭头 + `id/vx/vy` 标签；速度越大箭头越长，箭头颜色按速度色带变化 |
| lod     | `inner/lod/{box,edge,label}`     | `center`、`size`、`theta`、`type/sub_type`、`id/track_id`、`confidence` | 通用立方体/边线/标签，使用 LOD 固定来源色                                         |
| fuod    | `inner/fuod/{box,edge,label}`    | `center`、`size`、`theta`、`type/sub_type`、`id/track_id`、`confidence` | 通用立方体/边线/标签，使用 FUOD 固定来源色                                        |
| generic | `inner/generic/{box,edge,label}` | 与 LiDAR 相同的基础几何和目标字段                                       | 未识别来源时的通用目标样式                                                        |

### 各图层如何从字段变成画面

#### LiDAR、LOD、FUOD 和 generic

这些来源都使用目标的 `center.{x,y,z}`、`size.{x,y,z}` 和 `theta` 生成 3D box。`id` 缺失时使用数组生成的 marker ID，`track_id` 缺失时回退到 `id`。每个目标最多产生三类 Marker：

1. `box`：以中心点、长宽高和航向角生成半透明立方体；
2. `edge`：用同一几何参数生成盒体边线；
3. `label`：在目标顶部显示 `track`、类型、位置、速度、yaw 和尺寸。

LiDAR 的颜色来自 `type/sub_type` 分类映射；LOD 和 FUOD 不使用 LiDAR 分类色，而分别使用来源固定色。目标缺少有效尺寸时会使用兼容默认尺寸，缺少速度时标签中的速度按零处理；如果坐标不是有限数或 TF 无法变换到当前显示坐标系，画面中仍可能有 Topic，但对应图元无法正常定位。

#### Radar

Radar 不绘制 LiDAR 那种车辆尺寸框，而是将每个目标的位置放入 `inner/radar/box` 的点集合中，再在 `inner/radar/edge` 生成速度箭头，并在 `inner/radar/label` 生成 `id/vx/vy` 标签。速度大小为 `sqrt(vx² + vy² + vz²)`；箭头长度按速度缩放，同时受最小/最大长度限制，方向使用 `atan2(vy, vx)`。因此截图中 Radar 目标看起来是小点配箭头，而不是大车框。

Radar 使用槽位匹配保活：新旧目标在距离阈值内会复用同一槽位，避免目标更新时箭头和标签跳变；空槽位会输出透明占位 Marker，防止旧图元残留。

同一 topic 内各来源分别保留最近快照：普通来源约 `300ms`、Radar 约 `500ms` 无更新后才回收；对象超过对象 TTL 会单独删除，来源层超过 layer TTL 才整体回收。短时空数组只隐藏当前来源，不用 topic 级 `DELETEALL` 抹掉其他来源。播放 seek 或时间倒退时会开启新的来源缓存 epoch，避免把旧时间的对象画回当前帧。`/perception/nn/fusion_occ` 命中精确 topic 分支后不进入本缓存，而是走 Fusion OCC 的独立全量刷新逻辑。

## 如何在 3D 面板中控制

1. 打开 3D 面板 Settings → Topics，展开 `/perception/em/inner/obstacles`。
2. 展开 FUOD、LOD、Radar；点击每项右侧的眼睛图标，分别控制对应来源的 `box/edge/label` 显示。
3. 打开画布图例并展开 `Inner Obstacles`，图例会显示 LiDAR 分类色、Radar（点/箭头）、LOD（固定色）和 FUOD（固定色）。
4. 切换左侧“显示坐标系”后，确认对应来源的 frame 能通过 TF 变换到新坐标系；坐标系切换不会改变消息来源。

本次截图对应的 ebag 中，`/perception/em/inner/obstacles` 实际包含 `front_radar`、`LOD_tracking`、`FUOD_tracking`，没有 `lidar` 来源。因此截图中没有 `inner/lidar` 目标并不是渲染器漏画，而是该录包没有发布 LiDAR 障碍物消息。

## 看不到时排查

| 现象                        | 原因与排查                                                                                                                          |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Topic 存在但没有 LiDAR 目标 | 检查 `sensor_id` 或 `frame.sensor_info.frame_id` 是否包含 `lidar`；仅有 LiDAR 点云 topic 不代表 Inner Obstacles 中有 LiDAR 障碍物。 |
| 只有 Radar 点和箭头         | 当前消息来源只有 Radar，或 LOD/FUOD/LiDAR namespace 被关闭；先展开 Topic 和图例确认来源。                                           |
| 只有 LOD/FUOD 框，没有标签  | 分别检查 `inner/lod/label`、`inner/fuod/label` 的显隐，以及目标是否有有效位置和高度。                                               |
| 目标刚出现后消失            | 检查来源消息是否断更；普通来源约 `300ms`、Radar 约 `500ms` 后会被回收。                                                             |
| 画面有标签但框不对          | 检查 `center`、`size`、`theta` 和 TF；标签与几何使用的是同一目标字段。                                                              |
| 速度箭头方向或长度异常      | 检查 Radar 的 `velocity.x/y/z`；方向使用 `atan2(vy, vx)`，长度会按速度缩放并限制上下限。                                            |
| 换坐标系后目标消失          | 检查消息 `header.frame_id` 和 TF 链，确认来源 frame 能变换到当前显示坐标系。                                                        |
