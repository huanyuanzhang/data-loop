# SmoothPolyline — 设计文档

## 解决什么问题

Three.js 的 `Line2`（fat line）通过 GPU 展开 billboard 四边形来渲染有宽度的线。这种方式在拐角处会产生"圆片"伪影 —— 相邻线段的四边形在关节处重叠，线越宽越明显。

`SmoothPolyline` 用 CPU 三角化 + shader AA 的方式替代 Line2，提供：

- 干净的 miter/bevel/round join
- 正确的 butt/round/square cap
- 虚线（smoothstep 抗锯齿）
- 多段渐变（1D 纹理采样）
- 无外部依赖（`three` 作为 peerDependency）

## 为什么不用其他方案

### Line2 (three/examples/jsm/lines)

- 优点：内置、简单
- 缺点：圆片伪影、无渐变、无多 stop 虚线

### MeshLine (spite/three.meshline)

- 优点：圆角 join
- 缺点：仅支持 round join、无 dash 内建、维护不活跃

### GPU instanced lines (regl-gpu-lines)

- 优点：高效、join/cap 完整
- 缺点：依赖 regl、无法直接嵌入 three.js 场景

### pixijs/graphics-smooth (9 顶点 shader 方案)

- 优点：固定 9 顶点、1 drawcall、完美 AA
- 缺点：WebGPU stride 限制需要拆 buffer、实现复杂度高
- 评估：未来可作为优化方向

## 当前方案：CPU 三角化

每段线段 4 个独立顶点（不共享关节），关节处添加填充三角形：

```
Segment A ──quad──▶ Joint fill ──▶ Segment B ──quad──▶ ...
```

**AA 策略**：双距离抗锯齿（`a_SideA` / `a_SideB`），记录每个顶点到两段中心线的有符号距离，片元着色器取 `max(distA, distB)` 做 `fwidth` AA。段体侧边使用随线宽自适应、上限 1 个世界单位的羽化区，避免细线在透视相机拉远后因为固定大羽化区而出现断续采样。与此同时，顶点着色器会在投影后对过细的线做最小屏幕像素宽度兜底，避免远距离退化成近似 dash 的栅格化结果。对大量采样点拼成的平滑曲线，还会跳过微小转角的 join fill，避免每个采样点都留下一个比段体更醒目的 join 亮点。

**Z-fighting 处理**：`depthWrite: false` 配合轻量 `polygonOffset`，优先压制贴地/共面线在远距离视角下的深度闪烁。同深度的重叠线按渲染顺序覆盖（确定性结果）。不同深度用 `zIndex` 控制层级。

## 局限与方向

| 局限                                                 | 影响                                             | 未来方向                                                 |
| ---------------------------------------------------- | ------------------------------------------------ | -------------------------------------------------------- |
| 每段独立四边形，关节处 AA 有轻微不连续               | 宽线可察觉                                       | 迁移到 9 顶点 shader 方案                                |
| Round join 用 12 段扇形，大线宽可能不够平滑          | strokeWidth > 50 时可见                          | 自适应段数 `Math.ceil(hw / 3)`                           |
| 无多段合并（NaN 分隔符）                             | 大量线时 drawcall 多                             | InstancedPolyline                                        |
| 渐变仅沿路径方向                                     | 不支持垂直渐变                                   | 可扩展 `gradientDirection`                               |
| 主体线宽和羽化仍以世界单位为主，仅有最小像素宽度兜底 | 超远距离下不会完全消失，但也不是严格恒定屏幕宽度 | 如需完全恒定屏幕宽度，改为纯 clip-space / billboard 展开 |
