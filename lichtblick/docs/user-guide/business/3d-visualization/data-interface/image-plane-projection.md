---
title: 图像平面投影
sidebar_topic: Image / CompressedImage / CompressedVideo
order: 4
feature_id: three-dee-image-plane-projection
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Images.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Images/ImageRenderable.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Images/planeProjection.ts
last_updated: 2026-10-10
ai:
  capabilities:
    - topic.list
    - topic.schema
    - panel.settings.set
---

# 图像平面投影

## 功能是什么

在 3D 面板中把相机画面投影到指定平面，用于将路面纹理与点云、车道线或地图叠加检查。
这是图像 topic 的显示模式：投影目标是选定坐标系的 XY 平面，也可以通过高度调整到真实地面。
它支持现有相机模型，包括针孔、Equidistant 鱼眼和 Mei 模型。

> 截图占位：3D 面板的图像 topic 设置选择“平面投影”，路面纹理与车道线/点云叠加。
> 本轮未进行浏览器截图验收，此处不使用默认图像模式截图代替平面投影效果。

## 入口与按钮位置

1. 打开 **3D 面板 → 设置 → Topics**，启用需要投影的图像 topic。
2. 在该 topic 下选择对应的 **相机标定**（CameraInfo），例如 `.../camera_info`。
3. 将 **渲染模式** 改为 **平面投影**。
4. 选择 **投影坐标系**，例如代表地面的 frame 或 `vehicle`。
5. 设置 **平面高度（米）**：默认 `0`；如果 `vehicle` 原点在地面上方 1 米，且 Z 轴向上，
   真实地面的高度应填写 `-1`。
6. 按需填写 **最大投影距离（米）**，最小 `1` 米。留空使用自动夹角限制，剔除与平面夹角
   小于 1° 的视线；增大距离可显示更远的路面。

“默认”模式仍显示相机前方的图像曲面/平面，使用距离和平面投影因子；“平面投影”模式显示
投影坐标系、高度和最大距离。颜色设置可以调整图像的颜色及透明度。
图像图层默认关闭，开启图像不要求同时开启 CameraInfo 的视锥图层。

## 展示逻辑与“为什么看不到”排查

每个像素按相机标定恢复空间视线，再按该图像的时间查询相机到投影坐标系的 TF，求视线与
目标平面的交点，将图像纹理绘制到这些交点形成的网格上。天空、背向平面的区域以及超过限制
距离的区域不显示。地面上的内容可与 3D 图元对齐；车辆、行人、路侧设施等高于平面的内容会
出现拉伸，这是平面假设带来的结果。

| 现象 | 检查方式 |
| --- | --- |
| 图像完全不显示 | 确认图像 topic 可见、编码能解码，并检查 topic 下的错误提示 |
| 提示没有 CameraInfo | 选择对应标定；SensorParams 数据选择派生的 `.../camera_info`，参见 [标定处理](./sensorparams) |
| 提示请选择投影坐标系 | 在图像 topic 下选择目标 frame；仅切换 3D 的观察坐标系不等于设置投影平面 |
| 提示找不到坐标变换 | 相机的 CameraInfo frame、投影 frame 和 Fixed frame 必须连通，且图像时刻存在 TF |
| 提示无视线与平面相交 | 检查相机光学轴方向、平面高度，或适当增大最大投影距离 |
| 路面错位或比例不对 | 检查内参、畸变模型、外参、光学 frame 轴向以及地面高度，勿把车体轴直接当成相机光学轴 |
| 远处路面被裁掉 | 增大最大投影距离；留空时视线与平面的最小夹角为 1° |
| 车辆或行人变形 | 平面投影将所有内容假设为同一平面，不能恢复离地物体的深度 |
| seek 后暂时消失 | 旧图像和标定缓存被清理，等待回放重新交付图像、标定及可用 TF |

## 技术备注

- 支持 ROS Image/CompressedImage，以及 Foxglove RawImage/CompressedImage/CompressedVideo；
  视频可用性依赖原有解码后端，本功能不会新增编码支持。
- 相机 frame 采用光学约定：+X 向右、+Y 向下、+Z 向前。
- 投影平面在目标 frame 中满足 `Z=平面高度`；最大距离是从相机光学中心到交点的直线距离。
- 投影使用实际显示的解码图像时间，避免解码延迟导致图像与动态 TF 错位；标定按最新已交付
  配置复用，不要求与图像逐帧同时间戳。
- 网格采用 100×100 单元；裁剪边缘可能呈现一个网格单元大小的离散边界。坡面和多相机拼接
  不在本功能范围内。
- 独立 Image 面板以及 CameraInfo 视锥图层的操作见 [摄像头显示方式](./camera-display)。
- 开发说明与数据契约见 [功能 README](../../../../features/three-dee-image-plane-projection/README.md)。
