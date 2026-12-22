# SmoothPolyline — 实现文档

## 关键数据流

```
Config (points, stroke, join, cap, dash, gradient)
  │
  ▼
buildGeometry()
  ├─ 计算每段 direction / normal / cumLen
  ├─ 每段生成 4 顶点四边形 (a_Position, a_Center, a_SideA, a_SideB, a_Travel)
  ├─ emitJoin() ── 关节填充三角形 (miter/bevel/round)
  ├─ emitRoundCap() ── 端点半圆扇形
  └─ bakeGradientTexture() ── 256px 1D DataTexture
  │
  ▼
ShaderMaterial
  ├─ widthMode="world"  → 直接使用 world-space ribbon 顶点
  └─ widthMode="screen" → 用 a_Center/a_Position 的投影方向在 clip-space 里重设像素宽度
  │
  ▼
BufferGeometry + ShaderMaterial → THREE.Mesh → scene.add()
```

## 顶点属性

| Attribute    | 类型  | 说明                                                |
| ------------ | ----- | --------------------------------------------------- |
| `a_Position` | vec3  | 展开后的 3D 位置（world-space ribbon 顶点）         |
| `a_Center`   | vec3  | 顶点对应的局部中心点（screen-space 模式的投影基准） |
| `a_SideA`    | float | 到段 A 中心线的有符号距离                           |
| `a_SideB`    | float | 到段 B 中心线的有符号距离                           |
| `a_Travel`   | float | 沿路径的累计长度（用于虚线和渐变）                  |

段体顶点：`a_SideA = a_SideB = ±(hw + aaPad)`
关节填充顶点：`a_SideA = a_SideB = 0`（全不透明）

### 3D 扩展

`a_Position` 从 vec2 升级为 vec3，支持 3D 折线。侧向法线通过 `cross(segmentDir, worldUp)` 计算，ribbon 沿法线方向展开。当线段平行于 worldUp (0,0,1) 时回退到 `cross(segmentDir, worldRight)`。

- 累计长度使用 3D 欧氏距离
- `lineIntersect`/`sd` 函数扩展到 3D 向量
- 输入兼容 `[x, y]` 和 `[x, y, z]`，缺少 z 时自动补 0
- 新增 `setStrokeColorLinear()` 直接接收线性空间 RGBA，避免 sRGB 双转换

### 宽度模式

`SmoothPolyline` 现在支持两种线宽语义：

- `widthMode="world"`：`strokeWidth` 解释为世界单位，适合导航线、通道线、真实宽度轨迹
- `widthMode="screen"`：`strokeWidth` 解释为屏幕像素，适合车道线、标注线、远距离也要稳定可读的 overlay

另外，`world` 模式可以配合 `minPixelWidth` 使用：只在投影宽度已经细到亚像素时，在 clip-space 里给一个最小像素覆盖宽度，不改变近处的真实宽度语义。

`screen` 模式不会重新生成另一套 join/cap 几何，而是复用 CPU 三角化出来的轮廓方向，在顶点着色器里把展开顶点重新投影到固定像素宽度：

```glsl
vec2 deltaPx = (expandedNdc - centerNdc) * 0.5 * u_Resolution;
vec2 targetDeltaNdc = normalize(deltaPx) * (2.0 * targetHalfWidthPx / u_Resolution);
finalClip.xy = (centerNdc + targetDeltaNdc) * centerClip.w;
finalClip.zw = centerClip.zw;
```

这样做的关键点是：

- join/cap 轮廓仍由 CPU 端控制，避免纯 `Line2` 风格实现的圆片/拼接伪影
- 深度仍以中心线 `centerClip.zw` 为准，不让巨大 world offset 污染深度
- 只切换 shader 的宽度解释方式，不需要在 `RenderableLines` 侧维护两套 primitive

`world + minPixelWidth` 的 floor 逻辑是：

```glsl
float minExpandedHalfWidthPx = 0.5 * u_MinPixelWidth + 1.0;
if (deltaLen < minExpandedHalfWidthPx) {
  vec2 targetDeltaNdc = (deltaPx / deltaLen) * (2.0 * minExpandedHalfWidthPx / u_Resolution);
  finalClip.xy = (centerNdc + targetDeltaNdc) * centerClip.w;
}
```

### AA 外扩

片元边缘抗锯齿仍然使用 coverage AA：

```glsl
float dist = max(abs(v_SideA) - hw, abs(v_SideB) - hw);
float alpha = clamp(dist / -fwidth(dist), 0.0, 1.0);
```

`screen` 模式里 `v_SideA/B` 的数值语义变成像素距离；`world` 模式里仍然是世界单位距离。同一套 fragment shader 可以复用。

## Join 几何

### Miter join

计算两段偏移线的交点（`lineIntersect`），若 miter 距离超过 `strokeMiterlimit * hw` 则降级为 bevel。

```
offset line A: P + nA * hw, 方向 dA
offset line B: P + nB * hw, 方向 dB
miter point = lineIntersect(offsetA, dA, offsetB, dB)
```

### Bevel join

3 个三角形扇形连接 outerA → outerB 和 innerA → innerB。

### Round join

双扇形：外侧（凸面）从 `outerNA` 到 `outerNB`，内侧（凹面）从 `innerNA` 到 `innerNB`。按弧度自适应分段，最大步进为 `π/6`，避免短弧仍固定生成 12 段。

**关键**：扇形半径用 `hw`（精确线宽），不是 `hwE`（hw+aaPad AA 扩展），否则圆弧会突出线宽。

## Cap 几何

### Round cap

从 segment 的 normal 方向扫 π 弧度，按 `π/6` 的最大步进自适应生成扇形。首尾顶点的 side 值与段体匹配（`±hwE`），中间顶点 side=0。

## 高频更新策略

`setPoints(points, { deferGeometry: true })` 只更新输入点和 bounds，不立即三角化；调用方在 renderer 的 `startFrame` 阶段统一 flush。这样同一消息周期内的多次更新不会重复执行 `buildGeometry()`。

`buildGeometry()` 使用模块级同步 scratch arena 复用输出数组以及 segment direction/normal tuple；不同 polyline 依次构建，不为每条动态线保留一套 CPU 临时缓冲。`BufferAttribute` 和 index typed array 按 2 的幂扩容，在容量足够时直接 `copyArray()` 并只调整 draw range；只有容量不足或必须从 Uint16 升级到 Uint32 时才重建并 dispose 旧 geometry。

`setPoints(..., { takeOwnership: true })` 允许高频适配器直接移交已经规范化的三维 tuple，避免调用方和 `SmoothPolyline` 各复制一次。该数组移交后不得继续修改。`setGradient()` 按 256px 纹理中的归一化 stop 位置比较，避免绝对线长变化导致无效更新；需要改变时原地改写 DataTexture 缓冲，最终 RGBA 字节不变则不上传。

### Square cap

首段/末段的起始/结束位置额外扩展 `hw`。

## 片元着色器

### 边缘抗锯齿

```glsl
float dist = max(abs(v_SideA) - hw, abs(v_SideB) - hw);
float alpha = clamp(dist / -fwidth(dist), 0.0, 1.0);
```

### 虚线

```glsl
float t = mod(v_Travel + dashOffset, period);
float fw = fwidth(t);
float dashAlpha = smoothstep(dashLen + fw, dashLen - fw, t);
```

**注意**：不能用 `antialias(0)`，因为 `fwidth(0) = 0` 导致 `0/0 = NaN`，所有像素被 discard。

### 渐变

```glsl
float gt = clamp(v_Travel / u_TotalLen, 0.0, 1.0);
vec4 color = texture2D(u_GradientMap, vec2(gt, 0.5));
```

渐变纹理在构造时烘焙为 256px RGBA DataTexture，stop 之间线性插值。

## Bounding Box

Cairo 的 `style_expansion` 估算法：

```ts
expansion = 0.5; // butt + miter
if (lineCap === "square") expansion = SQRT1_2;
if (lineJoin === "miter") expansion = max(expansion, SQRT2 * miterLimit);
pad = expansion * strokeWidth + computeAaPad(strokeWidth / 2);
```

对 `widthMode="screen"` 的线，bounds 退化为中心线点集的包围盒，不把像素宽度误当成世界距离外扩。

## 已知坑

1. **Round join 扇形半径**：必须用 `hw` 不能用 `hwE`，否则圆弧突出
2. **虚线 NaN**：`antialias(0)` 会产生 NaN，必须用 smoothstep 或 guard
3. **关节 side 值**：关节填充三角形 side=0，与段体 side=±hwE 在共享边有轻微 overdraw，视觉影响极小
4. **Gradient texture 更新**：`setGradient()` 会复用 DataTexture；比较逻辑必须使用与烘焙一致的归一化 texel 位置，不能退回绝对 offset 比较，也不要在每次变化时 dispose/recreate
5. **`screen` 模式依赖视口尺寸**：`mesh.onBeforeRender()` 每帧都会同步 drawing buffer 尺寸到 `u_Resolution`。脱离标准渲染路径手动渲染时，别跳过这一步
6. **深度按中心线写入**：`screen` 模式和 `world + minPixelWidth` 模式里，顶点位置会在 clip-space 横向外扩，但 `zw` 仍然取中心线投影。它更稳定，但不是严格几何边界的真实深度
7. **最小像素宽度是可读性兜底，不是几何真实宽度**：导航线这类 world-space 线建议只给很小的 floor（例如 `1.5px`），不要把它调成粗标注线
8. **`u_StrokeWidth` 同步**：`buildGeometry()` 必须同时更新 `u_StrokeWidth` uniform，否则几何 side 值与 shader 裁剪不一致
9. **重建优化**：频繁调用 `buildGeometry()` 会产生 CPU 三角化开销；attribute 尺寸不变时内部会复用 BufferAttribute，尺寸变化时必须 dispose 旧 geometry。外部仍应通过点哈希/版本号判断是否真的需要重建，只更新 uniforms 时使用 `setStrokeColorLinear()` / `setOpacity()` 等轻量方法
10. **颜色空间**：`setStroke()` 解析 hex → sRGB→linear 转换后存入 shader uniform；gradient 纹理以 sRGB 值烘焙并设置 `colorSpace = THREE.SRGBColorSpace`。外部调用应使用 `setStrokeColorLinear()` 传入线性空间值，避免双转换
11. **共享 scratch 不可重入**：几何构建临时数组在模块内共享，`buildGeometry()` 必须保持同步；如果未来迁移到异步任务，需要为任务提供独立 scratch
12. **容量不等于有效长度**：BufferAttribute 可能大于当前几何实际数据，渲染和统计必须以 `geometry.drawRange.count` 为准
