## Why

`/sensorparam`（`calibration_msgs.msg.TransForms`）转换出的 `sensor_msgs/CameraInfo` 里存在
`EQUIDISTANT`（前/左/右短焦相机）与 `MEI`（后短焦相机，xi≠0）两种模型，渲染端只有
`PinholeCameraModel`（`plumb_bob` / `rational_polynomial`），导致图像面板切换到这些相机时
报 `Unrecognized distortion_model "equidistant"/"mei"` 与 `Missing camera info for topic`。
同时 3D 面板切换坐标系（display frame）的视角行为不符合预期，需先复现确认根因并修复。
此问题影响 demo 数据（all.mcap）中 4/10 台相机的标定可用性与 3D 视图的坐标系切换体验。

## What Changes

- 新增内置 `equidistant`（Kannala-Brandt，4 参 D）相机模型实现，注册进 `CameraModelsMap`，
  支持去畸变/投影，覆盖 `front_short/left_short/right_short_camera`。
- 新增内置 `mei`（omnidirectional / xi + 4 参 D）相机模型实现，注册进 `CameraModelsMap`，
  覆盖 `rear_short_camera`。
- 确认渲染端按 `selectCameraModel` 扩展机制优先使用模型表，未命中再回退
  `PinholeCameraModel` 的行为保持不变（未知模型仍抛错，由扩展/内置表承载新模型）。
- 用 CDP 复现 3D 面板切换坐标系视角不切换的问题，确认根因后修复（候选：`followTf`
  静默回退、无动态车体位姿 TF、时间戳替换，需以复现结果收敛）。
- 更新 `docs/features/sensorparams-calibration/` 三件套与 `docs/INDEX.md`。

## Capabilities

### New Capabilities

- `sensor-calibration-models`: 渲染端对 `sensor_msgs/CameraInfo` 的 `distortion_model`
  支持集合扩为 `plumb_bob` / `rational_polynomial` / `equidistant` / `mei`，图像面板对这
  四类相机的 calibration 均能构建模型并正确投影/去畸变。

### Modified Capabilities

<!-- 暂无可修改的既有 capability（openspec/specs 下仅 openspec-workflow） -->

## Impact

- `packages/den/image/`：新增 `EquidistantCameraModel.ts`、`MeiCameraModel.ts`（或按模型族
  组织），接入 `CameraModelsMap`（`den/image/types.ts`）。
- `packages/den/image/selectCameraModel.ts`：回退逻辑不变，但需核对模型表查找顺序。
- `sensorParamsCameraInfoConverter.ts`：无需改动（`equidistant`/`mei` 已生成），后续由
  模型表消费。
- 3D 坐标系切换：涉及 `panels/ThreeDeeRender/Renderer.ts`、`CameraStateSettings.ts`、
  `util/messageTime.ts`（视复现结论）。
- 测试：`packages/den/image/` 新增模型单测（投影/去畸变/边界），必要时
  `PinholeCameraModel.test` 回归。
- 无新增第三方依赖（Kannala-Brandt / omni 模型用现有数学库实现）。

## Documentation Target

- 更新 `docs/features/sensorparams-calibration/`（已存在，known-issue）：
  - `README.md`：状态从 known-issue 转 done、展开修复后的支持矩阵、验收标准；
  - `design.md`：记录相机模型取舍（内置 vs 降级）、3D 坐标系结论；
  - `impl.md`：新增模型的数据流/接口约定/已知坑更新；
- 更新 `docs/INDEX.md` 表格行状态；
- 归档前运行 `bash scripts/check-feature-docs.sh sensorparams-calibration`。