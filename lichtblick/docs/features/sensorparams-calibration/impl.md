# SensorParams 标定链路：实现细节与已知坑

> 产品思考见 [README.md](README.md)

## 数据流

3D 图像 topic 还可以消费同一套内外参进行 [图像平面投影](../three-dee-image-plane-projection/README.md)：
`Images` 在渲染帧开始时关联最新已交付 CameraInfo，并在已显示图像的时间查询 TF；
鱼眼地面投影使用 `projectPixelTo3dRay`，不使用 z=1 平面的边缘钳制结果。

```
/sensorparam (calibration_msgs.msg.TransForms)
  ├─ sensorParamsCameraInfoConverter ─→ sensor_msgs/CameraInfo      → ImageMode 订阅
  │     （camera_intrinsics[] → CameraInfo，P 矩阵拼装，xi 透传）
  └─ calibrationConverter ───────────→ foxglove.FrameTransforms     → Renderer.#handleFrameTransforms → TF 树
        （transforms[] → FrameTransform，parent=header.common_frame_id ?? "vehicle"）
```

- 转换器注册：`messageConverters/builtinConverters.ts`，经
  `ExtensionCatalogProvider mockMessageConverters` 本地加载（`App.tsx:101` / `StudioApp.tsx:73`）。
- ImageMode calibration 订阅：schema 级 `ALL_SUPPORTED_CALIBRATION_SCHEMAS`
  （`constants.ts:85-88`），`shouldSubscribe` 要求 `calibrationTopic === topic`
  （`ImageMode.ts:700-701`）；`getSensorParamsSubscriptions` 拉取 sensorparams
  （`MessagePipeline/index.tsx:121`）。
- 3D TF 树订阅：`foxglove.FrameTransforms` → `Renderer.ts:772` → `#handleFrameTransforms` → `#addFrameTransform`。

## CameraInfo 生成约定（sensorParamsCameraInfoConverter）

- `fx/fy/cx/cy` 取自 `camera_intrinsics`；`K = [fx,0,cx, 0,fy,cy, 0,0,1]`；
  `P = [fx,0,cx,0, 0,fy,cy,0, 0,0,1,0]`；`D = distortion[]` 原样（EQUIDISTANT / MEI 为 4 参）。
- 模型名映射（`toDistortionModel`）：`PINHOLE`→ D>5 ? `rational_polynomial` : `plumb_bob`；
  `EQUIDISTANT`→`equidistant`；`MEI`→ xi≠0 ? `mei` : `plumb_bob`；默认原样小写。
- `xi` 透传：`entry.xi` → CameraInfoMessage.xi → normalizeCameraInfo → 模型构造
  （`CameraInfo` 类型新增可选 `xi?: number`，suite 与 suite-base/ros.ts 两处）。

## 相机模型实现

### PinholeCameraModel（既有）

支持 `plumb_bob`（D 前 5）与 `rational_polynomial`（D 8 参）；只读 P 矩阵
（fx=P[0], fy=P[5], cx=P[2], cy=P[6]），D 补齐 8 元；`undistortNormalized` 固定点迭代去畸变。

### EquidistantCameraModel（新增，`den/image/EquidistantCameraModel.ts`）

Kannala-Brandt（OpenCV fisheye 一致）：θd = θ(1 + k1θ² + k2θ⁴ + k3θ⁶ + k4θ⁸)。

- 反投影：等距模型下归一化畸变半径 rD = θd，牛顿迭代解 θ；越界（多项式无解）时回退 θd 近似。
- `projectPixelTo3dRay`：球面方向 (sinθ·cosφ, sinθ·sinφ, cosθ)——**θ>90° 不翻转**。
- `projectPixelTo3dPlane`：z=1 平面点；θ>89° 像素钳制到 89° 圆锥边缘（有界、连续、矩形显示）。
- 校验：model 必须为 `equidistant`；D.length ∈ {0,4}，否则抛错；fx/fy≠0、P 12 元、K/R 可选。

### MeiCameraModel（新增，`den/image/MeiCameraModel.ts`）

Unified omnidirectional（C. Mei）：dir = (u·z, v·z, z−xi)，z = (xi+√(1+(1−xi²)r²))/(r²+1)。

- 去畸变：D=[k1,k2,p1,p2] 按 plumb-bob 迭代。
- **xi 缺失/为 0 → 退化为 PinholeCameraModel**（构造时直接委托，行为与 plumb_bob 一致）。
- 校验同 Equidistant（model=`mei`，D.length ∈ {0,4}）。

### selectCameraModel（内置注册点）

`den/image/selectCameraModel.ts`：扩展 `cameraModels` → 内置表（equidistant/mei）→
`PinholeCameraModel` 回退。**扩展注册覆盖内置；未知模型仍抛 `Unrecognized distortion_model`**。

## 已知坑

1. **鱼眼 z=1 平面映射 >90° 会符号翻转**（早期实现导致图像撕裂/倒置）——必须用球面方向 +
   超视场钳制；新增鱼眼模型时务必复测该路径。
2. **`toDistortionModel` 生成与消费必须成对**：EQUIDISTANT/MEI 曾经"只生成不消费"导致必现
   报错；新增模型名需同时注册消费端（内置表或扩展）。
3. **报错叠挂**：`ImageMode` 模型构建失败把 `#cameraModel` 置 undefined，同帧
   `#updateViewAndRenderables` 再补挂 `Missing camera info`；同一 path
   （`["imageMode","calibrationTopic"]`）被 `\n` 合并，排查时是"一条组合报错"。
4. **切换 topic 的短暂报错**：calibrationTopic 变化时清空 cameraInfo，依赖 `/sensorparam`
   下一个 2 s 周期重新生成——刚切换后必有短暂 `Missing camera info`，属设计行为。
5. **TF 时间戳被替换**：`getEffectiveEmbeddedTime`（`util/messageTime.ts:36-68`）无 timeInfo
   或帧头时间距 receiveTime 超容差（未来 0.5 s / 陈旧 5 s）时用 `event.receiveTime` 取代
   TF 的 `header.stamp`（`Renderer.ts:1239,1258`）。本数据 `timestamp_sec=0` 无影响；
   换带业务时间的数据后会让 TF 时刻错位。
6. **`followTf` 静默回退**：`CameraStateSettings.ts:439-454` 中树外帧回退
   `getDefaultFollowFrameId()`（REP-105 → 子树最大 root），但设置面板同时显示
   `frameNotFound` 错误（`#updateFollowTfError`），回退路径可见。
7. **3D 坐标系与观察视角分离**：`followTf` 仍负责场景重投影；
   `three-dee-camera-frame-view` 通过 `CameraInfo.header.frame_id` 为已标定相机帧提供第一人称
   观察，并为无 CameraInfo 的传感器子帧提供中心俯视。静态数据仍不会产生动态车辆运动。

## 测试

`packages/den/image`（jest，56 用例全绿）：

- `EquidistantCameraModel.test.ts`：构建/校验、宽视场（80°）往返、round-trip 精度、单位射线；
- `MeiCameraModel.test.ts`：xi 退化与 Pinhole 一致性、xi>0 方向正确、单位射线与 z=1 平面点；
- `selectCameraModel.test.ts`：equidistant/mei 命中内置、扩展优先、未知模型抛错。

## 排查复现方法（CDP 验证要点）

`yarn web:serve`（8080）+ 本地 Range 静态服务器提供 all.mcap（需 `Accept-Ranges: bytes`，
python http.server 不支持 206；用 Node 实现）；验证图像面板直接看渲染画面与 3D 面板日志：
`[imageMode > calibrationTopic]` 路径错误在 sensorparam 到达后自动清除。
