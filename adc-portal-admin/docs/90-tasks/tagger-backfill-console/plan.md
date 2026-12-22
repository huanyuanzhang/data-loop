# Task Plan: tagger-backfill-console

## Metadata

- task_name: `tagger-backfill-console`
- status: `completed`
- owner: `deepway`
- related_feature: `docs/features/`（Tagger 数据打标模块，暂无独立 feature 目录，本任务文档承载）
- source_paths:
  - `src/api/data/tagger/index.ts`
  - `src/views/data/tagger-backfill/index.vue`
  - `src/views/data/tagger-backfill/components/BackfillListView.vue`
  - `src/views/data/tagger-backfill/components/BackfillDetailView.vue`
  - `src/views/data/tagger-pending-event/index.vue`
  - `src/views/data/tagger-pending-event/components/PendingEventListView.vue`
  - `src/views/data/tagger/tagger.scss`
  - `tagger-management-prototype-v3.html`
  - `tagger补扫任务相关接口定义.md`
- created_at: `2026-10-12`
- updated_at: `2026-10-12`

## Goal

参照既有「Tagger 管理 / Tagger 记录」页面的代码风格，将原型 v3 中的『补扫作业列表』、『补扫作业详情』、『待处理事件』三个页面落地到本项目，接口对齐 `tagger补扫任务相关接口定义.md`（taggerBackfillTask / taggerPendingEvent / taggerGapReconcile）。

## Scope

- 扩展 `src/api/data/tagger/index.ts`：补扫作业分页/详情/进度/创建/暂停/恢复/结束、隔离事件查询/授权重放、Gap 对账导入
- 新增 `src/views/data/tagger-backfill/`：列表（含筛选、任务 ID 直达、新建补扫作业弹窗、Gap 对账导入 Tab）+ 详情（概况 / 进度统计 / 分段进度 / 暂停恢复结束 / 自动刷新 5s）
- 新增 `src/views/data/tagger-pending-event/`：隔离事件列表（limit 分档 + 展开 payload）+ 授权重放弹窗
- `tagger.scss` 追加共享样式（stat-grid / progress-line / segment-progress / payload-pre 等）
- 任务文档与索引回写

## Out of Scope

- 后端菜单落库（路由由后端菜单树驱动，需在菜单管理中配置 `data/tagger-backfill/index`、`data/tagger-pending-event/index`）
- 数仓缺口候选结构化导入（`taggerGapReconcile/importWarehouse`，原型 v3 未实现）
- 覆盖率大盘、执行记录全局查询、失败与 DEAD 看板等 P1/P3 原型项

## Skills

- `project-feature-implementation`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 扩展 tagger API 模块（类型 + 前缀 + 函数）
2. `tagger.scss` 追加共享样式
3. 开发补扫作业列表/详情视图（含新建弹窗与 Gap 对账导入 Tab）
4. 开发待处理事件视图（含授权重放弹窗）
5. 创建任务文档并更新 `docs/90-tasks/index.md`
6. `pnpm ts:check` 验证编译

## Completion Criteria

- 三个页面的交互与原型 v3 一致（列表筛选/直达详情/新建/暂停恢复结束/自动刷新/展开 payload/授权重放）
- 接口路径与请求方式与 `tagger补扫任务相关接口定义.md` 完全一致
- 代码风格与 `src/views/data/tagger/` 既有页面一致（tagger-page / surface / description-grid 等）
- `pnpm ts:check` 通过

## Write-back

- 更新 `docs/90-tasks/index.md`
- 更新本目录 `process.md` 记录关键决策与验证结果
