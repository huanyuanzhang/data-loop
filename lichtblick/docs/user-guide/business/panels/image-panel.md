---
title: 图像面板
description: 显示原始图像、压缩图像和压缩视频。
---

图像面板可以在工作区中直接显示原始图像、压缩图像和压缩视频流。它支持文本标签、圆形和关键点等 2D 标注，也可以在图像上叠加 3D Marker，辅助理解图像中的空间位置。

![图像面板](./images/image-panel.png)

## 设置

### 常规

| 字段                 | 说明                                                                                                                                |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **Topic**            | 选择要在面板中显示的相机图像或视频 Topic。                                                                                          |
| **Calibration**      | 选择用于畸变校正和精确放置 3D Marker 的标定 Topic。                                                                                 |
| **Sync annotations** | 开启后，只有时间戳匹配时才显示图像和 2D 标注。收到的标注 Message 会暂存，直到对应的图像帧到达。目前不支持 _CompressedVideo_ Topic。 |
| **Flip horizontal**  | 沿垂直轴镜像翻转图像。                                                                                                              |
| **Flip vertical**    | 沿水平轴镜像翻转图像。                                                                                                              |
| **Rotation**         | 将图像旋转 0°、90°、180° 或 270°，以匹配显示方向。                                                                                  |
| **Brightness**       | 调整图像整体亮度，使图像变亮或变暗。                                                                                                |
| **Contrast**         | 调整明暗区域之间的差异，增强或减弱图像细节。                                                                                        |

### 场景

| 字段                           | 说明                                                                        |
| ------------------------------ | --------------------------------------------------------------------------- |
| **Render stats**               | 在面板角落显示帧率等渲染性能指标。                                          |
| **Background**                 | 设置显示图像后方的背景颜色。                                                |
| **Label scale**                | 调整图像或标注上方文本标签的显示大小。                                      |
| **Ignore COLLADA `<up_axis>`** | 开启后，导入 COLLADA 文件时忽略其中的 `<up_axis>` 数据。                    |
| **Mesh up-axis**               | 为缺少方向元数据的 STL、OBJ 等 Mesh 格式指定上方向，可选 `Y-up` 或 `Z-up`。 |

### 图像标注

列出要显示的 2D 图像标注 Marker Topic。

### 变换

列出要显示的变换 Message。

更多变换说明见 [3D 面板文档](./3d-panel#transforms)。

### Topic

列出要叠加到图像上的 [3D Marker Topic](./3d-panel#topics)。

### 自定义图层

可用设置见 [3D 面板文档](./3d-panel)。

## 支持的编码

| 原始图像                | 压缩图像 | 压缩视频      |
| ----------------------- | -------- | ------------- |
| `8UC1`                  | `webp`   | `h264`        |
| `8UC3`                  | `jpeg`   | `h265` (HVEC) |
| `16UC1`                 | `jpg`    | `vp9`         |
| `32FC1`                 | `png`    | `av1`         |
| `bayer_bggr8`           | `avif`   |               |
| `bayer_gbrg8`           |          |               |
| `bayer_grbg8`           |          |               |
| `bgr8`                  |          |               |
| `bgra8`                 |          |               |
| `mono8`                 |          |               |
| `mono16`                |          |               |
| `rbg8`                  |          |               |
| `rgba8`                 |          |               |
| `uyvy` or `yuv4222`     |          |               |
| `yuyv` or `yuv422_yuy2` |          |               |

## 支持的 Message 类型

#### `RawImage`

| 框架   | Schema                                                                                                     |
| ------ | ---------------------------------------------------------------------------------------------------------- |
| ROS1   | [`sensor_msgs/Image`](https://docs.ros.org/en/noetic/api/sensor_msgs/html/msg/Image.html)                  |
| ROS2   | [`sensor_msgs/msg/Image`](https://github.com/ros2/common_interfaces/blob/master/sensor_msgs/msg/Image.msg) |
| Custom | [`foxglove.RawImage`](../message-schemas/raw-image)                                                        |

#### `CompressedImage`

| 框架   | Schema                                                                                                                         |
| ------ | ------------------------------------------------------------------------------------------------------------------------------ |
| ROS1   | [`sensor_msgs/CompressedImage`](https://docs.ros.org/en/api/sensor_msgs/html/msg/CompressedImage.html)                         |
| ROS2   | [`sensor_msgs/msg/CompressedImage`](https://github.com/ros2/common_interfaces/blob/master/sensor_msgs/msg/CompressedImage.msg) |
| Custom | [`foxglove.CompressedImage`](../message-schemas/compressed-image)                                                              |

#### `CompressedVideo`

| 框架   | Schema                                                                                                                     |
| ------ | -------------------------------------------------------------------------------------------------------------------------- |
| ROS1   | [`foxglove_msgs/CompressedVideo`](https://github.com/foxglove/foxglove-sdk/blob/main/schemas/ros1/CompressedVideo.msg)     |
| ROS2   | [`foxglove_msgs/msg/CompressedVideo`](https://github.com/foxglove/foxglove-sdk/blob/main/schemas/ros2/CompressedVideo.msg) |
| Custom | [`foxglove.CompressedVideo`](../message-schemas/compressed-video)                                                          |

#### `CameraCalibration`

| 框架   | Schema                                                                                                               |
| ------ | -------------------------------------------------------------------------------------------------------------------- |
| ROS1   | [`sensor_msgs/CameraInfo`](https://docs.ros.org/en/noetic/api/sensor_msgs/html/msg/CameraInfo.html)                  |
| ROS2   | [`sensor_msgs/msg/CameraInfo`](https://github.com/ros2/common_interfaces/blob/master/sensor_msgs/msg/CameraInfo.msg) |
| Custom | [`foxglove.CameraCalibration`](../message-schemas/camera-calibration)                                                |

#### `ImageAnnotations`

| 框架   | Schema                                                                                                                               |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| ROS1   | [`visualization_msgs/ImageMarker`](https://docs.ros.org/en/noetic/api/visualization_msgs/html/msg/ImageMarker.html)                  |
| ROS2   | [`visualization_msgs/msg/ImageMarker`](https://github.com/ros2/common_interfaces/blob/master/visualization_msgs/msg/ImageMarker.msg) |
| Custom | [`foxglove.ImageAnnotations`](../message-schemas/image-annotations)                                                                  |

## 控制与快捷键

- 滚轮：放大或缩小图像。
- 拖动：平移图像。
- 右键点击图像：将图像下载为 PNG 文件。

与 3D 面板一样，可以选中画面中显示的对象。

![图像面板选中对象](./images/image-panel-select-object.png)

## 视频排障

如果 `foxglove.CompressedVideo` Topic 出现帧延迟告警，并且延迟在播放过程中持续增加，问题可能与当前平台的视频解码器有关。不同设备的解码性能存在差异：有些设备可以低延迟处理视频流，有些设备会产生明显延迟。可以优化视频编码以降低播放延迟，但无法保证所有平台都做到零延迟。

### 低延迟视频编码建议

- `H.264` 使用 `BASELINE` profile，避免使用会增加解码延迟的 B-frame。

- 在编码器设置中关闭 frame reordering。

- 使用较低的 profile level（`level_idc`），减少缓冲区大小和延迟。

- 如果编码器支持，在 VUI 参数中设置 `bitstream_restriction`，限制缓冲区大小（`max_dec_frame_buffering`），并关闭重排序（`max_num_reorder_frames`）。

### 延迟仍然持续增加

这通常表示解码速度跟不上输入视频流。可以减少同时打开的视频面板数量，并确认系统支持硬件加速解码。

CPU 高负载和功耗限制也会影响性能。硬件解码通常更快、更高效，因此应尽可能确认它已启用。

这些优化可以降低延迟，但在不同设备和平台上的效果可能不同。

## 检查视频硬件加速

可以按以下步骤确认是否支持硬件加速视频解码：

打开 Google Chrome，访问 `chrome://gpu`。

查找 `Video Decode: Hardware accelerated.`。
如果该项不存在，或预期支持硬件加速但 Video Acceleration 区域为空，可能还需要进行平台相关配置。

Lichtblick 桌面应用基于 Electron（Chromium）构建，在可用时会使用硬件加速。如果出现问题，先在 Chrome 中确认硬件加速是否正常；如果 Chrome 无法使用，桌面应用通常也无法使用。应先解决 Chrome 中的硬件加速问题，再排查应用自身的问题。

## 启用硬件加速

**Chromium 浏览器（Foxglove Web）**：

- 访问 `chrome://settings`，搜索 acceleration，启用 `Use graphics acceleration when available`。

- 访问 `chrome://flags`，搜索 video，启用 `Hardware-accelerated video decode`。

**macOS**：

- Web 使用场景中，在 Chromium 浏览器的 `about://flags` 中将 graphics backend 切换为 Metal，可能明显改善性能。

**Linux**：

- Chrome/Chromium 在 Linux 上默认不会启用视频硬件加速。根据 GPU 型号，可能需要额外设置启动参数。

- 确认显卡驱动已正确安装并更新到合适版本。
