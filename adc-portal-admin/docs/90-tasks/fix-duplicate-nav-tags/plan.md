# Task Plan: fix-duplicate-nav-tags

## Metadata

- task_name: `fix-duplicate-nav-tags`
- status: `completed`
- owner: `Codex`
- related_feature: `docs/features/layout-system/README.md`
- source_paths:
  - `src/store/modules/tagsView.ts`
  - `docs/features/layout-system/README.md`
  - `docs/features/layout-system/impl.md`
- created_at: `2026-06-25`
- updated_at: `2026-06-25`

## Goal

修复左侧导航重复点击或同一路由再次进入时，右侧 TagsView 出现 `导航名 (1)`、`导航名 (2)` 的问题。

## Scope

- 调整 TagsView 的去重与路由快照逻辑
- 确保同一路径只保留一个标签页
- 回写布局系统相关文档

## Out of Scope

- 不改动菜单树生成逻辑
- 不调整微前端子应用内部路由行为

## Skills

- `project-feature-implementation`
- `project-code-review`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 定位 TagsView 重复标签的触发条件
2. 修复标签去重与路由快照存储逻辑
3. 运行类型检查并更新 feature / task 文档

## Completion Criteria

- 同一路径再次进入时只保留一个 tag
- `route.meta` 后续变更不会串改已保存 tag
- 文档与任务记录已同步更新

## Write-back

- 更新 `docs/features/layout-system/README.md` 的 `related_tasks`
- 更新 `docs/features/layout-system/impl.md`
