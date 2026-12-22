# @lichtblick/threepro

Three.js 高级渲染组件库 — 提供 three.js 原生缺失的高级 2D/3D 渲染原语。

## 这是什么

`@lichtblick/threepro` 是一组独立的 Three.js 渲染组件，解决 `three.js` 内置功能不足的问题。每个组件：

- **零框架依赖** — 仅依赖 `three`（peerDependency），可在任何 three.js 项目中使用
- **TypeScript** — 完整类型定义
- **GPU 友好** — 自定义 ShaderMaterial，fwidth 抗锯齿
- **可组合** — 继承 `THREE.Group`，直接 `scene.add()` 即可

## 组件列表

| 组件 | 说明 | 状态 |
|------|------|------|
| **SmoothPolyline** | 有宽折线：miter/bevel/round join、butt/round/square cap、虚线、多段渐变 | Done |
| InstancedPolyline | 大量相似折线的实例化渲染 | Planned |
| SmoothPolygon | 闭合多边形（earcut 三角化 + 描边） | Planned |
| ArrowLine | 带箭头的有向线段 | Planned |

## 快速开始

```ts
import * as THREE from "three";
import { SmoothPolyline } from "@lichtblick/threepro";

const scene = new THREE.Scene();

const line = new SmoothPolyline({
  points: [[0, 0], [100, 50], [200, 0]],
  stroke: "#FF6B35",
  strokeWidth: 4,
  lineJoin: "round",
  lineCap: "round",
});

scene.add(line);

// 更新点
line.setPoints([[0, 0], [150, 80], [300, 0]]);

// 动态设置虚线
line.setDash([10, 5], 0);

// 设置多段渐变
line.setGradient([
  { offset: 0, color: "#FF0000" },
  { offset: 150, color: "#00FF00" },
  { offset: 300, color: "#0000FF" },
]);

// 清理 GPU 资源
line.dispose();
```

## SmoothPolyline API

### Config

```ts
interface SmoothPolylineConfig {
  points: [number, number][];     // 折线顶点
  stroke?: string;                // 颜色（hex / rgb），有 gradient 时作为 fallback
  strokeWidth?: number;           // 线宽（默认 1）
  strokeOpacity?: number;         // 描边透明度（默认 1）
  opacity?: number;               // 整体透明度（默认 1）
  zIndex?: number;                // 深度排序（默认 0）
  lineCap?: LineCap;              // 端点样式：'butt' | 'round' | 'square'
  lineJoin?: LineJoin;            // 关节样式：'miter' | 'round' | 'bevel'
  strokeMiterlimit?: number;      // miter 降级阈值（默认 4）
  dashArray?: number[];           // 虚线 [dashLen, gapLen]
  dashOffset?: number;            // 虚线偏移
  gradient?: GradientStop[];      // 多段渐变 stops
}
```

### Methods

| 方法 | 说明 |
|------|------|
| `setPoints(points)` | 更新顶点，重建几何 |
| `setStroke(color)` | 更新颜色 |
| `setDash(dashArray, dashOffset?)` | 更新虚线模式 |
| `setGradient(stops \| null)` | 设置/清除渐变 |
| `getBounds()` | 返回 THREE.Box3 包围盒 |
| `containsPoint(x, y)` | 点击测试 |
| `dispose()` | 释放 GPU 资源 |

## 更多示例

### 闭合三角形（首尾相连）

```ts
const triangle = new SmoothPolyline({
  points: [[100, 30], [40, 170], [160, 170], [100, 30]],  // 首尾同一点
  stroke: "#E67E22",
  strokeWidth: 16,
  lineJoin: "round",
});
```

### 粗线 + 细线对比

```ts
const thick = new SmoothPolyline({
  points: [[0, 0], [200, 0], [200, 100]],
  stroke: "#E74C3C",
  strokeWidth: 40,       // 40px 粗线
  lineJoin: "round",
});

const thin = new SmoothPolyline({
  points: [[250, 0], [450, 0], [450, 100]],
  stroke: "#3498DB",
  strokeWidth: 2,        // 2px 细线
  lineJoin: "round",
});
```

### 锯齿路径 + 5 段彩虹渐变

```ts
const rainbow = new SmoothPolyline({
  points: [[0, 100], [100, 0], [200, 100], [300, 0], [400, 100]],
  strokeWidth: 16,
  lineJoin: "round",
  lineCap: "round",
  gradient: [
    { offset: 0, color: "#E74C3C" },
    { offset: 150, color: "#F1C40F" },
    { offset: 300, color: "#2ECC71" },
    { offset: 450, color: "#3498DB" },
    { offset: 600, color: "#9B59B6" },
  ],
});
```

### 动态更新

```ts
// 运行时切换虚线
line.setDash([20, 10]);

// 运行时设置渐变
line.setGradient([
  { offset: 0, color: "#FF0000" },
  { offset: 200, color: "#0000FF" },
]);

// 运行时更新路径
line.setPoints([[0, 0], [50, 80], [100, 0]]);

// 清除渐变和虚线
line.setDash([]);
line.setGradient(null);
```

## Storybook

项目内置 Storybook 演示，运行：

```bash
yarn storybook
```

导航到 `threepro/SmoothPolyline` 查看 Join Types / Cap Types / Dashed / Gradient / Z-Fight 等交互演示。

## 文档

详细的设计决策和实现文档见 [`docs/features/threepro/`](../../docs/features/threepro/)。

## 开发

```bash
# 安装依赖
yarn install

# 类型检查
cd packages/threepro && npx tsc --noEmit

# Storybook 预览
yarn storybook
```
