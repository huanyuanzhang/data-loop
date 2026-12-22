# Task Plan: tighten-data-slice-action-buttons

## Metadata

- task_name: `tighten-data-slice-action-buttons`
- status: `completed`
- owner: `codex`
- related_feature: `docs/features/data-slice/README.md`
- source_paths:
  - `src/views/data/slice/index.vue`
  - `docs/features/data-slice/README.md`
  - `docs/features/data-slice/impl.md`
- created_at: `2026-07-08`
- updated_at: `2026-07-08`

## Goal

收紧切片数据页操作列按钮的宽度和内边距，避免按钮显得过宽。

## Scope

- 调整 `src/views/data/slice/index.vue` 操作列按钮样式
- 更新切片数据 feature 文档和任务记录

## Out of Scope

- 改动操作列的文案或交互逻辑
- 调整其他页面的按钮样式

## Skills

- `project-feature-implementation`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 调整操作列按钮宽度和 padding
2. 更新任务文档与切片数据文档
3. 运行构建验证

## Completion Criteria

- 操作列按钮比当前更紧凑
- 仅影响切片数据页操作列
- 文档和任务记录已同步更新

## Write-back

- 更新 `docs/features/data-slice/README.md` 的 `related_tasks`
- 更新 `docs/features/data-slice/impl.md`
