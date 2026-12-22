---
status: draft
owner: AI
source_paths:
  - packages/suite-base/src/players/IterablePlayer/
  - packages/suite-base/src/players/FoxgloveWebSocketPlayer/
  - packages/suite-base/src/players/RosbridgePlayer.ts
  - packages/suite-base/src/players/Ros1Player.ts
  - packages/suite-base/src/util/isDocumentHidden.ts
  - packages/suite-base/src/players/UserScriptPlayer/
  - packages/suite-base/src/panels/ThreeDeeRender/
  - packages/suite-base/src/panels/RawMessages/
  - packages/suite-base/src/panels/RawMessagesVirtual/
  - packages/suite-base/src/components/Panel.tsx
  - packages/suite-base/src/components/PanelToolbarControls.tsx
  - packages/suite-web/src/webpackConfigs.ts
  - web/webpack.config.ts
  - desktop/webpack.config.ts
last_updated: 2026-09-28
---

# Optimization Roadmap

> 产品思考见 [design.md](./design.md) · 实现与排期建议见 [impl.md](./impl.md)

基于 `2026-06-18` 的公开信息整理的 Lichtblick 优化路线图。该文档**不依赖本地代码审计**，主要汇总公开仓库中的 discussion、PR、issue 与 Foxglove / Lichtblick 生态背景，用于决定下一轮性能与工程治理的投入顺序。

补充：`2026-07-02` 已结合本地 trace 对 `ThreeDeeRender` 做过一轮小范围验证，当前文档中的 3D 条目同时包含公开信号和本地 profiling 观察。

## 设计决策

| 决策                           | 理由                                                      |
| ------------------------------ | --------------------------------------------------------- |
| 先做播放管线和缓存             | 这类问题会放大到整个工作区，而不是只影响单个 panel        |
| 3D 面板单列为独立战役          | 它同时涉及 React 调度、WebGL 帧调度和高频消息消费         |
| User Script 单独排优先级       | Worker/RPC/Transferable 的成本对大 payload topic 影响极大 |
| Raw Messages 继续虚拟化优先    | 这是最容易被大消息体直接打爆的用户入口之一                |
| 构建系统迁移后置               | 收益很大，但属于高风险、跨工作区、长尾兼容项              |
| 明确区分“公开结论”和“本地验证” | 避免把外部讨论直接当成已在当前 fork 复现的事实            |

## 路由

| 文档                     | 内容                                     |
| ------------------------ | ---------------------------------------- |
| [design.md](./design.md) | 为什么要这样排序优化项                   |
| [impl.md](./impl.md)     | 优先级、入口文件、建议拆解顺序、外部依据 |
