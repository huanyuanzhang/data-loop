---
title: 前向 4D 雷达
sidebar_topic: /data_interface/sensor/front_4d_radar
order: 96
feature_id: radar-lidar
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/FrontFourDRadar.ts
  - packages/suite-base/src/panels/ThreeDeeRender/legendTopicMap.ts
  - packages/suite-base/src/panels/ThreeDeeRender/boardTopics.ts
last_updated: 2026-09-20
ai:
  capabilities:
    - topic.list
    - panel.settings.set
    - diagnostics.visibility.explain
---

# 前向 4D 雷达

![前向 4D 雷达 Topic、目标和展开图例标注图](../../../../images/3d-front-4d-radar.png)

## 功能是什么

前向 4D 雷达页面展示的是雷达已经生成的**目标航迹**，不是原始雷达点云。每个有效航迹在
3D 场景中显示为一个带语义的俯视目标图标，并可叠加：

- 静止/运动颜色；
- 目标类别和感知尺寸；
- 运动方向与速度箭头；
- 目标 ID、横向距离和纵向距离标签。

当前支持主板和从板两套输入。主板使用未加前缀的 topic，从板使用 `/slave/` 前缀的对应
topic；两套数据不会同时叠加到同一个 3D 场景中。

## 入口与按钮位置

### 打开 4D 雷达图层

1. 打开或切换到 **3D 面板**。
2. 点击面板右侧的 **Settings**，进入 **Topics**。
3. 搜索并打开当前板卡的 4D 雷达 topic：

   | 当前板卡 | Topic                                         |
   | -------- | --------------------------------------------- |
   | 主板     | `/data_interface/sensor/front_4d_radar`       |
   | 从板     | `/slave/data_interface/sensor/front_4d_radar` |

4. 如需观察自车位置，保留 `ego_model` 图层；将 3D 面板 Fixed frame 设置为能够解析
   `vehicle` 的坐标系。

图层展开后，通常可以分别控制以下 namespace：

| Namespace               | 内容                 | 适合的用途             |
| ----------------------- | -------------------- | ---------------------- |
| `four_d_radar/icon`     | 目标图标或车辆尺寸框 | 只看目标分布和类别     |
| `four_d_radar/velocity` | 运动目标速度箭头     | 检查目标运动方向和速度 |
| `four_d_radar/label`    | `4D_...` 文字标签    | 对照目标 ID 和距离     |

### 切换主板 / 从板

顶部 AppBar 的 **主 / 从**按钮决定当前 3D 面板消费哪套板卡数据：

- 选择 **主**：雷达使用 `/data_interface/sensor/front_4d_radar`，自车速度使用
  `/localization/output`。
- 选择 **从**：雷达使用 `/slave/data_interface/sensor/front_4d_radar`，自车速度使用
  `/slave/localization/output`。

切换后旧板卡的目标和速度缓存会被清理，等待新板卡消息到达后重新绘制。详细的主从板规则见
[主从板数据可视化](../../common/multi-board)。

## 展示逻辑：如何读懂画面

### 哪些航迹会显示

一个 `radar_obs[]` 航迹必须同时满足以下条件：

- `id` 是整数，范围为 `1–128`；
- `track_status` 是整数，范围为 `1–4`，分别表示协议定义的检测、临时激活、稳定或单帧航迹。

不满足条件的槽位会被当作未初始化或无效数据，不创建任何图元。即使当前帧没有有效目标，
图层也会清除上一帧目标，避免留下幽灵目标。

### 坐标和朝向

目标位置直接使用车体系坐标，不再额外增加固定的 6.5 m 偏移：

| 画面含义 | 首选字段     | 缺失时回退字段 | 方向                     |
| -------- | ------------ | -------------- | ------------------------ |
| 纵向 `x` | `lon_center` | `long_pos`     | 车辆前方为正             |
| 横向 `y` | `lat_center` | `lat_pos`      | 车辆左侧为正             |
| 朝向     | `yaw`        | —              | 协议角度值转换为 3D 航向 |

渲染输出的 `frame_id` 为 `vehicle`。因此 Fixed frame 无法解析 `vehicle` 时，目标会因为
缺少坐标变换而不可见或位置不正确。

### 颜色、图标和尺寸

|                           `type` | 画面表现        | 说明                                             |
| -------------------------------: | --------------- | ------------------------------------------------ |
|    1 `overridable`、2 `passable` | 空心圆          | 表示可穿越目标                                   |
|                     3 `obstacle` | 实心菱形        | 表示不可穿越障碍                                 |
|                        4 `truck` | 卡车外框        | 尺寸有效时按 `target_length × target_width` 绘制 |
|                          5 `car` | 车辆外框        | 尺寸有效时按 `target_length × target_width` 绘制 |
|                   6 `motorcycle` | 摩托车 PNG 图标 | billboard 图标，屏幕大小基本稳定                 |
|                   7 `pedestrian` | 行人 PNG 图标   | billboard 图标，屏幕大小基本稳定                 |
| 0 `multipath`、8 `other`、未知值 | 实心圆          | 无法识别具体类别时的通用图标                     |

车辆和卡车只有在长、宽均为有限值且不小于 `0.3 m` 时才绘制真实尺寸外框，否则回退到
固定的车辆/卡车图标。图标颜色表达动静，不表达类别：

- 红色：绝对速度 `≤ 0.5 m/s`，判定为静止；
- 黄色：绝对速度 `> 0.5 m/s`，判定为运动。

### 速度箭头和标签

雷达速度是相对自车速度，实际用于显示的绝对速度按下式计算：

```text
absolute_vx = long_vel + ego_velocity.x
absolute_vy = lat_vel  + ego_velocity.y
speed       = hypot(absolute_vx, absolute_vy)
```

其中 `ego_velocity` 来自当前板卡 localization 的
`local_localize_result.velocity_in_vehicle`。只有运动目标显示速度箭头；车辆/卡车的箭头
会从车头或车尾边缘开始，其余小图标从目标中心开始。若 localization 暂时没有消息，雷达
目标仍然显示，但会按自车速度为零处理，即退回使用相对速度。

标签格式为：

```text
4D_<id>_<type>_<横向距离>_<纵向距离>
```

例如 `4D_3_car_-1.5_10.0` 表示 ID 为 3 的车辆，位于车体右侧 1.5 m、前方 10.0 m。标签
会固定在图标当前屏幕方向的右侧，避免相机旋转或目标朝向变化后压住图标。

## 为什么看不到

按以下顺序排查：

1. **确认板卡模式**：顶部选择的是主还是从；从板模式必须存在
   `/slave/data_interface/sensor/front_4d_radar`。
2. **确认 topic 有消息**：在 Settings → Topics 或 Raw Messages 中检查 topic schema 是否为
   `canbus_sensor_msgs.msg.DeepwayFourDRadarObsArray`，并确认当前播放时刻确实有消息。
3. **确认图层可见**：topic 本身和 `icon` namespace 需要打开；如果只打开了 label 或 velocity，
   画面可能看起来像“没有目标”。
4. **确认目标有效**：`id` 超出 `1–128` 或 `track_status` 不在 `1–4` 的槽位不会显示。
5. **确认 Fixed frame**：输出固定使用 `vehicle`，检查 3D 面板 Fixed frame 是否能解析到
   `vehicle`。
6. **确认目标没有过期**：雷达消息超过约 `500 ms` 没有更新时，图层会主动清空；暂停回放、
   seek 到没有雷达消息的时间段也可能看到空场景。

以下情况不会单独导致目标消失：

- 缺少 localization：目标仍显示，但动静判断和箭头使用相对速度退化值；
- 没有 `target_length/target_width`：车辆/卡车仍显示，只是退回固定图标；
- 当前帧没有有效航迹：这是数据内容为空，渲染器会正常清除上一帧。

## 技术备注

- 4D 雷达不是 `PointCloud2` 点云路径，而是 `FrontFourDRadar` `SceneExtension` 将原始航迹
  生成 `MarkerArray`，再交给顶层 `Markers` 图层渲染。
- 每个雷达快照都包含 `DELETEALL` 和当前有效目标，保证目标消失、seek、暂停和切板后不会残留。
- 输出图元使用 `four_d_radar/icon`、`four_d_radar/velocity`、`four_d_radar/label` 三组
  namespace，图例中的颜色、形状和标签说明与这些图元保持一致。
- 当前只展示 `radar_obs` 航迹；协议中的 `radar_points`、`radar_freespace`、`radar_status`
  尚未作为点云、自由空间或状态面板展示。

相关用户说明见 [Radar 与 LiDAR 总览](./index)。
