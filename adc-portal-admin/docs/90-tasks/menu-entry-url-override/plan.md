# Task Plan: menu-entry-url-override

## Metadata

- task_name: `menu-entry-url-override`
- status: `completed`
- owner: `Codex`
- related_feature: `docs/features/micro-frontend/README.md`
- source_paths:
  - `src/views/micro/MicroAppHost.vue`
  - `.claude/skills/menu-management/menu-cli.ts`
- created_at: `2026-10-20`
- updated_at: `2026-10-20`

## Goal

通过现有云端菜单字符串覆盖子应用入口，兼容旧环境配置。

## Scope

- Host 入口优先级、菜单 CLI 编码与统一菜单管理 skill 同步。
- 合并必要的子应用嵌入检查，移除独立接入 skill，保留现有代码兼容机制。
- 匹配菜单前缀的详情页复用入口，Wujie/iframe 共用规则。

## Out of Scope

- 后端代码、数据库、云端数据操作和动态应用注册表。

## Skills

- `menu-management`
- `skill-creator`

## Rules

- `AGENTS.md`
- `documentation-rules`

## Subtasks

1. 实现菜单入口覆盖和 CLI 参数编码。
2. 合并接入说明至菜单管理 skill，同步功能文档。
3. 完成构建、源码和技能格式检查，记录边界。

## Completion Criteria

- 新参数不扩展后端 DTO；旧菜单继续读取原入口。
- 主应用可构建，CLI 可解析新增参数。

## Write-back

- 更新微前端 feature 文档及统一菜单管理 skill。
