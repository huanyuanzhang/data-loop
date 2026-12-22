---
title: SensorParams 标定处理
sidebar_topic: /sensorparam(s)
order: 1
feature_id: sensorparams-calibration
source_paths:
  - packages/suite-base/src/util/sensorParams.ts
  - packages/suite-base/src/players/TopicAliasingPlayer/builtinTopicAliasFunctions.ts
  - packages/suite-base/src/messageConverters/sensorParamsCameraInfoConverter.ts
  - packages/suite-base/src/messageConverters/calibrationConverter.ts
  - packages/den/image/selectCameraModel.ts
  - packages/den/image/PinholeCameraModel.ts
  - packages/den/image/EquidistantCameraModel.ts
  - packages/den/image/MeiCameraModel.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/ImageMode/ImageMode.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Cameras.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/CameraStateSettings.ts
  - packages/suite-base/src/panels/ThreeDeeRender/Renderer.ts
  - packages/suite-base/src/util/timePolicy.ts
last_updated: 2026-09-15
ai:
  capabilities:
    - topic.list
    - topic.schema
    - panel.settings.set
---

# SensorParams 标定处理

![3D 面板中切换传感器坐标系](../../../images/3d-controls-overview.png)

## 功能是什么

车端相机、雷达和激光雷达的标定信息可以通过 `/sensorparam` 或 `/sensorparams` 发布，消息类型为 `calibration_msgs.msg.TransForms`。Lichtblick 会自动识别这类配置 topic，并将其中的外参和相机内参转换成 3D 面板可以使用的标准消息：

- 外参转换为 `foxglove.FrameTransforms`，用于建立 `vehicle` 与传感器 frame 之间的 TF 关系；
- 相机内参转换为 `sensor_msgs/CameraInfo`，用于图像标定、相机模型、图像投影和相机视角；
- 原始 `sensorparam(s)` 不直接作为 `CameraInfo` 使用，而是按图像 topic 生成对应的 `camera_info` 别名，再由标准转换器处理。

因此，数据源只包含 SensorParams 而没有 `/tf`、`/tf_static` 时，3D 面板仍然可以建立传感器坐标系；相机图像也可以使用由 SensorParams 派生出的 `CameraInfo`。

## 入口与自动处理

SensorParams 是配置类输入，不需要在面板中手动打开转换开关。打开数据源后，系统会：

1. 查找 topic 名称中包含 `sensorparam` 或 `sensorparams` 的原始 topic，并确认其 schema 为 `calibration_msgs.msg.TransForms`。
2. 对原始 topic 使用完整预加载，使回放过程中相机内外参不会因为普通消息窗口移动而丢失。
3. 将外参转换为 TF；如果消息没有 `common_frame_id`，父 frame 默认使用 `vehicle`。
4. 对已有的图像 topic 创建同名的 `camera_info` 别名。例如：

   ```text
   /data_interface/sensor/front_long_camera/image_jpg
   → /data_interface/sensor/front_long_camera/camera_info
   ```

5. 从 SensorParams 的 `camera_intrinsics[].frame_id` 中查找与 `camera_info` 前一段相同的相机 frame，并生成标准 `CameraInfo`。

原始 `/sensorparam(s)` topic 仍保留为原始消息；在图像面板或相机标定选择框中，应选择派生出的 `.../camera_info`，而不是把原始 SensorParams 当作 CameraInfo。

## 数据转换规则

### 外参：SensorParams → TF

`transforms[]` 中每个条目对应一条父子 frame 关系：

| SensorParams 字段                        | 输出 TF 字段          | 说明                                             |
| ---------------------------------------- | --------------------- | ------------------------------------------------ |
| `header.common_frame_id`                 | `parent_frame_id`     | 所有外参的共同父 frame；缺失时为 `vehicle`       |
| `transforms[].frame_id`                  | `child_frame_id`      | 传感器或相机 frame                               |
| `transforms[].translation.{x,y,z}`       | `translation.{x,y,z}` | 平移，缺失分量按 `0` 处理                        |
| `transforms[].rotation.{yaw,pitch,roll}` | `rotation`            | 欧拉角转四元数                                   |
| 消息时间 / 回放事件时间                  | `header.stamp`        | 使用有效事件时间，保证 TF 查询与当前消息时间一致 |

这条链路只负责发布 SensorParams 中的真实外参，不会替代或改写数据源中已有的其他 TF。若同一 frame 存在多条来源，仍需要保证数据源中的 frame 命名和时间关系明确。

### 内参：SensorParams → CameraInfo

转换器会按相机 frame 匹配 `camera_intrinsics[]`，并将字段映射为标准 ROS CameraInfo：

| SensorParams 字段              | CameraInfo 字段    | 处理方式                                        |
| ------------------------------ | ------------------ | ----------------------------------------------- |
| `image_width` / `image_height` | `width` / `height` | 缺失时按 `0` 处理                               |
| `fx`, `fy`, `cx`, `cy`         | `K`                | 生成 `[fx, 0, cx, 0, fy, cy, 0, 0, 1]`          |
| `fx`, `fy`, `cx`, `cy`         | `P`                | 生成 `[fx, 0, cx, 0, 0, fy, cy, 0, 0, 0, 1, 0]` |
| `distortion`                   | `D`                | 原样保留畸变参数顺序                            |
| `frame_id`                     | `header.frame_id`  | 必须存在，否则不会生成该相机的 CameraInfo       |
| `camera_model`、`xi`、`D` 长度 | `distortion_model` | 按下表选择标准模型                              |

支持的畸变模型和 3D 相机模型如下：

| SensorParams 条件                          | CameraInfo `distortion_model` | 3D 使用的模型 | 适用场景                      |
| ------------------------------------------ | ----------------------------- | ------------- | ----------------------------- |
| `camera_model=PINHOLE` 且 `D` 长度大于 5   | `rational_polynomial`         | Pinhole       | 带高阶径向/切向畸变的针孔相机 |
| `camera_model=PINHOLE` 且 `D` 长度不大于 5 | `plumb_bob`                   | Pinhole       | 普通针孔相机                  |
| `camera_model=EQUIDISTANT`                 | `equidistant`                 | Equidistant   | 鱼眼/等距投影                 |
| `camera_model=MEI` 且 `xi` 非零            | `mei`                         | Mei           | 全向/广角相机                 |
| `camera_model=MEI` 且 `xi` 缺失或为 `0`    | `plumb_bob`                   | Pinhole       | 兼容没有有效 Mei 参数的输入   |

未知模型不会被强行当成某一种可用模型；如果相机模型选择器无法识别该 `distortion_model`，依赖标定的相机渲染会报错或不显示。

## 与两种摄像头显示方式的关系

SensorParams 本身不负责绘制画面，它提供两种显示方式共同依赖的标定输入：

- **实际图像显示**：图像面板读取图像 topic，并使用派生的 `.../camera_info` 做解码后的相机投影、尺寸和标定；详见[摄像头显示方式](./camera-display)。
- **3D 相机模型显示**：3D 面板的 `foxglove.Cameras` 使用相同的 CameraInfo 绘制相机原点、视锥和图像平面；相机 frame 的视角跟随也依赖同一套 TF/CameraInfo。

## 为什么看不到

| 现象                           | 常见原因                                                             | 检查方式                                                                                                |
| ------------------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 下拉框里没有相机 `camera_info` | 没有图像 topic，或原始 topic 不是可识别的 SensorParams schema        | 确认存在 `/sensorparam(s)`，schema 为 `calibration_msgs.msg.TransForms`，并且存在对应 `/image...` topic |
| 有图像但没有标定               | `camera_intrinsics[]` 中没有匹配的 `frame_id`，或条目缺少 `frame_id` | `camera_info` 前的 frame 名必须与 `camera_intrinsics[].frame_id` 完全一致                               |
| 相机视锥不显示                 | CameraInfo 无法选择模型、`P` 不完整，或 3D 相机图层默认关闭          | 检查模型类型和标定字段，并在 3D 面板中打开对应 CameraInfo 图层                                          |
| 3D 场景整体没有 TF             | 外参未发布、`common_frame_id`/`frame_id` 为空，或时间无法匹配        | 检查生成的 TF 是否能从传感器 frame 连到 Fixed frame；共同父 frame 缺失时应使用 `vehicle`                |
| 图像和 3D 场景错位             | 图像 frame 与 CameraInfo frame 不一致，或外参链不完整                | 检查图像消息、CameraInfo 和 TF 使用的 frame 及消息时间                                                  |
| 只看到了原始 `/sensorparam(s)` | 原始 topic 被误认为 CameraInfo                                       | 在图像面板中选择派生的 `/.../camera_info`，不要选择原始 SensorParams                                    |

SensorParams 和 CameraInfo 属于静态配置类输入，系统不会按普通传感器消息的方式因为“长时间没有新消息”而将它们判定为过期；但如果数据源根本没有该 topic，或者回放起始位置无法读取配置，转换自然不会产生结果。

相关页面：[数据接口总览](./)、[传感器 topic](./sensor)、[摄像头显示方式](./camera-display)。

## 技术备注

- SensorParams 识别、主源选择和图像到 `camera_info` 的 topic 规则见 `packages/suite-base/src/util/sensorParams.ts`。
- topic 别名由 `builtinTopicAliasFunctions.ts` 创建，原始 topic 不会被覆盖。
- 外参转换见 `calibrationConverter.ts`；内参转换见 `sensorParamsCameraInfoConverter.ts`。
- 相机模型实现位于 `packages/den/image/`；实际图像显示和 3D 相机模型分别见 [摄像头显示方式](./camera-display)。
- 完整实现说明见 `docs/features/sensorparams-calibration/`。
