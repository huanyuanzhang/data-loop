## Purpose

渲染端内置支持 `EQUIDISTANT`（Kannala-Brandt）与 `MEI`（omnidirectional/xi）两类鱼眼相机模型，
使 `/sensorparam` 经 sensorParamsCameraInfoConverter 生成的 CameraInfo 能在图像面板正确构建
相机模型并完成投影与去畸变，覆盖目前 10 台相机中的 4 台（front/left/right_short、rear_short），
同时明确 3D 面板切换坐标系（display frame）后的视角行为。

## ADDED Requirements

### Requirement: 内置支持 equidistant 相机模型

渲染端 SHALL 内置 `equidistant` distortion model（Kannala-Brandt，畸变系数 D 为 4 个参数）的
相机模型实现，且该实现 SHALL 注册进内置 `CameraModelsMap`，无需第三方扩展即可被
`selectCameraModel` 选中。图像面板对 `distortion_model="equidistant"` 的 CameraInfo
SHALL 成功构建相机模型，不报 `Unrecognized distortion_model`。

#### Scenario: 构建 equidistant 模型成功

- **WHEN** 图像面板收到 `distortion_model="equidistant"` 且 `D.length=4`、fx/fy/cx/cy 合法的 CameraInfo
- **THEN** 面板成功构建模型，不出现 `Unrecognized distortion_model "equidistant"` 错误
- **AND** 后续图像帧按该模型完成投影/去畸变渲染

#### Scenario: stereographic 投影可用

- **WHEN** 用 equidistant 模型投影一个超过针孔视场（>90°）的相机射线
- **THEN** 投影结果落在图像平面内（鱼眼模型应支持宽视场，与 PinholeCameraModel 行为区分）

### Requirement: 内置支持 mei 相机模型

渲染端 SHALL 内置 `mei` distortion model（omnidirectional，xi 参数 + 4 个畸变系数 D）的
相机模型实现，并 SHALL 注册进内置 `CameraModelsMap`。图像面板对 `distortion_model="mei"`
且包含 `xi` 参数的 CameraInfo SHALL 成功构建模型。

#### Scenario: 构建 mei 模型成功

- **WHEN** 图像面板收到 `distortion_model="mei"` 且来自 `camera_intrinsics` 的 MEI 相机
  （含 `xi != 0`）生成的 CameraInfo
- **THEN** 面板成功构建模型，不出现 `Unrecognized distortion_model "mei"` 错误
- **AND** 图像不再叠加 `Missing camera info for topic` 错误

#### Scenario: 参数缺失时优雅降级

- **WHEN** CameraInfo 声明 `mei` 但缺少 `xi` 参数（`xi` 缺失或为 0）
- **THEN** 渲染端 SHALL 按 `plumb_bob`（或等价退化模型）兜底构建，不抛异常

### Requirement: 未知 distortion model 仍明确报错

`selectCameraModel` 对未注册的 distortion model（既不在内置表也不在扩展表）SHALL 保持现状：
回退构建失败并抛出 `Unrecognized distortion_model "<model>"`，不得静默吞掉。

#### Scenario: 未知模型报错

- **WHEN** CameraInfo 的 `distortion_model` 为未注册值（如 `"foo"`）
- **THEN** 图像面板出现 `Unrecognized distortion_model "foo"` 错误提示
- **AND** `Missing camera info for topic` 同时出现（既有行为不变）

### Requirement: 3D 面板切换坐标系后视角切换到目标参考系

3D 面板切换坐标系（display frame / `followTf`）后，渲染 SHALL 以新坐标系为渲染参考系，
相机视点 SHALL 按 `followMode` 规则作用于新参考系；若所选坐标系不在 TF 树中，
面板 SHALL 在设置中明确提示 `frameNotFound`，不得静默保持旧参考系而不提示。

#### Scenario: follow-pose 下切换到传感器坐标系

- **WHEN** 用户在 3D 面板把坐标系从默认帧切换到 TF 树中存在的传感器帧（如
  `front_short_camera`）
- **THEN** 场景对象被重新变换到该坐标系，视图切换为该参考系下的视角

#### Scenario: 坐标系不在 TF 树中

- **WHEN** 用户切换的坐标系不在 TF 树中
- **THEN** 设置面板 SHALL 显示 `frameNotFound` 错误提示
- **AND** 渲染回退到默认坐标系（既有回退行为），用户可见原因而非静默

## 备注

- 3D 坐标系的最终修复范围以 CDP 复现结论为准；若根因属于数据侧静态特性（无动态车体位姿
  TF），本 spec 中的对应场景仅要求"提示明确 + 回退可见"，不属于渲染缺陷。