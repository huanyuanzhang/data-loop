# Task Plan: fix-slice-pingcode-id-label

## Metadata

- task_name: `fix-slice-pingcode-id-label`
- status: `completed`
- owner: `Codex`
- related_feature: `docs/features/data-slice/README.md`
- source_paths:
  - `src/views/data/slice/index.vue`
  - `src/views/data/slice/components/DetailDialog.vue`
  - `src/locales/zh-CN.ts`
  - `src/locales/en.ts`
  - `docs/features/data-slice/README.md`
  - `docs/features/data-slice/impl.md`
- created_at: `2026-06-25`
- updated_at: `2026-06-25`

## Goal

修正切片数据页面中 PingCode 字段的展示语义，统一按 `pingCodeNo` 对外展示。

## Scope

- 修正切片数据查询页和详情弹窗中的 PingCode 字段展示值
- 修正中英文文案，统一按 `pingCodeNo` 语义展示为“PingCode 编号”
- 同步更新对应 feature 文档

## Out of Scope

- 不调整后端接口契约
- 不处理其他业务页面中的 PingCode 字段映射

## Skills

- `project-feature-implementation`
- `project-code-review`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 定位切片数据页面中 `pingCodeId` / `pingCodeNo` 的混用位置
2. 修正页面展示值和国际化文案，统一展示 `pingCodeNo`
3. 回写 feature 文档与 task 文档并完成自查

## Completion Criteria

- 切片数据页的对外文案统一为“PingCode 编号”
- 列表和详情里展示的关联字段统一使用 `pingCodeNo`
- `docs/features/data-slice/*` 与 `docs/90-tasks/*` 已同步更新

## Write-back

- 更新 `docs/features/data-slice/README.md` 的 `related_tasks`
- 更新 `docs/features/data-slice/impl.md`
