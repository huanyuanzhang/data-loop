---
title: 3D 面板
description: 在 3D 场景中显示机器人、环境、Marker、Entity、点云、URDF、Transform 等数据。
---

# 3D 面板

## 功能概览

**3D 面板**用于在一个可交互场景中显示数据，包括相机叠加、点云、URDF 机器人模型、Marker 和临时几何图元等。面板会订阅已启用的 Topic，并按照每个 Topic 最新 Message 自身的时间戳绘制，而不是按照 Message 的接收时间绘制。

![3D 面板](./images/3d.png)

### 时间与 Transform（必读）

3D 渲染使用时间戳。要显示任意对象，必须在该对象时间戳时刻或之前，存在从对象 frame 到面板 **Display frame** 的 **Transform path**。Transform Message 按 log time 顺序消费，但会根据自身时间戳建立索引，因此场景反映的是机器人生成数据时的空间状态。

如果对象不可见，请确认：

- Message 包含 `timestamp`，或 ROS Message 中包含 `header.stamp`；
- TF 树中存在相关 frame；
- 在该时间点存在从对象 `frame_id` 到 Display frame 的 Transform。

## 设置

### Frame

配置 3D 场景的 Display frame 和相机行为。

| 字段              | 说明                                                                                                                       |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Display frame** | 相机跟随的坐标 frame。系统会从 Display frame 沿父节点向上遍历到树根，并自动选择固定 frame。                                |
| **Follow mode**   | Playback 期间相机相对于 Display frame 的跟随方式：**Pose** 跟随位置和姿态，**Position** 仅跟随位置，**Fixed** 不更新视口。 |

### 场景

配置通用渲染和视口行为。

| 字段                           | 说明                                                       |
| ------------------------------ | ---------------------------------------------------------- |
| **Render stats**               | 在面板中显示渲染性能统计。                                 |
| **Background**                 | 设置场景背景颜色。                                         |
| **Label scale**                | 设置所有渲染标签的缩放比例。                               |
| **Ignore COLLADA `<up_axis>`** | 忽略 COLLADA 文件中的 `up_axis` 标签，以匹配 RViz 的行为。 |
| **Mesh up-axis**               | 为缺少方向数据的 Mesh（STL、OBJ）设置上方向。              |

### 视图

配置相机和视口。

| 字段            | 说明                                          |
| --------------- | --------------------------------------------- |
| **Sync camera** | 使用该设置将相机与其他 3D 面板同步。          |
| **Distance**    | 相机到 Display frame 原点的距离。             |
| **Perspective** | 启用透视投影（真实 3D），关闭时使用正交投影。 |
| **3D view**     | 在 3D 视图和 2D 视图（沿 z 轴俯视）之间切换。 |
| **Target**      | 相对于 Display frame 原点的平移偏移。         |
| **Theta**       | 相机方位角偏移，单位为度。                    |
| **Phi**         | 相机极角偏移，单位为度。                      |
| **Y-axis FOV**  | 垂直视场角，单位为度。                        |
| **Near/Far**    | 近裁剪面和远裁剪面的距离。                    |

### Transforms

配置 Transform 的显示方式和行为。

| 字段                  | 说明                                        |
| --------------------- | ------------------------------------------- |
| **Editable**          | 启用应用内 Transform frame 编辑，用于调试。 |
| **Labels**            | 在场景中显示 Transform 标签。               |
| **Axis scale**        | 设置 Transform 坐标轴 Marker 的大小。       |
| **Line width/color**  | 设置 Transform 线 Marker 的线宽和颜色。     |
| **Enable preloading** | 预加载 Transform Message，可能影响性能。    |

机器人会从传感器和组件产生位于不同坐标 frame 中的 Message。Transform 数据负责建立这些 frame 随时间变化的空间连接。要正确渲染场景，必须存在从每个对象 frame 到 Display frame 的有效 Transform chain。

可以使用 Transform 可视化排查对象缺失或位置错位问题。

#### History

面板通过 Transform history store 保存坐标 frame 随时间的关系。每个坐标 frame 最多保留 10,000 条 Transform Message；新消息到达后会丢弃最早的记录。

#### Preloading

3D 面板的 Transform preloading 会将 Transform Message 缓存在内存中，保证场景渲染的准确性。预加载可能影响加载和 seek 期间的 3D 面板性能，可以在设置中关闭。

关闭预加载后，在坐标 frame 断续出现的场景中，3D 面板可能无法正确渲染。为控制内存使用，每个 Topic 可预加载的 Transform 数量有上限。

### Topics

管理 3D 场景中显示的数据流。Topics 区域会列出包含受支持 3D 可视化数据的 Message 流。

可以使用显隐控件切换整个 Topic 组或单个 Topic。展开 Topic 后，会显示该格式支持的可视化选项。

点击 Topic 名称旁的眼睛图标可以显示或隐藏该 Topic。使用总开关可以一次控制所有 Topic。

### 自定义图层

添加不依赖输入 Message 的补充可视化元素。

![3D 自定义图层](./images/3d-custom-layers.png)

#### 网格图层

创建带有自定义尺寸和分割数的 2D 平面参考网格。可以添加多个网格，并将每个网格放置在 Transform tree 中任意坐标 frame 下。

可以在图层设置中配置网格的 reference frame、尺寸、外观、分割数和其他视觉属性。

#### URDF 图层

使用 URDF（Unified Robot Description Format）文件显示机器人模型。连接 ROS 系统并存在 `/robot_description` 参数时，模型会自动加载。

手动 URDF 图层支持以下来源：

**Source 选项：**

- **URL**：HTTP/HTTPS 链接或 `package://` 路径（需要桌面应用或兼容的 bridge）；
- **File**：本地文件路径（仅桌面应用）；
- **Parameter**：包含 URDF 内容的 ROS 参数；
- **Topic**：包含 URDF 数据的 Message 流。

**显示配置：**

- **Label**：侧边栏条目的自定义名称；
- **Frame prefix**：机器人坐标 frame 使用的 Transform 命名空间；
- **Display mode**：选择 visual、collision 或 automatic 几何渲染模式；
- **Color/Opacity**：来源没有颜色信息时使用的默认外观；
- **Outlines/Axis**：用于调试和检查的额外视觉辅助；
- **Joint states**：Transform 数据未提供关节位置时，手动设置关节位置；
- **Link controls**：单独控制 Link 显隐和偏移。

## 支持的输入

面板支持多种用于渲染 3D 数据的 Message 类型。ROS 用户可以使用标准 Message 类型，也可以使用 Foxglove 自定义 Schema。

### Camera calibration

用于叠加和纹理绘制的相机内参。

[`CameraCalibration`](../message-schemas/camera-calibration)

### 2D Grid

支持可选颜色的 2D 网格。

[`Grid`](../message-schemas/grid)

![Grid](./images/grid.png)

### Images

使用配对的标定数据将相机图像放置到 3D 场景中。

[`RawImage`](../message-schemas/raw-image)、[`CompressedImage`](../message-schemas/compressed-image)、[`CompressedVideo`](../message-schemas/compressed-video)

![3D 图像](./images/3d-images.png)

### Laser scans

单平面距离扫描。

[`LaserScan`](../message-schemas/laser-scan)

### Point clouds

支持可配置形状（圆形、方形、立方体）的 N 维点集，以及 intensity、normal 等可选字段。

[`PointCloud`](../message-schemas/point-cloud)

![点云](./images/3d-point-clouds.png)

### Poses

位于命名 frame 中的单个 Pose 或 Pose 数组。

[`PosesInFrame`](../message-schemas/poses-in-frame)

### Scene entities

用于包围框、HD 地图和规划可视化的高级图元，包括 box、sphere、line、text 和 Mesh。

[`SceneEntity`](../message-schemas/scene-entity)、[`SceneUpdate`](../message-schemas/scene-update)

![Scene entities](./images/3d-scene-entities.png)

### Transforms

参考 frame 之间的静态或动态 Transform。

[`FrameTransform`](../message-schemas/frame-transform)

![Static transforms](./images/3d-static-transforms.png)

## 交互

- 点击对象，在 **Selected object** 弹窗中查看详情；
- 使用 Topic 操作图标打开 **Topic settings** 或查看 **Raw Messages**；
- 右侧工具栏包含 **Select**、**3D/2D toggle** 和 **Measure**；
- 选中 Entity 后，如果 Entity 有 id，会将 `$selected_id` 设置为该 id；对于 Scene Entity，还可以在点击时设置自定义变量。

### 相机控制（键盘/鼠标）

- `W A S D`：移动相机；
- `Shift + W/A/S/D`：旋转相机；
- 滚轮：缩放；
- 拖动：沿地面平面（x-y）平移。

## 性能建议

- 大量 **Scene Entities** 会不断累积并影响 FPS；可使用 Topic throttling、decimation，或在适当时机删除过期 Entity；
- 对于大型点云，尝试减小点大小，仅在必要时使用 cube 形状；
- 使用较低的消息频率（低于 50Hz），避免数据累积并降低 FPS；
- **Disable preload transforms** 可以显著降低内存使用并改善性能，请根据实际场景确认是否需要预加载。

## 排查

- **数据没有渲染**：确认 Message 时间戳、frame 名称，以及消息时间点是否存在到 Display frame 的 Transform；
- **对象跳动或闪烁**：检查 Message 时间戳附近是否存在 Transform，必要时添加 static transform。
