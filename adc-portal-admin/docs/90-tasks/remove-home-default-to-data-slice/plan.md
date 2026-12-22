# Task Plan: remove-home-default-to-data-slice

## Metadata

- task_name: `remove-home-default-to-data-slice`
- status: `completed`
- owner: `codex`
- related_feature: `docs/features/dynamic-routing-permission/README.md`
- source_paths:
  - `src/router/modules/remaining.ts`
  - `docs/features/dynamic-routing-permission/README.md`
  - `docs/features/dynamic-routing-permission/impl.md`
- created_at: `2026-07-08`
- updated_at: `2026-07-08`

## Goal

去掉静态首页入口，并将系统默认落地页改为“数据资产-切片数据”。

## Scope

- 隐藏静态首页路由入口
- 将根路由 `/` 默认重定向到 `/data/slice`
- 更新任务记录和动态路由文档

## Out of Scope

- 修改“切片数据”页面本身
- 变更后端菜单树
- 删除 `src/views/Home/Index.vue` 文件

## Skills

- `project-feature-implementation`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 调整常驻根路由，去掉首页菜单入口
2. 将根路径默认重定向改到 `/data/slice`
3. 同步更新任务文档和 feature 文档
4. 运行构建验证

## Completion Criteria

- 左侧菜单不再出现静态首页入口
- 访问 `/` 时进入 `/data/slice`
- 文档和任务记录已同步更新

## Write-back

- 更新 `docs/features/dynamic-routing-permission/README.md` 的 `related_tasks`
- 更新 `docs/features/dynamic-routing-permission/impl.md`
