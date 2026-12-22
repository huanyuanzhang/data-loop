# Task Plan: link-upload-task-to-trigger-data

## Metadata

- task_name: `link-upload-task-to-trigger-data`
- status: `completed`
- owner: `frontend`
- related_feature: `docs/features/trigger-console/README.md`
- source_paths:
  - `src/views/trigger/upload-task/index.vue`
  - `src/views/data/trigger/index.vue`
- created_at: `2026-07-30`
- updated_at: `2026-07-30`

## Goal

上传完成后可从任务列表跳转到 Trigger 数据页查询该任务的入湖数据。

## Scope

- 已完成任务的进度列展示“查看”按钮
- 跳转时同时携带 `taskId` 和 `eventId`

## Out of Scope

- 修改 Trigger 数据查询接口
- 为未完成任务开放数据查看

## Skills

- `project-feature-implementation`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 增加跳转入口
2. 验证目标页 URL 查询参数恢复
3. 构建验证

## Completion Criteria

- [x] 仅已完成任务显示查看按钮
- [x] 目标 URL 同时包含 taskId 和 eventId

## Write-back

- 更新 `docs/features/trigger-console/impl.md`

