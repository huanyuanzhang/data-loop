---
status: done
owner: TBD
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Images.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Images/ImageRenderable.ts
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Images/planeProjection.ts
  - packages/suite-base/src/i18n/en/threeDee.ts
  - packages/suite-base/src/i18n/zh-CN/threeDee.ts
  - scripts/check-image-plane-projection.mjs
last_updated: 2026-10-13
---

# 3D 图像平面投影

> 产品思考见 [design.md](design.md)；技术实现见 [impl.md](impl.md)。
> 用户帮助：[图像平面投影](../../user-guide/business/3d-visualization/data-interface/image-plane-projection.md)。

## 架构

```text
3D 图像 topic → Images → 解码纹理 + 已显示图像的时间
CameraInfo → Images 标定缓存 → selectCameraModel → 像素射线
TF → TransformTree → 图像时刻 camera → projection frame
                     ↓
           ImageRenderable：射线与 Z=height 平面求交 → 纹理网格
```

## 设计决策

| 决策 | 原因 |
| --- | --- |
| 扩展 3D 内部 Images 模块 | 已有图像解码、CameraInfo 关联和图元生命周期；不新增插件或合成 topic |
| 默认保留原有投影模式 | 旧布局兼容，新增模式由用户在图像 topic 下启用 |
| 平面由 frame + height 定义 | frame 的 XY 平面可代表地面，也允许 vehicle 原点高于地面 |
| TF 使用实际显示图像的有效事件时间 | 异步解码不得让旧纹理套用新图像的外参 |
| startFrame 关联标定与 TF | 在消息队列处理完后形成完整场景，消除回调顺序依赖 |
| 裁除无效三角形 | 避免地平线、背向射线和超远交点导致网格撕裂 |

## 子文档

| 文档 | 内容 |
| --- | --- |
| [design.md](design.md) | 用途、操作与限制 |
| [impl.md](impl.md) | 数据契约、几何、时间与清理 |
