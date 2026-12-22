# 版本记录维护说明

每次正式发布都在 `docs/user-guide/releases/` 新增一个 `vX.Y.Z.md`。一个文件对应一个已发布版本，正文记录该版本真实新增、优化和修复的内容。

```markdown
---
title: v1.24.57
version: 1.24.57
released_at: 2026-09-15
summary: 一句话概括本次版本重点
commit: abc1234
order: -1024057
---

# v1.24.57

## 新增

- 面向用户描述新增能力。

## 优化

- 面向用户描述行为变化。

## 修复

- 面向用户描述已解决的问题。
```

维护完成后执行：

- `yarn release:notes`：重新生成版本列表。
- `yarn release:notes:check`：检查版本字段和列表是否同步。
- `yarn docs:build`：构建帮助中心。

列表按 SemVer 倒序，而不是按文件名或录入时间排序。`order` 使用 `-(major * 1000000 + minor * 1000 + patch)`，保证左侧导航也将最新版本放在前面。
