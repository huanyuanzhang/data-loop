---
status: done
owner: TBD
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/IRenderer.ts
  - packages/suite-base/src/panels/ThreeDeeRender/Renderer.ts
  - packages/suite-base/src/panels/ThreeDeeRender/ThreeDeeRender.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/ViewHelperOverlay.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/CameraStateSettings.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Cameras.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/ViewHelper.ts
  - packages/suite-base/src/i18n/en/threeDee.ts
  - packages/suite-base/src/i18n/zh-CN/threeDee.ts
last_updated: 2026-09-03
---

# 3D 传感器帧视图

> 用户帮助文档：[three-dee-camera-frame-view 使用说明](../../user-guide/business/3d-visualization/data-interface/camera-display.md)

> 产品思考见 [design.md](design.md)；技术实现见 [impl.md](impl.md)。

3D 面板的“坐标系”选择仍然负责场景重投影；当所选帧是 TF 树中的传感器子帧时，面板会自动将观察相机放到该帧局部原点并继承其姿态。存在有效 `CameraInfo` 的相机沿传感器前向轴观察；无 CameraInfo 的环状 LiDAR/Radar 在原点上方中心俯视。这样切换传感器帧不再只是改变参考系。

## 数据流

```text
CameraInfo / CameraCalibration + TF 子帧
  -> Cameras（无论图层是否可见都建立 frame_id 索引）
  -> Renderer.cameraInfoByFrameId
  -> CameraStateSettings.followTf
      -> cameraViewMode = camera-frame（传感器帧视图）
      -> 相机原点 + 前向轴，或原点上方中心俯视
  -> ThreeDeeRender 按所选帧重投影并渲染
```

## 设计决策

| 决策                                           | 说明                                                                                                |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 只按 `CameraInfo.header.frame_id` 识别相机方向 | 不依赖 topic 名称或 `front_*` 等命名猜测，兼容自定义相机帧                                          |
| 使用光学轴而非车体轴                           | CameraInfo 帧 `+Z` 前向、`-Y` 向上、`+X` 向右；标定在 3D 中不依赖图层可见性订阅                     |
| 传感器子帧默认自动进入帧视图                   | 相机前向，环状传感器中心俯视，作为进入后的初始构图；OrbitControls 保持可用，便于继续检查周边内容    |
| 保留 `orbit` 手动模式                          | 根帧、旧 layout 和用户明确选择的环视模式不改变原有操作习惯                                          |
| 内参只用于 FOV                                 | 图像畸变和鱼眼网格仍由图像/相机模型负责；3D 视图不复制完整投影实现                                  |
| 无标定时安全回退                               | 没有 `CameraInfo` 的传感器子帧使用中心俯视；帧不在 TF 树中时保持环视并显示已有 `frameNotFound` 错误 |

## 子文档路由

| 文档                   | 内容                                 |
| ---------------------- | ------------------------------------ |
| [design.md](design.md) | 用户问题、交互语义、边界与后续方向   |
| [impl.md](impl.md)     | 状态流转、相机数学、兼容性与验证记录 |

相关标定数据供给见 [sensorparams-calibration](../sensorparams-calibration/)。
