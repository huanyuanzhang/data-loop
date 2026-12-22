# SensorParams 标定链路：产品思考

> 技术实现见 [README.md](README.md)

## 解决的问题

车载数据里相机/雷达的内外参不随 ROS 标准通道（`/tf`、`sensor_msgs/CameraInfo`）发布，而是集中在
`/sensorparam`（`calibration_msgs.msg.TransForms`）一条消息里，按 2 s 周期广播。本项目通过
`builtinMessageConverters` 把它拆成两条下游通道：

- **内参**：`TransForms.camera_intrinsics[]` → `sensor_msgs/CameraInfo`（
  `sensorParamsCameraInfoConverter`），供图像面板 / ImageMode 投影与去畸变；
- **外参**：`TransForms.transforms[]`（x/y/z/yaw/pitch/roll）→ `foxglove.FrameTransforms`（
  `calibrationConverter`，parent 取 `header.common_frame_id ?? "vehicle"`），供应 3D 场景 TF 树。

这样设计的好处：源数据单一、转换器可复用、用户仍按 ROS 语义调 topic 即可看到标定结果。

## 关键决策

### 相机模型：内置实现，而非转换器降级

数据存在 `EQUIDISTANT`（3 台短焦鱼眼）与 `MEI`（1 台后视，xi 参数）两类鱼眼相机。二选一：

- **转换器降级**（把 `equidistant`/`mei` 输出为 `plumb_bob`）：改动最小，但丢失鱼眼视场语义，
  图像边缘投影误差大；
- **内置实现**（采用）：与 `PinholeCameraModel` 同级新增 `EquidistantCameraModel`（Kannala-Brandt /
  OpenCV fisheye 一致）与 `MeiCameraModel`（unified omnidirectional），注册进
  `selectCameraModel` 内置表，扩展注册仍可覆盖。通用、不依赖插件环境、图像可正确去畸变投影。

选内置实现。代价是实现投影/反投影数学与单测。

### 投影的"矩形显示"语义

图像面板（ImageMode，`planarProjectionFactor=1`）用 `projectPixelTo3dPlane` 把像素映射到
z=1 平面。鱼眼相机 θ>90° 的像素在平面映射下会**符号翻转**导致图像网格撕裂/倒置。修复策略：

- `projectPixelTo3dRay`：恒用球面方向（sinθ·cosφ, sinθ·sinφ, cosθ），方向永不翻转；
- `projectPixelTo3dPlane`：透视视场内正常平面化；超视场（>89°）像素钳制到 89° 圆锥边缘，
  保证网格有界、连续、图像显示为矩形（"拉直"效果），边缘像素有轻微挤压属可接受权衡。

该方案在真实数据（front_short，最大入射角约 99°）下验证：图像面板方向正确、四边平直、无撕裂。

### 相机模型注册与 xi 透传

- 内置注册点选在 `selectCameraModel` 内部（扩展表 → 内置表 → Pinhole 回退），零侵入三个
  调用方（ImageMode/Images/Cameras）。
- `CameraInfo` 无 `xi` 字段；为支持 mei 又不动消息结构，在 suite 与 suite-base/ros.ts 的
  `CameraInfo` 类型增加可选 `xi?: number`，转换器与 `normalizeCameraInfo` 透传（向后兼容）。

### 3D 坐标系切换：参考系与观察相机分离

CDP 运行时实证 follow 链路与场景重投影全部生效；旧版“视角未切换”是静态数据 + 内容稀疏导致的
感知差异。现在 3D 面板额外索引 `CameraInfo.header.frame_id`：选择已标定相机帧会进入该帧原点的
第一人称前向视图；其它有父节点的传感器帧在原点上方中心俯视，根帧仍保持轨道浏览。该产品层行为见
[three-dee-camera-frame-view](../three-dee-camera-frame-view/)。

这仍然不是动态车体视角：如需跟随车辆运动，必须补定位 → 动态 TF 转换（把 `LocalizeOutput`
转成 `foxglove.FrameTransforms`），与本次第一人称相机功能相互独立。

## 局限与方向

- 鱼眼 `projectPixelTo3dPlane` 边缘钳制在 >89° 像素处：视场极大（>180°）或需全视场展开时
  需改用球面投影模式；当前数据最大入射角约 99°，钳制足够。
- `getEffectiveEmbeddedTime` 用 `receiveTime` 取代 TF 的 `header.stamp`（本数据
  `timestamp_sec=0` 无影响）；换带业务时间的数据时需复核 TF 时间轴。
- 动态车体位姿 TF 缺失是本数据集的客观特性；追踪需求（跟车视角、参考系动画）需要新的
  定位转换器。
