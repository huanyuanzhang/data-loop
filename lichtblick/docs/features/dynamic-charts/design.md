> 技术实现见 [README.md](./README.md)

# 设计

`/pnc/planning.debug.charts` 这类字段本质上不是普通 JSON，而是前端可直接消费的图表描述协议。继续把它当原始树展示，会丢掉：

- 图表标题
- 线名和颜色
- 坐标轴范围和标签
- polygon/边界区域

因此更合理的抽象不是“再写一套固定 Plot 配置”，而是提供一个通用面板，直接把 chart 数组渲染出来。

做成通用 `DynamicCharts` 后，复用方式也更自然：

- PNC 用 `/pnc/planning.debug.charts`
- 其他模块如果也输出同构 chart 数组，只需要改 `topicPath`

这比继续累积只服务某一个 topic 的专用 layout 配置更稳。
