# Task Plan: menu-management-cli

## Metadata

- task_name: `menu-management-cli`
- status: `in_progress`
- owner: `bailihua`
- related_feature: `docs/features/system-management/README.md`
- source_paths:
  - `.claude/skills/menu-management/SKILL.md`
  - `.claude/skills/menu-management/menu-cli.ts`
- created_at: `2026-06-17`
- updated_at: `2026-06-17`

## Goal

创建菜单管理 CLI 工具，支持通过命令行直接调用后端 API 完成菜单（目录/菜单/按钮）的增删改查，Token 通过 Playwright 有头浏览器手动登录后自动提取。

## Scope

- 封装 5 个菜单 API 接口（list/get/create/update/delete）
- 支持三种菜单类型：目录、菜单、按钮
- Playwright 有头浏览器 → 手动登录 → 自动提取 Token
- 支持 `--token` 参数跳过浏览器登录
- 树形格式化输出菜单列表
- 命令行参数校验

## Out of Scope

- 角色授权（菜单创建后需要手动在角色管理页面分配权限）
- 菜单拖拽排序
- 批量删除
- 交互式 TUI

## Skills

- `menu-management`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 创建 `.claude/skills/menu-management/SKILL.md` — skill 定义
2. 创建 `.claude/skills/menu-management/menu-cli.ts` — CLI 脚本
3. 安装 Playwright 依赖
4. 创建 task docs
5. 更新 `docs/90-tasks/index.md`
6. 验证 CLI 编译和运行

## Completion Criteria

- `--action list` 能正确输出菜单树
- `--action create` 三种类型（dir/menu/button）均能成功创建
- `--action update` 能正确修改菜单字段
- `--action delete` 能成功删除菜单
- `--token` 参数跳过浏览器登录
- 错误响应能正确展示

## Write-back

- 更新 `docs/features/system-management/README.md` 的 `related_tasks`
- 更新 `docs/features/system-management/impl.md`（如适用）
- 更新 `docs/90-tasks/index.md`