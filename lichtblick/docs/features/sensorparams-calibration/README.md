---
status: done
owner: TBD
source_paths:
  - packages/suite-base/src/messageConverters/sensorParamsCameraInfoConverter.ts
  - packages/den/image/PinholeCameraModel.ts
  - packages/den/image/EquidistantCameraModel.ts
  - packages/den/image/MeiCameraModel.ts
  - packages/den/image/selectCameraModel.ts
  - packages/suite/src/cameraModels.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/ImageMode/ImageMode.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/projections.ts
  - packages/suite-base/src/panels/ThreeDeeRender/ros.ts
  - packages/suite-base/src/messageConverters/calibrationConverter.ts
  - packages/suite-base/src/messageConverters/pointCloudSourceTypeConverter.ts
  - packages/suite-base/src/util/sensorParams.ts
  - packages/suite-base/src/util/messageTime.ts
  - packages/suite-base/src/panels/ThreeDeeRender/Renderer.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/CameraStateSettings.ts
  - packages/suite-base/src/panels/ThreeDeeRender/transforms/TransformTree.ts
last_updated: 2026-09-02
---

# SensorParams 相机标定链路

> 用户帮助文档：[sensorparams-calibration 使用说明](../../user-guide/business/3d-visualization/data-interface/sensorparams.md)

> 产品思考与方案取舍见 [design.md](design.md)；数据流与代码细节见 [impl.md](impl.md)。

项目相机/雷达内外参由 `/sensorparam`（`calibration_msgs.msg.TransForms`）经
`builtinMessageConverters` 转换得到 —— 内参转换出 `sensor_msgs/CameraInfo`，外参转换出
`foxglove.FrameTransforms`。数据里没有 `/tf`、`/tf_static`，也没有真实 `sensor_msgs/CameraInfo` topic。

调研数据：`/Users/dell12/datas/all.mcap`（8.3 GB，120 s，EBAG 生成）。

## CameraInfo 的模型映射（10 台相机）

`/sensorparam` 的 `camera_intrinsics[]` 由 `sensorParamsCameraInfoConverter.toDistortionModel` 映射：

| camera_model（源数据） | distortion_model（转换后） | 渲染端模型                     | 相机                                                                           |
| ---------------------- | -------------------------- | ------------------------------ | ------------------------------------------------------------------------------ |
| PINHOLE（D 8 参）      | `rational_polynomial`      | PinholeCameraModel             | front_long / leftfront_wide / rightfront_wide / leftrear_wide / rightrear_wide |
| PINHOLE（D ≤5 参）     | `plumb_bob`                | PinholeCameraModel             | front_wide                                                                     |
| EQUIDISTANT（D 4 参）  | `equidistant`              | EquidistantCameraModel（内置） | front_short / left_short / right_short                                         |
| MEI（xi 参数，D 4 参） | `mei`                      | MeiCameraModel（内置）         | rear_short（无图像流）                                                         |

## 问题 1：图像面板切换 topic 后 calibration 报错（已修复）

### 修复前的现象

切到 front/left/right_short_camera 报 `Unrecognized distortion_model "equidistant"`，
rear_short_camera 报 `mei`，并伴随 `Missing camera info for topic`（ImageMode 同一帧补挂）。

### 根因

1. `toDistortionModel` 生成 `"equidistant"` / `"mei"` 但渲染端无对应模型实现（只生成、不消费）；
2. `selectCameraModel` 未命中扩展表 → 回退 `PinholeCameraModel`，它只接受
   `plumb_bob` / `rational_polynomial` → 抛错（PinholeCameraModel.ts:109）；
3. `#getCameraModel`（ImageMode.ts:946）catch 后置空 `#cameraModel`，同帧
   `#updateViewAndRenderables` 补挂 `Missing camera info`，两个错误在同一 path 合并显示。

### 修复内容

- 新增内置 `EquidistantCameraModel`（Kannala-Brandt，D=[k1,k2,k3,k4]）与 `MeiCameraModel`
  （unified omnidirectional：xi + D=[k1,k2,p1,p2]；xi 缺失/为 0 时退化为 plumb_bob 针孔），
  均在 `selectCameraModel` 内置表中注册（扩展注册仍优先，未知模型仍抛错）。
- `CameraInfo`（suite 与 suite-base/ros.ts）增加可选 `xi?: number`，转换器透传
  `entry.xi`，`normalizeCameraInfo` / `cameraInfosEqual` 同步透传。
- 修复 equidistant 投影方向翻转缺陷：θ>90° 的像素在 z=1 平面映射下符号翻转（网格撕裂/倒置），
  改为球面方向（projectPixelTo3dRay 用 sinθ/cosθ，永不翻转）；projectPixelTo3dPlane 对超
  视场（>89°）像素钳制到透视圆锥边缘，保证有界、连续、矩形显示。

### 验收（CDP 实测）

- left_short / front_short（EQUIDISTANT）图像面板正常渲染：天空在上、路面在下、四边平直、
  无撕裂翻转；运行时模型实证 `EquidistantCameraModel`（fx=439.18, D=[0.2156,-0.053,...]）。
- rear_short（MEI）无图像流，UI 无法呈现，由 den 单测覆盖（xi≠0 正常、退化、方向正确）。
- PINHOLE 相机无回归；console 无 error；加载/切换瞬间的 Missing camera info 为既有瞬时
  行为（sensorparam 2s 周期到达后自动清除）。
- den 单测 56 个全绿（含新模型与 selectCameraModel 内置表用例）。

## 问题 2：3D 面板切换坐标系视角不切换（复现结论：机制正常）

CDP 复现结论：**坐标系切换链路本身工作正常，属数据/内容特性**。

- 运行时验证：`followTf → followFrameId → fixedFrameId（所选帧的 root=vehicle）→ updatePose`
  全链路生效；`FrameAxes` 与点云渲染对象均按新坐标系正确重投影。
- "视角看起来未切换"归因于：默认布局 3D 面板 Topics 未勾选（无点云/车模，只有网格 + 少量
  markers），且 follow-pose 相机距离约 50m，传感器坐标系间仅数米位移，视觉差异被稀释。
- TF 树只有 `vehicle`（root）+ 18 个静态传感器帧（来自 `/sensorparam` 外参），无动态车体
  位姿（`localizationPoseConverter` 只转 `LocalLocalizeResult`，数据里无此 topic）；
  点云 `source_type="vehicle_coord"` 被 `pointCloudSourceTypeConverter` 固定为
  `vehicle` 帧。因此"切坐标系看镜头视角"在静态数据下区分度低，属预期。
- 设置面板对树外帧已有 `frameNotFound` 提示（`#updateFollowTfError`），"静默回退"路径
  可见原因，无需改代码。

## 关联文档

- [three-dee-camera-frame-view](../three-dee-camera-frame-view/)：使用本 feature 产出的
  `CameraInfo.header.frame_id` 与 `FrameTransforms`，把选中的相机帧变成 3D 第一人称观察视图。
- `docs/features/radar-lidar/`：点云坐标修正与 `calibrationConverter` 外参透传的设计
- `docs/features/timeline/`：`messageTime.ts` / `timePolicy` 时间语义（`getEffectiveEmbeddedTime`
  用 receiveTime 取代 TF 的 header.stamp，本数据无影响，换带业务时间的数据时需警惕）
- `docs/features/three-dee-topic-staleness/`：3D 场景消息时效处理
