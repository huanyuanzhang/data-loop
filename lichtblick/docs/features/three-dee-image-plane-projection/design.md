# 图像平面投影设计

> 技术实现见 [README.md](README.md)。

## 目标与入口

将相机画面里的路面映射到 3D 地面，便于与点云、车道线及地图比对。入口为
3D 面板 → Topics → 图像 topic → 渲染模式 → 平面投影。
目标坐标系的 XY 平面为默认平面，高度允许调整，单位为米。
最大投影距离可选；留空按视线与平面的最小夹角 1° 裁剪。

## 兼容与范围

默认模式继续使用相机前方的曲面/平面、距离及平面投影因子。
独立 Image 面板与 CameraInfo 视锥显示不增加地面投影入口。
图像 topic 的可见性、颜色及透明度沿用原设置，默认不启用新的图像图层。
无需新的依赖，Web/Electron 共享渲染实现，编码支持沿用现有解码器。

## 限制

- 假设投影区域是一个平面；车辆、行人、坡度变化等不在该平面上的内容会变形。
- 相机光学 frame 必须满足 +X 右、+Y 下、+Z 前，并有准确内外参。
- plane height 是目标 frame 中的 Z 值，vehicle 原点不在地面时需调整高度或选择地面 frame。
- 不融合多相机，不生成深度或重建真实 3D。
- 图像网格为 100×100 单元，裁剪边缘存在至多一个网格单元的离散边界。
- 不匹配高频变化的动态内参；标定作为配置使用最新已交付快照。

## 调研依据

- [Foxglove 官方平面投影](https://docs.foxglove.dev/docs/visualization/panels/3d#plane-projection)：目标 frame 的 XY 平面、TF 连通、可选距离限制。
- [CameraCalibration](https://docs.foxglove.dev/docs/sdk/schemas/camera-calibration)：相机光学坐标约定与内参。
- 本项目 Images、ImageRenderable、TransformTree 与现有 Equidistant/Mei 相机模型：复用
  `projectPixelTo3dRay`，避免鱼眼 z=1 平面钳制影响地面交点。
