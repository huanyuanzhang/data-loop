# Task Plan: pass-slice-pingcode-link-and-file-name-to-visualization

## Metadata

- task_name: `pass-slice-pingcode-link-and-file-name-to-visualization`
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

让切片数据页跳转可视化时，同时透传 PingCode 链接和文件名，便于可视化页回跳原始问题单。

## Scope

- 调整切片数据页可视化跳转 query 参数
- 在已有下载地址参数之外，增加 `pingCodeUrl` 和 `fileName`
- 更新任务记录和切片数据文档

## Out of Scope

- 修改可视化子应用自身的参数读取和页面展示逻辑
- 变更切片页列表展示字段

## Skills

- `project-feature-implementation`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 扩展切片页可视化跳转参数构造
2. 补充 PingCode 链接和文件名透传
3. 更新任务文档和切片数据 feature 文档
4. 运行构建验证

## Completion Criteria

- 点击可视化时会带上 `pingCodeUrl` 和 `fileName`
- 原有 `downloadUrl` 和 `downloadUrlList` 继续保留
- 文档和任务记录已同步更新

## Write-back

- 更新 `docs/features/data-slice/README.md` 的 `related_tasks`
- 更新 `docs/features/data-slice/impl.md`
