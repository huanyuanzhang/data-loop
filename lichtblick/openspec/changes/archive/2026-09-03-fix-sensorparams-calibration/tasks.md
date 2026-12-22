## 1. 前置调研与 CDP 复现

- [x] 1.1 启动 web dev server（`yarn web:serve`，端口 8080），确认可打开 `http://localhost:8080`
- [x] 1.2 用 CDP 打开应用并加载 `/Users/dell12/datas/all.mcap`（8.3GB，120s），复现问题 2：
      3D 面板切换坐标系（display frame）后观察视角是否变化、是否有 `frameNotFound` 提示，
      截图 + console 无新错
- [x] 1.3 依据复现结果收敛问题 2 根因（设计 D4 三类候选之一），若与 specs 中 3D 场景描述
      不符，回改 specs/design 后继续（记录在 change 备注）

**1.3 复现结论**：运行时验证 followTf→followFrameId→fixedFrameId→updatePose 全链路正常
（FrameAxes 与点云对象均按新坐标系重投影，transformTree 19 帧父子关系正确）；
"视角看起来未切换"属于数据/内容特性：默认布局 3D 面板 Topics 未勾选（无点云/车模，
仅网格+少量 markers），且 follow-pose 相机距离约 50m，传感器坐标系间仅数米位移，视觉差异
被稀释。spec 中 3D 场景两条需求（切换后重变换、树外帧提示）均已有实现，无需改代码；日志
`未找到坐标系 vehicle` 仅为 TF 注入前的瞬时状态，注入后自动清除。任务 5 走 5.2 分支。

## 2. 内置 equidistant 相机模型

- [x] 2.1 读 `packages/den/image/` 现状，确认 `ICameraModel` 接口形态与 `CameraModelsMap`
      内置注册位置（先 Read 再写）
- [x] 2.2 实现 `EquidistantCameraModel`（Kannala-Brandt，D=[k1,k2,k3,k4]），实现
      project/distort/undistort，θ 边界与 r≈0 守卫；验证 den 下 `tsc --noEmit` 通过
- [x] 2.3 注册到内置 `CameraModelsMap`（类型可用性：`CameraInfo.distortion_model="equidistant"`
      命中表）；验证 `selectCameraModel` 返回值与单测

## 3. 内置 mei 相机模型

- [x] 3.1 `CameraInfo` 类型（den）增加可选 `xi?: number`；`sensorParamsCameraInfoConverter`
      `toCameraInfo` 透传 `entry.xi`；`normalizeCameraInfo`/`cameraInfosEqual` 透传；
      验证 `tsc --noEmit` 与既有 cameraInfo 相关单测不回归
- [x] 3.2 实现 `MeiCameraModel`（xi + D=[k1,k2,p1,p2]），xi 缺失/为 0 时退化 plumb_bob
      逻辑；覆盖 omni 投影公式与守卫；验证 `tsc --noEmit`
- [x] 3.3 注册 `mei` 到内置 `CameraModelsMap`；单测覆盖正常构建与退化场景

## 4. 相机模型单测

- [x] 4.1 `EquidistantCameraModel` 单测：已知 K/D 投影→反投影误差阈值内、宽视场射线落图、
      无效 D 长度抛错
- [x] 4.2 `MeiCameraModel` 单测：xi≠0 正常投影、xi 缺失/0 退化、反投影一致
- [x] 4.3 `selectCameraModel` 单测：`equidistant`/`mei` 命中内置表、未知模型仍抛
      `Unrecognized distortion_model`（既有用例回归）

注：`packages/den/image` jest 全绿（56 用例）；den/suite/suite-base 三个包
`tsc --noEmit` 通过（suite-base 仅存与本次无关的 test mock 路径预存错误）。
suite-base 本地 jest 因 `src/test/` 基础设施缺失无法运行（预存问题），不回归验证
以 CDP 端到端为准。

## 5. 问题 2 修复（依 1.3 结论）

- [x] 5.1 若根因=followTf 静默回退：`CameraStateSettings.#updateFollowFrameId` 回退时保证
      `frameNotFound` 提示可见（既有 `#updateFollowTfError` 已覆盖则验证生效）；用 CDP 验证
      切到树外帧有提示
- [x] 5.2 若根因=动态 TF 缺失（数据特性）：确认 spec 验收限于"提示明确 + 回退可见"不扩展
      代码；否则实现对应转换器并在 CDP 下验证视角切换
- [x] 5.3 不适用（复现结论非时间戳根因，见 1.3；`getEffectiveEmbeddedTime` 相关逻辑未改动，
      timeline 无回归面）

## 6. 端到端 CDP 验证

- [x] 6.1 图像面板切换到 `front_short_camera`（equidistant）与 `rear_short_camera`（mei）
      的图像 topic：无 `Unrecognized distortion_model` / `Missing camera info`，图像渲染正常
      （截图）
- [x] 6.2 图像面板切换到 PINHOLE 相机：无回归（截图）
- [x] 6.3 3D 面板按 1.3 结论切换坐标系：验证对应验收（视角切换或明确提示），console 无报错
- [x] 6.4 ping 掉 dev server，收尾

**6.x 验证记录**（CDP，localhost:8080 + all.mcap）：
- left_short_camera / front_short_camera（EQUIDISTANT）图像渲染正常，运行时模型实证为
  EquidistantCameraModel（fx=439.18, D=[0.2156,-0.053,0.0048,-0.0002] 与数据一致），图像
  面板像素级验证：天空在上 / 路面在下 / 四边平直 / 无撕裂翻转（修复前为方向倒置 + 锐利斜边）。
- 后置相机（MEI：rear_short_camera）无图像流，UI 无法直接验证，由 den 单测覆盖。
- console 全程无 error/异常；仅加载/切换瞬间的 Missing camera info 与 followTf 报错为
  既有瞬时行为，sensorparam 到达后自动清除。
- 修复过程中定位到并修复了 equidistant 投影方向翻转缺陷（θ>90° 时 z=1 平面映射符号翻转，
  导致图像网格撕裂/倒置），采用"球面方向 + 超视场像素钳制 89° 圆锥"方案。

## 7. 文档同步

- [x] 7.1 更新 `docs/features/sensorparams-calibration/README.md`：status→done、支持矩阵
      （4 类模型 + 4 台相机）、3D 结论、验收标准
- [x] 7.2 更新 `design.md`（相机模型取舍、3D 结论）与 `impl.md`（新模型数据流、xi 约定、
      已知坑增补）
- [x] 7.3 更新 `docs/INDEX.md` 该行状态；运行
      `bash scripts/check-feature-docs.sh sensorparams-calibration` 通过后视为完成