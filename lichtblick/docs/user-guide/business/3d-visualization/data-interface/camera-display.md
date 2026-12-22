---
title: 摄像头显示方式
sidebar_topic: CameraInfo / sensor_msgs/Image / CompressedImage
order: 3
feature_id: three-dee-camera-frame-view
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Images.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/ImageMode/ImageMode.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Images/ImageRenderable.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Cameras.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/CameraStateSettings.ts
  - packages/suite-base/src/panels/ThreeDeeRender/SceneExtensionConfig.ts
  - packages/suite-base/src/panels/ThreeDeeRender/Renderer.ts
  - packages/suite-base/src/util/sensorParams.ts
last_updated: 2026-10-10
ai:
  capabilities:
    - topic.list
    - topic.schema
    - panel.settings.set
---

# 摄像头显示方式

![3D 场景中的图像显示和相机模型](../../../images/three-dee-images.png)

摄像头可以在 Image 面板显示实际画面，也可以在 3D 场景中显示图像投影或相机模型/视锥。各入口使用相同的 `CameraInfo` 标定，显示的内容各有用途。

## 功能是什么

| 显示方式    | 显示内容                           | 主要入口                      | 是否依赖 CameraInfo            |
| ----------- | ---------------------------------- | ----------------------------- | ------------------------------ |
| 图像模式    | 解码后的实际相机图像，可叠加标注   | Image 面板/图像显示模式       | 可选；选择标定后才能做标定投影 |
| 3D 图像投影 | 相机前方的纹理曲面，或指定平面上的图像 | 3D 面板中的图像 topic | 是；还需要有效 TF |
| 3D 相机模型 | 相机原点、视线、图像平面边框和视锥 | 3D 面板中的 `CameraInfo` 图层 | 是；需要可识别模型和完整 `P`   |

上述方式都可以使用 SensorParams 派生出的 `.../camera_info`。SensorParams 的来源识别、别名生成和字段转换见 [SensorParams 标定处理](./sensorparams)。

### 在 3D 场景中显示真实图像

3D 面板 → Topics → 打开图像 topic，并选择对应 CameraInfo。默认渲染模式使用相机前方的
图像曲面，可通过距离和平面投影因子调整；选择“平面投影”后，可将路面纹理投到指定坐标系
的 XY 平面或指定高度上。操作及排查见 [图像平面投影](./image-plane-projection)。

## 方式一：显示实际摄像头图像

### 支持的输入

图像模式可以订阅以下图像消息：

- ROS `sensor_msgs/Image`；
- ROS `sensor_msgs/CompressedImage`；
- Foxglove `RawImage`、`CompressedImage`、`CompressedVideo`。

标定输入可以是 ROS `sensor_msgs/CameraInfo` 或 Foxglove `CameraCalibration`。由 SensorParams 自动生成的 `.../camera_info` 也会作为标准 CameraInfo 提供给图像模式。

### 操作入口

打开 Image 面板后，在面板设置中配置：

1. **Image topic**：选择实际的图像 topic，例如 `.../image_jpg` 或 `.../image_h265compressed`。
2. **Calibration topic**：选择与图像相机对应的 `.../camera_info`；如果没有标定，也可以选择 `None`。
3. 按需设置 **Sync annotations**、水平/垂直翻转、旋转角度、亮度和对比度；原始图像还可以选择颜色模式。

如果没有手动设置图像 topic，系统会在可用图像 topic 中自动选择一个；图像 topic 确定后，会优先按 topic 前缀匹配对应的 `camera_info`。

### 标定如何影响图像

- 选择有效 CameraInfo 后，图像模式使用其 frame、尺寸和相机模型完成标定投影；图像 frame 必须与 CameraInfo 的 frame 一致。
- 不选择 Calibration topic 时，仍可进行图像解码显示。系统会根据解码后的图像尺寸创建一个焦距为 `500` 的回退针孔模型，但这只是为了保持图像可显示，不代表真实标定，不能用于可靠的 3D 对齐。
- 已选择 Calibration topic 但该 topic 尚未收到、无法转换或模型不支持时，图像模式会提示缺少 CameraInfo，而不是静默使用回退模型。
- 标注同步是独立选项；图像能显示不代表标注的时间戳、frame 和 TF 都能匹配。

## 方式二：在 3D 中显示相机模型

### 显示内容

3D 面板中的 `foxglove.Cameras` 根据 CameraInfo 绘制 `LINE_LIST` 相机模型：

- 相机原点到图像平面四角的连线，表示视锥；
- 图像平面边框，表示成像范围；
- 相机模型和内参决定图像平面的位置与大小；
- CameraInfo 的 `header.frame_id` 通过 TF 放入当前 Fixed frame。

相机图层默认不可见。即使不可见，3D 渲染器仍会维护 `frame_id → CameraInfo` 索引，供相机 frame 视角跟随使用；所以“图层没打开”和“没有 CameraInfo”是两种不同问题。

### 操作入口和参数

在 3D 面板设置中找到对应的 CameraInfo topic，打开它的可见性。相机图层支持：

| 参数                     | 默认值                   | 作用                    |
| ------------------------ | ------------------------ | ----------------------- |
| Distance                 | `1`                      | 相机模型的显示距离/尺度 |
| Planar projection factor | `0`                      | 图像平面投影强度        |
| Line width               | `0.01`                   | 视锥和边框线宽          |
| Color                    | `rgba(124, 107, 255, 1)` | 相机模型颜色            |

只有 CameraInfo 能选择出受支持的相机模型，并且 `P` 矩阵长度为 `12` 时，才能生成完整相机模型。相机模型的选择依据 SensorParams 转换得到的 `distortion_model`：普通针孔使用 Pinhole，`equidistant` 使用 Equidistant，`mei` 使用 Mei。

## 3D 视角跟随相机 frame

这是辅助观察功能，改变 3D 观察相机的位置与朝向。

在 3D 面板的坐标系/Follow TF 设置中选择相机传感器 frame 后，观察相机会移动到该 frame 的原点并按相机方向观察：

- 有有效 CameraInfo 时，使用相机光学坐标约定：`+Z` 向前、`-Y` 向上，并根据内参设置视场；
- 没有 CameraInfo 时，仍可把该 frame 当作普通 TF frame，但使用兼容的中心俯视回退视角；
- 该操作只改变 3D 面板观察者的位置和方向，不会修改图像、点云、Marker 或原始 topic。

因此，如果目标是“看真实画面”，应使用图像模式；如果目标是“检查相机在车体上的安装方向和标定范围”，应打开 3D 相机模型或跟随相机 frame。

## 常见问题

| 现象                                 | 原因和处理                                                                                                                                   |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Image 面板没有画面                   | 检查图像 topic 的 schema、编码和解码是否受支持；确认不是只录制了 CameraInfo。                                                                |
| 图像能显示但没有标定                 | Calibration topic 未选择，或选择了原始 `/sensorparam(s)`；应选择由 SensorParams 派生的 `.../camera_info`。未选择标定时只能使用回退针孔模型。 |
| 提示 `Missing camera info for topic` | 已选择的 CameraInfo 没有消息、别名尚未生成，或 SensorParams 中没有与图像 frame 匹配的 `camera_intrinsics[]`。                                |
| 图像和标定 frame 不一致              | 图像消息 frame 与 CameraInfo `header.frame_id` 不同；检查相机命名、SensorParams 的 `frame_id` 和图像 topic 对应关系。                        |
| 3D 中看不到相机模型                  | CameraInfo 图层默认关闭；打开对应 topic，并检查模型是否受支持、`P` 是否为 12 个元素、TF 是否能连接到 Fixed frame。                           |
| 3D 模型位置或方向错误                | 外参 TF 缺失、父 frame 不对或时间无法匹配；先检查 SensorParams → `foxglove.FrameTransforms` 的 TF 链路。                                     |
| Follow TF 下找不到相机 frame         | 没有 SensorParams/TF，或相机 `frame_id` 没有进入 TF 树；先确认标定 topic 已被读取。                                                          |

相关页面：[3D 可视化总览](../)、[SensorParams 标定处理](./sensorparams)、[数据接口总览](./)。

## 技术备注

- 图像模式实现位于 `packages/suite-base/src/panels/ThreeDeeRender/renderables/ImageMode/ImageMode.ts`，图像几何体见 `Images/ImageRenderable.ts`。
- 3D 相机模型实现位于 `packages/suite-base/src/panels/ThreeDeeRender/renderables/Cameras.ts`；相机 frame 视角由 `CameraStateSettings.ts` 处理。
- 3D 模式通过 `Images` 管理图像投影、通过 `Cameras` 管理 CameraInfo 视锥；Image 模式直接管理图像和标定订阅。
- 完整的相机 frame 视角实现说明见 `docs/features/three-dee-camera-frame-view/`。
