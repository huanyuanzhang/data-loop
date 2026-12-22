---
status: done
owner: dw
source_paths:
  - packages/threepro/src/SmoothPolyline.ts
  - packages/threepro/src/index.ts
last_updated: 2026-07-22
---

# threepro — Three.js 高级渲染组件库

> 产品思考见 [design.md](./design.md)，技术实现见 [impl-smooth-polyline.md](./impl-smooth-polyline.md)

## 架构概览

```
packages/threepro/
├── src/
│   ├── index.ts                    ← 对外 API 导出
│   ├── SmoothPolyline.ts           ← 有宽折线（join/cap/dash/gradient）
│   └── SmoothPolyline.stories.tsx  ← Storybook 演示
```

## 组件清单

| 组件                                        | 说明                                                                                                                         | 文档                    |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| [SmoothPolyline](./impl-smooth-polyline.md) | CPU 三角化有宽折线，支持 miter/bevel/round join、butt/round/square cap、虚线、多段渐变，并复用容量型 geometry 与构建 scratch | impl-smooth-polyline.md |

## 设计决策

| 决策     | 选型                                     | 理由                                             |
| -------- | ---------------------------------------- | ------------------------------------------------ |
| 基类     | `THREE.Group`                            | 零框架依赖，任何 three.js 项目可直接使用         |
| 线渲染   | CPU 三角化 + clip-space 扩宽 + fwidth AA | 支持 world/screen 两种线宽语义，join/cap 干净    |
| 渐变     | 1D DataTexture                           | 支持任意数量 stop，shader 采样高效               |
| 虚线     | smoothstep + fwidth                      | 避免 antialias(0) NaN 问题                       |
| 颜色解析 | 内联 hex/rgb 解析                        | 零外部依赖                                       |
| 坐标     | 3D (vec3)                                | 支持 `[x,y]` 和 `[x,y,z]` 输入，z 缺失自动补 0   |
| 法线     | `cross(dir, worldUp)`                    | 3D ribbon 展开，worldUp=(0,0,1)，平行时回退      |
| 颜色空间 | `setStrokeColorLinear()`                 | 直接在线性空间设置颜色，适应 SRGBColorSpace 管线 |

## 使用方式

```ts
import { SmoothPolyline } from "@lichtblick/threepro";

// 2D 折线（z 自动补 0）
const line2d = new SmoothPolyline({
  points: [
    [0, 0],
    [100, 50],
    [200, 0],
  ],
  stroke: "#FF6B35",
  strokeWidth: 4,
  lineJoin: "round",
  lineCap: "round",
  dashArray: [10, 5],
  gradient: [
    { offset: 0, color: "#FF0000" },
    { offset: 200, color: "#0000FF" },
  ],
});
scene.add(line2d);

// 3D 折线
const line3d = new SmoothPolyline({
  points: [
    [0, 0, 0],
    [100, 50, 10],
    [200, 0, 20],
  ],
  stroke: "#3498DB",
  strokeWidth: 2,
});
scene.add(line3d);

// 屏幕像素宽度折线（适合车道线/标注线）
const laneLine = new SmoothPolyline({
  points: [
    [0, 0, 0],
    [10, 2, 0],
    [20, 3, 0],
  ],
  stroke: "#00d4c7",
  strokeWidth: 3,
  widthMode: "screen",
});
scene.add(laneLine);

// 世界宽度线也可以加一个最小像素兜底
line3d.setMinPixelWidth(1.5);

// 直接设置线性空间颜色（用于 3D 场景管线）
line3d.setStrokeColorLinear(0.05, 0.32, 0.71, 1.0);

line3d.dispose(); // 清理 GPU 资源
```

## 后续规划

- InstancedPolyline — 大量相似折线的实例化渲染
- SmoothPolygon — 闭合多边形（earcut 三角化 + 描边）
- ArrowLine — 带箭头的有向线段
