# Task Plan: support-slice-server-sorting

## Metadata

- task_name: `support-slice-server-sorting`
- status: `completed`
- owner: `Codex`
- related_feature: `docs/features/data-slice/README.md`
- source_paths:
  - `src/api/data/slice/index.ts`
  - `src/views/data/slice/index.vue`
  - `docs/features/data-slice/README.md`
  - `docs/features/data-slice/design.md`
  - `docs/features/data-slice/impl.md`
- created_at: `2026-06-25`
- updated_at: `2026-06-25`

## Goal

让切片数据页指定列支持服务端排序，并按后端约定透传 `sortField` / `sortOrder`。

## Scope

- 为数据编号、文件名、车辆 ID、采集切片时间、关联 PingCode 增加服务端排序
- 把排序状态接入查询参数和 URL 同步
- 同步更新 feature 文档和 task 文档

## Out of Scope

- 不修改后端排序逻辑
- 不为其他列增加排序

## Skills

- `project-feature-implementation`
- `project-code-review`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 定位切片页表格并补充服务端排序事件
2. 把 `sortField` / `sortOrder` 接入查询参数和 URL
3. 回写文档并验证编译

## Completion Criteria

- 指定列可触发服务端排序
- 请求参数按 `sortField=createTime&sortOrder=desc|asc` 形式发送
- 页面刷新后可从 URL 恢复排序状态

## Write-back

- 更新 `docs/features/data-slice/README.md` 的 `related_tasks`
- 更新 `docs/features/data-slice/design.md` / `impl.md`
