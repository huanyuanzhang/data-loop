# Task Plan: pass-slice-download-url-to-visualization

## Metadata

- task_name: `pass-slice-download-url-to-visualization`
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

让切片数据页跳转可视化时，把下载地址等关键上下文一起带过去。

## Scope

- 调整切片数据页可视化跳转参数构造
- 重点透传下载地址，兼容 `downloadUrl` 和 `downloadUrlList`
- 同步透传 BOS 相关路径上下文
- 更新任务记录和切片数据文档

## Out of Scope

- 修改可视化子应用自身的参数读取逻辑
- 改动切片数据下载功能本身

## Skills

- `project-feature-implementation`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 调整可视化下拉命令结构，改为传递完整上下文
2. 为可视化链接附加下载地址和 BOS 相关 query 参数
3. 更新任务文档和切片数据 feature 文档
4. 运行构建验证

## Completion Criteria

- 点击可视化时会带上下载地址参数
- 新旧下载字段都能被透传
- 文档和任务记录已同步更新

## Write-back

- 更新 `docs/features/data-slice/README.md` 的 `related_tasks`
- 更新 `docs/features/data-slice/impl.md`
