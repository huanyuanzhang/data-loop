# Task Plan: dataset-clip-eval-config

## Metadata

- task_name: `dataset-clip-eval-config`
- status: `completed`
- owner: `Codex`
- related_feature: `docs/features/data-dataset/README.md`
- source_paths:
  - `src/api/logsim/scenario.ts`
  - `src/views/data/dataset/components/DatasetVersionDetailPanel.vue`
  - `src/views/data/dataset/components/ClipEvalConfigDialog.vue`
- created_at: `2026-11-11`
- updated_at: `2026-11-11`

## Goal

为仿真用途数据集详情的 Clip 列表增加功能级评价配置入口与配置弹窗。

## Scope

- 仿真用途数据集 Clip 操作列增加“更多”下拉。
- 复用 LogSim 场景 bag 的评价项查询、保存契约与校验规则。
- 支持评价项动态增删、实时命令预览及保存校验。

## Out of Scope

- 不新增或修改后端接口。
- 不改动非仿真用途数据集的 Clip 操作。
- 不改动仿真平台前端源码。

## Skills

- `project-feature-implementation`
- `project-api-change`
- `project-code-review`
- `portal-ui`
- `portal-table`
- `portal-select`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. [x] 复用 LogSim 评价配置接口并补充类型。
2. [x] 实现 Vue 评价配置弹窗与校验。
3. [x] 接入仿真数据集 Clip 操作列。
4. [x] 更新文档并执行静态检查、类型检查和构建。

## Completion Criteria

- 仅仿真用途数据集展示“功能级评价配置”。
- 可加载、增删、校验并保存 Clip 评价配置。
- 操作入口和弹窗符合门户主题与 loading 关闭保护。
- 相关检查通过，或明确记录存量阻塞。

## Write-back

- 更新 `docs/features/data-dataset/README.md`、`design.md`、`impl.md`。
- 完成后更新本任务的 `plan.md`、`process.md` 与任务索引状态。
