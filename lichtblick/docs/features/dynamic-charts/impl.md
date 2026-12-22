> 产品思考见 [design.md](./design.md)

# 实现

## 数据流

```text
topicPath (e.g. /pnc/planning.debug.charts)
  → useMessageDataItem()
  → latest queriedData
  → normalizeCharts()
  → DynamicChartCanvas × N
  → Chart.js dataset + polygon overlay plugin
```

## chart 协议

面板当前假设路径最终指向一个数组，每个元素至少包含：

```ts
type Chart = {
  title?: string;
  lines?: Array<{
    point?: Array<{ x: number; y: number }>;
    label?: string;
    color?: { r: number; g: number; b: number; a?: number };
    line_type?: number;
  }>;
  polygons?: Array<{
    point?: Array<{ x: number; y: number }>;
    label?: string;
    color?: { r: number; g: number; b: number; a?: number };
    properties?: { color?: string; borderWidth?: number };
  }>;
  options?: {
    legend_display?: boolean;
    x?: { min?: number; max?: number; label_string?: string };
    y?: { min?: number; max?: number; label_string?: string };
  };
};
```

## 渲染策略

- `lines[].point` 转成 Chart.js scatter dataset；默认 `showLine=true`
- `line_type=1` 渲染为虚线
- `line_type=2` 渲染为更密的点划线/虚线
- 线条颜色若给到 `rgba(0,0,0,0)` 这类“透明黑”，会按可见描边处理，以兼容 PNC dump 中的 `DP` 曲线语义
- `polygons[]` 通过自定义 Chart.js plugin 在 `afterDatasetsDraw` 阶段叠加
- polygon 标签使用当前主题的正文色，并加上面板背景色描边；浅色主题为黑字、深色主题为浅字，即使标签位于框外或透明区域也可见
- `options.x/y` 映射到坐标轴范围和标签
- 纵轴会先检查上游 `options.y.min/max` 是否裁掉真实数据；若会裁切，前端会自动扩展到真实范围。对于无 polygon 的简单曲线图，如果上游范围明显宽于真实波动，也会自动收紧一点，避免曲线变化被压平
- tooltip 按当前 `x` 聚合同图内多条曲线，悬停时会尽量把同一位置的多条线一起列出来，而不是只显示最近的一条
- 图例当前会渲染可见的 `lines[]` 与 `polygons[]` 标签；polygon 使用其边框颜色标识，但图例点击只会切换普通线条
- 内容区承接纵向滚动；非全屏固定单列时会出现滚动条，而不是把图压缩到不可读
- `title` 直接作为每张卡片标题

## 面板配置

| 字段 | 作用 |
|------|------|
| `topicPath` | 指向 chart 数组的消息路径 |
| `chartHeight` | 单张图高度，最小 300px |
| `maxChartsPerRow` | 全屏模式下每行最多图数；非全屏固定单列 |
| `showPolygons` | 是否显示 polygon 覆盖层 |

## 当前限制

1. 目前假设 chart 数组结构稳定，不做 schema 自动推断。
2. polygon 只做前端覆盖层渲染，不参与 tooltip 或图例点击交互。
3. `line_type` 目前只做 `solid / dashed / scatter` 三类近似映射，没有完全复刻 Dreamview Plus 的全部细节。
