# Task Plan: event-center-event-id-and-retry

## Metadata

- task_name: `event-center-event-id-and-retry`
- status: `completed`
- related_feature: `docs/features/trigger-console/README.md`
- source_paths:
  - `src/api/trigger/event/index.ts`
  - `src/views/trigger/event-center/index.vue`
- created_at: `2026-07-30`
- updated_at: `2026-07-30`

## Goal

事件中心支持按 Event ID 查询，并允许失败事件重新创建上传任务。

## Scope

- 搜索栏增加 Event ID 条件，列表和详情保留 Event ID 展示。
- 失败状态行展示“重试”按钮。
- 按 Event ID 调用事件上传任务创建接口。

## Completion Criteria

- 查询请求携带 `eventId`。
- 仅 `failed` 状态展示重试入口。
- 重试请求调用 `/collection/trigger/trigger-events/{eventId}/upload-task`。
- 项目构建通过。
