# Grid 自定义图层实现

> 产品思考见 [README.md](./README.md)

## 关键数据流

```
settings 变更
  → #updateGrid()
    → applySettings()
      → #updateDistanceLabels()
        → buildDistanceLabelSpecs()  ← 计算标签位置
        → label.setColor()           ← 根据 colorScheme 设置颜色
        → label.setBackgroundColor(0,0,0,0)  ← 无背景

colorScheme 变更
  → Grids.setColorScheme()
    → 遍历 renderables → applySettings()  ← 刷新标签颜色

工具栏网格切换
  → ThreeDeeRender 从 config.layers 派生 gridToolbarState
  → RendererOverlay 显示 grid-toggle 图标及本地化 tooltip
  → 点击后为每个 foxglove.Grid 发送与设置面板相同的 visible action
  → Grids.handleSettingsAction() 同步更新 renderer 配置和 GridRenderable
  → configChange 持久化到当前 panel layout
```

## 工具栏状态与持久化

`gridToolbar.ts` 集中定义 `CUSTOM_GRID_LAYER_ID = "foxglove.Grid"` 和两项纯逻辑：

- `getCustomGridLayerIds()` 只返回自定义 Grid 实例 ID，排除所有其他图层。
- `getGridToolbarState()` 从这些实例派生工具栏状态；`visible` 缺失按 `true` 处理，保障旧布局兼容。只要任一 Grid 可见，工具栏图标就为激活态。

`ThreeDeeRender` 逐个分发 `layers/<instanceId>/visible` 设置动作，复用 `Grids.handleSettingsAction()`；这一步除了持久化外，还会立即调用 `#updateGrid()` 刷新已创建的 `GridRenderable`。`RendererOverlay` 仅在 `hasGrid` 为真时渲染 `grid-toggle`；tooltip 使用 `showGrid` / `hideGrid` 的中英文翻译键。

## 验证

- `gridToolbar.test.ts` 覆盖无自定义 Grid、旧布局缺省 `visible`、全部隐藏、任一可见和仅选择自定义 Grid 实例。
- 轻量脚本验证了工具栏状态计算及仅向 `foxglove.Grid` 生成目标实例集合；该模块已通过定向 ESLint 检查。
- `yarn tsc --noEmit -p packages/suite-base/tsconfig.json` 未报告本功能路径的新增诊断，但当前仓库仍有既有的测试 mock 缺失与 `Plot` 隐式 `any` 类型错误，导致完整包检查退出失败；这些问题不在 Grid 功能范围内。

## 距离圆

当 `showDistanceCircles` 开启时，`createMarker()` 根据 `floor(divisions / 2)` 生成同心圆，半径从网格中心均匀递增，最外圈内切于网格边界。圆线使用与网格相同的 RGB，但逐点 alpha 降低到 30%，避免覆盖传感器结果。

## 距离标签算法

### 三角数间隔

标签从网格中心向两侧扩展，间隔遵循三角数规律：

```
offset = n * (n + 1) / 2
```

- n=1 → 距中心 1 格
- n=2 → 距中心 3 格
- n=3 → 距中心 6 格
- n=4 → 距中心 10 格
- ...

条件：`offset <= divisions` 且对应索引落在有效网格线上（整数索引）。

对于偶数 size，中心在格子边界；奇数 size 中心在格子中间，部分偏移量可能因非整数索引被跳过。

### 标签定位

标签沿两条中心轴放置：

- X 轴标签：`position = (value, 0, z_offset)`
- Y 轴标签：`position = (0, value, z_offset)`

其中 `value = -halfSize + index * step`，`step = size / divisions`。

### 主题适配

通过 `this.renderer.colorScheme` 判断当前主题：

- `"dark"` → 白色文字 `(1, 1, 1, 1)`
- `"light"` → 黑色文字 `(0, 0, 0, 1)`

`Grids` 重写了 `setColorScheme()`，在主题切换时遍历所有 renderable 重新 `applySettings()`，确保标签颜色同步。

## 已知坑

1. **colorScheme 时序**：Renderer 构造时默认 `colorScheme = "light"`，实际主题由 `ThreeDeeRender.tsx` 后续通过 `setColorScheme()` 设置。Grid 必须在 `setColorScheme` 回调中刷新标签，否则初始颜色会残留。
2. **奇数 divisions**：中心不在网格线上时，k=0 自然被跳过（非整数索引），符合"中心不显示数字"的设计。
3. **混合可见性**：多个自定义 Grid 分别修改后可能出现混合状态；工具栏按“任一可见”显示激活，并在下一次点击统一收敛，不要把它误改为只控制名称为 `grid` 的实例。

## 后续维护要点

- 修改标签逻辑只需改 `buildDistanceLabelSpecs()` 函数
- 新增标签样式（如字体大小）修改 `#ensureLabelCapacity()` 中的初始化参数
- 标签颜色逻辑在 `#updateDistanceLabels()` 中，与 `colorScheme` 耦合
- 修改工具栏语义时，同时维护 `gridToolbar.ts` 的纯逻辑测试；不得扩大到 topic 驱动的 Grid 渲染。
