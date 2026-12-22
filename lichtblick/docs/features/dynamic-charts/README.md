---
status: draft
owner: AI
source_paths:
  - packages/suite-base/src/panels/DynamicCharts/index.tsx
  - packages/suite-base/src/panels/DynamicCharts/settings.ts
  - packages/suite-base/src/panels/DynamicCharts/types.ts
  - packages/suite-base/src/panels/index.ts
  - packages/suite-base/src/i18n/en/panels.ts
  - packages/suite-base/src/i18n/zh-CN/panels.ts
  - packages/suite-web/public/autodrive-layouts.json
last_updated: 2026-08-31
---

# DynamicCharts

> 用户帮助文档：[dynamic-charts 使用说明](../../user-guide/panels/dynamic-charts.md)

> 产品思考见 [design.md](./design.md) · 实现细节见 [impl.md](./impl.md)

通用动态图表面板，消费消息路径指向的 chart 数组，并按数组内容自动生成多张图。

## 设计决策

| 决策 | 理由 |
|------|------|
| 面板名固定为 `DynamicCharts` | 不把能力绑死在 PNC，其他模块也可复用 |
| 配置核心字段为 `topicPath` | 允许直接指向任意 `*.charts` 数组，不要求固定 topic 名 |
| 参考 Dreamview Plus 的 `CustomChart` 语义 | 上游 chart 描述已经包含 title/lines/polygons/options，不必再拆成固定 Plot |
| 默认支持 polygon 覆盖层 | 保留 `regular_boundary` / `s-t` 这类区域信息，而不仅是折线 |
| 布局默认“普通单列 / 全屏三列” | 小屏下先保证可读性，全屏后再补足并排总览 |
| 单图高度最小 300px | 保证图例和坐标轴在单列模式下仍可读 |

## 路由

| 文档 | 内容 |
|------|------|
| [design.md](./design.md) | 为什么做成通用面板 |
| [impl.md](./impl.md) | 数据流、配置约定、渲染策略 |
