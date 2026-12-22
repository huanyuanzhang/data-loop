---
status: draft
owner: visualization-architecture
source_paths:
  - docs/INDEX.md
  - packages/suite-base/src/dataSources/
  - packages/suite-base/src/players/
  - packages/suite-base/src/messageConverters/
  - packages/suite-base/src/panels/
  - packages/suite-base/src/api/layouts/
  - packages/suite-base/src/services/LayoutManager/
  - packages/suite-web/public/autodrive-layouts.json
  - proto/
  - proto/msg/
last_updated: 2026-07-22
---

# Lichtblick 项目改动与当前架构总览

## HTML 阅读入口

- [数据流转与可视化现状](./index.html)
- [实现与交付台账：具体算法、兼容策略、自定义 Panel 和车端分发](./implementation.html)

其他 HTML/Markdown 文件只作为维护源和专题资料；给非开发人员查看时只需要提供 `index.html`。

Markdown 文件是上述 HTML 的维护源文档：

- [实现与交付台账 Markdown](./implementation.md)
- [项目改动全量台账 Markdown](./project-change-inventory.md)
- [当前架构与数据流 Markdown](./architecture.md)

## 文档口径

- **已完成**：`docs/INDEX.md` 标记为 `done`，并且有源码与 feature 文档证据。
- **草稿**：已有部分实现或方案，但仍有产品、数据协议或验收工作未完成。
- **已知问题**：已有代码，但当前行为、数据入口或产品语义仍不完整。
- **当前工作区未提交**：本次检查 `git status` 看到的修改，单独列出，不与历史完成项混淆。
