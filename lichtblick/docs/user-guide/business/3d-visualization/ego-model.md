---
title: 自车模型（ego_model）
sidebar_topic: ego_model / hmi/vehicle_config / perception/em/inner/lidar_trailer_detection
order: 1
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/EgoVehicles.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Markers.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/TopicMarkers.ts
  - packages/suite-base/src/panels/ThreeDeeRender/SceneExtensionConfig.ts
  - packages/suite-base/src/messageConverters/colors.ts
  - packages/suite-base/src/panels/ThreeDeeRender/legendTopicMap.ts
  - packages/suite-base/src/util/timePolicy.ts
  - packages/suite-web/public/autodrive-layouts.json
last_updated: 2026-09-15
ai:
  capabilities:
    - topic.list
    - topic.schema
    - panel.settings.set
---

# 自车模型（`ego_model`）

![ego_model 单独显示、Topic 展开和展开后的图例](../../images/3d-ego-model.png)

## 功能是什么

`ego_model` 是 3D 面板中的合成 Marker topic，不是录包中直接发布的原始消息。`foxglove.EgoVehicles` 这个 `SceneExtension` 只在 3D 模式注册，订阅车辆配置和挂车检测，再把计算出的 MarkerArray 交给 `foxglove.Markers`，最终在 Topics 中显示为 `ego_model`。

一帧输出的结构固定为：

1. `DELETEALL`：清理该合成 topic 的上一组 Marker。
2. `tractor`：始终生成的牵引车立方体。
3. `trailer`：满足挂车显示条件且尺寸有效时生成的挂车立方体。

`tractor` 和 `trailer` 是两个独立 namespace，可以在左侧分别控制显隐。自车模型使用车辆坐标系 `vehicle`，不是根据定位消息逐帧计算一个新的世界坐标位置。

## 输入和缓存规则

| 输入 topic                                     | 读取字段                   | 作用                                         |
| ---------------------------------------------- | -------------------------- | -------------------------------------------- |
| `/hmi/vehicle_config`                          | `towing`、`vehicle_length` | 决定是否显示挂车，并在有效时计算挂车长度     |
| `/perception/em/inner/lidar_trailer_detection` | `valid`、`angle`           | 作为挂车显示的兼容触发条件，并提供挂车铰接角 |

两条输入都只保留最近一条消息：

- `/hmi/vehicle_config` 会先把 `towing` 和 `vehicle_length` 转成数字；两者必须是有限数字，且 `vehicle_length > 0`，否则这条配置被忽略，旧配置不会被覆盖。有效配置没有单独的 TTL，在数据源重置前会继续作为最近配置使用；如果配置时间晚于当前播放时间，则暂不使用。
- 挂车检测的 `valid` 必须严格等于 `true`。`angle` 是有限数字时才使用，否则回退为 `0`。检测消息按播放时间轴最多保留 1 秒，当前时间早于检测接收时间或超过 1 秒后，检测不再触发挂车。
- 两条输入均不存在时，扩展仍会生成固定尺寸的基础牵引车，不会因为缺少输入而凭空生成挂车。

这里的接收时间来自 `MessageEvent.receiveTime`，不是输入消息内部的业务时间戳。`EgoVehicles.startFrame()` 在每个渲染帧根据当前播放时间判断缓存是否有效。

## 牵引车模型

牵引车每次都会生成一个 `CUBE` Marker：

| 属性           | 实际值                                    |
| -------------- | ----------------------------------------- |
| namespace / id | `tractor` / `1`                           |
| 长 × 宽 × 高   | `7.975 × 2.55 × 3.95 m`                   |
| 中心位置       | `x=2.5335`、`y=0`、`z=1.975 m`            |
| 姿态           | 单位四元数，不额外旋转                    |
| 颜色           | 红色，透明度 `0.5`                        |
| frame          | `vehicle`                                 |
| Marker 行为    | `frame_locked=true`，随当前车辆坐标系更新 |

代码将 `z` 设置为高度的一半，因此模型底面位于 `z=0`。牵引车的长度、宽度和高度是代码中的固定常量，不会被 `/hmi/vehicle_config.vehicle_length` 改变。

## 挂车模型

挂车只有在下面任一条件满足时才会尝试生成：

```text
vehicle_config.towing === 1
或
挂车检测 valid === true 且未超过 1 秒 TTL
```

这是真实的“或”逻辑：即使 HMI 的 `towing` 不是 `1`，只要有有效的挂车检测，仍会显示挂车；反过来，`towing === 1` 时即使没有有效检测，也会显示挂车，铰接角按 `0` 处理。

### 尺寸

| 属性                      | 规则                             |
| ------------------------- | -------------------------------- |
| namespace / id            | `trailer` / `2`                  |
| 宽度                      | 固定 `2.55 m`                    |
| 高度                      | 固定 `3.5 m`，中心 `z=1.75 m`    |
| 长度（有有效 HMI 配置）   | `vehicle_length - 6.821 m`       |
| 长度（没有有效 HMI 配置） | 固定回退值 `12.92 m`             |
| 最小有效长度              | 必须大于 `0.1 m`，否则不生成挂车 |
| 颜色                      | 白色，透明度 `0.4`               |

其中 `6.821 m` 来自代码中的牵引车前缘、后轴中心和后轴到挂接点距离：

```text
tractor_length / 2 + tractor_center_x + rear_axle_to_hitch
= 7.975 / 2 + 2.5335 + 0.3
= 6.821 m
```

例如 `vehicle_length=18` 时，挂车 Marker 的长度为 `18 - 6.821 = 11.179 m`。注意：`vehicle_length` 只影响挂车长度，不会改变牵引车模型的固定尺寸。

### 位置和姿态

挂车绕挂接点旋转，`angle` 使用弧度。代码计算：

```text
front_to_pivot = 12.92 / 2 - 5.607 = 0.853 m
center_arm = trailer_length / 2 - front_to_pivot

position.x = -0.303 - center_arm * cos(angle)
position.y =          - center_arm * sin(angle)
position.z = 1.75
```

挂车的 yaw 姿态通过四元数表示：

```text
orientation.z = sin(angle / 2)
orientation.w = cos(angle / 2)
```

因此，排查挂车方向时要确认上游 `angle` 的单位是弧度，而不是角度。`angle` 无效时 converter 会使用 `0`，不会因为角度字段无效而隐藏一个本应显示的挂车。

## Topic、namespace 和图例

### Topics 设置

1. 打开 3D 面板右上角的设置按钮。
2. 在 **Topics** 中找到 `ego_model`。
3. 展开后分别操作 `tractor` 和 `trailer`。

`ego_model` 是合成 topic，因此 `Markers` 对它的默认 topic 显隐是开启的；自动驾驶默认布局也将 `ego_model.visible` 设为 `true`。新创建的 `tractor`、`trailer` namespace 默认显隐也是开启的，但已经保存到布局中的用户设置优先级更高。

如果当前数据源刚打开，`ego_model` 可能要等到第一个渲染帧生成 Marker 后才出现在 Topics 列表中。没有输入消息时仍应至少看到 `tractor`。

### 图例

图例将 `ego_model` 放在 **自车** 分类下：

| 图例条目 | 对应 namespace | 颜色                |
| -------- | -------------- | ------------------- |
| 牵引车   | `tractor`      | 红色，约 50% 透明度 |
| 挂车     | `trailer`      | 白色，约 40% 透明度 |

`Trailer Detection` 是另一条图例项，不等于 `ego_model` 的挂车。若同时打开原始挂车检测 topic，它会根据 `head_pts` 和 `body_pts` 画诊断轮廓：

- `head_pts` 超过 1 个点时绘制 `head` 线条，并显示 `TRAC` 标签；
- `body_pts` 超过 1 个点时绘制 `body` 线条，并显示 `TRAILER` 标签；
- 任一数组非空时显示“有效/无效”和角度（转换为度数）的状态文字。

这些轮廓来自 `perception_em_msgs.msg.TrailerDetection` 的独立 converter，不会改变 `ego_model` 的 CUBE 几何。

## 时间、刷新和重置

`EgoVehicles` 在每个 `startFrame()` 调用中检查当前播放时间：

- 如果挂车角度、挂车检测接收时间或有效 HMI 配置发生变化，重新发布完整的 `DELETEALL + tractor + trailer?` MarkerArray。
- 如果几何签名没有变化，不重复创建 Marker，只把 `ego_model` 的接收时间更新到当前帧，避免稳定模型被通用 topic 过期策略隐藏。
- 挂车检测过期后，签名从 `trailer` 变为 `tractor`，下一帧发布不含挂车的完整替换结果。
- seek 或切换数据源时会清空最近输入和签名；下一帧会重新生成基础牵引车，之后再根据新数据决定是否加入挂车。
- 所有模型 Marker 都是 `frame_locked=true`，所以固定几何会随当前 `vehicle` frame 的 TF 更新；模型不会使用一个固定的世界坐标停在原地。

## 为什么只看到一部分或完全看不到

| 现象                                | 原因和处理                                                                                                                   |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 完全看不到 `ego_model`              | 检查 3D 模式、Topics 中的 `ego_model` 显隐，以及 `foxglove.Markers` 是否正常；正常情况下即使没有输入也会生成基础 `tractor`。 |
| 有 `ego_model`，但没有 `tractor`    | 检查 topic 或 `tractor` namespace 是否被关闭，并检查当前坐标系到 `vehicle` 的 TF。                                           |
| 只有牵引车，没有挂车                | 检查 `towing` 是否为数值 `1`，或挂车检测是否 `valid === true` 且未超过 1 秒；同时检查计算出的挂车长度是否大于 `0.1 m`。      |
| HMI 明明有 `towing=1`，挂车仍不显示 | 检查 `vehicle_length` 是否为有限正数；例如过短的 `vehicle_length` 会计算出非正挂车长度。                                     |
| 挂车长度不符合配置                  | 代码只使用 `vehicle_length - 6.821` 作为挂车长度，牵引车始终是固定 `7.975 × 2.55 × 3.95 m`。                                 |
| 挂车方向不对                        | 检查 `angle` 是否为弧度、正负方向是否符合 `vehicle` 坐标系约定；非法角度会回退为 `0`。                                       |
| 模型看起来不在车辆附近              | 检查 3D 显示坐标系和 `vehicle` frame 的 TF。模型 Marker 的 frame 固定为 `vehicle`，不是输入检测消息的 frame。                |
| 看到检测轮廓，但看不到模型挂车      | 检测轮廓和 `ego_model/trailer` 是两条独立渲染链路；检测轮廓存在不等于检测 `valid` 已满足挂车模型的 TTL 条件。                |
| seek 后模型没有立即反映新配置       | 扩展会先清空旧缓存并生成基础牵引车，等待新的有效 HMI/检测消息到达后，下一帧再更新挂车。                                      |

## 技术边界

- `EgoVehicles` 不订阅 `/localization/output`、`/psc/state_output` 或任意 V2V topic；这些 topic 不参与自车模型生成。
- `ego_model` 只在 3D interface mode 注册。切换到不支持该扩展的界面模式时，不应以普通原始 topic 的方式排查。
- 自车模型是简化的两个半透明立方体，不是车辆 mesh，也不包含轮胎、车灯或真实车身曲面。
- 车辆配置的有效性、挂车检测的 1 秒 TTL 和模型几何都由 `EgoVehicles` 实现；图例和 Topics 中的显隐由 `Markers`/`TopicMarkers` 管理。
