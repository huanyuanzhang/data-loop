---
status: done
owner: AI
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/renderables/Grids.ts
  - packages/suite-base/src/panels/ThreeDeeRender/gridToolbar.ts
  - packages/suite-base/src/panels/ThreeDeeRender/ThreeDeeRender.tsx
  - packages/suite-base/src/panels/ThreeDeeRender/RendererOverlay.tsx
last_updated: 2026-09-02
---

# Grid 自定义图层

> 用户帮助文档：[grid 使用说明](../../user-guide/business/3d-visualization/common/grid.md)

3D 面板内置的网格参考线图层，提供空间距离参考。含有自定义 `foxglove.Grid` 图层的 3D 面板可从工具栏快速显示或隐藏网格；该快捷开关只作用于自定义 Grid，不会影响 topic 数据网格、占据栅格或其他图层。

> 产品思考见 [design.md](./design.md)

## 架构概览

```
Grids (SceneExtension)
├── GridRenderable (Renderable)
│   ├── RenderableLineList  ← 网格线段
│   └── Label[]             ← 距离标签（沿中心轴）
└── Settings 管理
    ├── size / divisions    ← 网格尺寸与分割数
    ├── showDistanceLabels  ← 是否显示距离标签
    ├── showDistanceCircles ← 是否显示距离圆，数量由 divisions / 2 自动计算
    └── position / rotation ← 网格位姿

ThreeDeeRender
└── gridToolbar
    ├── 从 layers 中筛选 foxglove.Grid
    ├── 任一 Grid 可见 → 工具栏按钮激活
    └── 点击 → 统一更新这些 Grid 的 visible
```

## 子文档路由

| 文档                     | 内容                                                   |
| ------------------------ | ------------------------------------------------------ |
| [design.md](./design.md) | 工具栏快捷开关的范围、聚合语义与兼容性决策             |
| [impl.md](./impl.md)     | 距离标签渲染算法、三角数间隔、主题适配与工具栏实现路径 |

## 设计决策表

| 决策项     | 选择                       | 理由                                           |
| ---------- | -------------------------- | ---------------------------------------------- |
| 标签位置   | 沿中心 X/Y 轴              | 直观测量距离，不遮挡网格边缘                   |
| 标签间隔   | 三角数规律 (1,3,6,10...)   | 近处密、远处疏，类似对数效果                   |
| 中心点     | 不显示数字                 | 避免与坐标轴交叉处视觉干扰                     |
| 标签颜色   | 暗色主题白字、亮色主题黑字 | 自适应主题，保证可读性                         |
| 标签背景   | 无背景（全透明）           | 简洁，纯文字显示                               |
| 距离圆数量 | `floor(divisions / 2)`     | 与网格分割数联动，最外圈与网格边界内切         |
| 距离圆样式 | 网格颜色的低透明度逐点颜色 | 减少圆线对 3D 内容的干扰                       |
| 工具栏范围 | 仅自定义 `foxglove.Grid`   | 精确对应“自定义图层 → 网格”，不影响消息网格    |
| 多网格状态 | 任一可见即激活             | 混合状态下可预测地一键收敛为全部隐藏或全部显示 |

## 工具栏显示与隐藏

- 面板至少有一个自定义 `foxglove.Grid` 时，工具栏显示网格图标；无自定义 Grid 时不显示该图标。
- 任一自定义 Grid 可见时图标为激活态，点击后隐藏全部自定义 Grid；全部隐藏时再次点击则显示全部自定义 Grid。
- 切换仅保存每个目标图层的 `visible`，不会改写尺寸、分割数、颜色、位姿、距离标签或距离圆设置。
- 旧布局即使未写 `visible`，仍按 Grid 的既有默认值“显示”处理，无需迁移。
