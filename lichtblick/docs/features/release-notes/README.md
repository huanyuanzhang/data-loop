---
status: done
owner: docs
source_paths:
  - docs/releases/
  - scripts/release-notes.mjs
  - docs/user-guide/releases/
  - docs-site/rspress.config.ts
last_updated: 2026-09-15
---

# 版本发布记录

> 产品思考见 [design.md](./design.md) · 技术实现见 [impl.md](./impl.md)

为每个已发布版本维护一份独立版本页，记录该版本真实新增、优化和修复的内容；站点自动生成倒序版本列表。

## 架构图

```text
v<version>.md（版本内容 + 日期 + commit）
                  ↓
       scripts/release-notes.mjs
                  ↓ SemVer 倒序
        版本列表 index.md
                  ↓
          Rspress /help/
```

## 设计决策

| 决策     | 选择                        | 理由                                             |
| -------- | --------------------------- | ------------------------------------------------ |
| 变更来源 | 每个正式版本一份 Markdown   | 内容直观、便于编辑，页面本身就是发布记录         |
| 网页内容 | 构建期静态生成              | 不依赖 GitHub/GitCode 运行时 API、权限或网络状态 |
| 排序     | 版本列表按 SemVer 倒序      | 最新功能始终优先展示，不依赖文件名               |
| 版本追溯 | 版本页记录日期与 commit SHA | 能追溯发布内容对应的真实代码状态                 |

用户说明：[版本发布](../../user-guide/releases/)。

## 子文档路由

| 文档                     | 内容                             |
| ------------------------ | -------------------------------- |
| [design.md](./design.md) | 产品目标、边界和限制             |
| [impl.md](./impl.md)     | 版本页面契约、列表生成和维护方式 |
