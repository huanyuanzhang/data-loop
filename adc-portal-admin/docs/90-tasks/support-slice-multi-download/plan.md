# Task Plan: support-slice-multi-download

## Metadata

- task_name: `support-slice-multi-download`
- status: `completed`
- owner: `Codex`
- related_feature: `docs/features/data-slice/README.md`
- source_paths:
  - `src/api/data/slice/index.ts`
  - `src/views/data/slice/index.vue`
  - `src/views/data/slice/components/DetailDialog.vue`
  - `src/utils/download.ts`
  - `src/locales/zh-CN.ts`
  - `src/locales/en.ts`
  - `docs/features/data-slice/README.md`
  - `docs/features/data-slice/design.md`
  - `docs/features/data-slice/impl.md`
- created_at: `2026-06-25`
- updated_at: `2026-06-25`

## Goal

让切片数据页的文件名点击下载兼容后端返回的 `downloadUrlList`，并在一次点击中触发全部下载。

## Scope

- 调整下载字段读取逻辑，优先使用 `downloadUrlList`
- 列表页与详情弹窗统一支持批量下载
- 同步更新下载反馈文案与 feature 文档

## Out of Scope

- 不修改后端返回结构
- 不处理切片数据页之外的下载入口

## Skills

- `project-feature-implementation`
- `project-api-change`
- `project-code-review`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 确认下载字段由 `downloadUrl` 切换到 `downloadUrlList`
2. 实现单击触发多下载链接的兼容逻辑
3. 回写文档并验证编译

## Completion Criteria

- 文件名点击优先读取 `downloadUrlList`
- 一次点击会触发全部可下载链接
- 列表页与详情弹窗行为一致

## Write-back

- 更新 `docs/features/data-slice/README.md` 的 `related_tasks`
- 更新 `docs/features/data-slice/design.md` / `impl.md`
