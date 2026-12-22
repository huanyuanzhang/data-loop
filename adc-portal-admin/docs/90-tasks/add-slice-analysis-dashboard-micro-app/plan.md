# Task Plan: add-slice-analysis-dashboard-micro-app

## Metadata

- task_name: `add-slice-analysis-dashboard-micro-app`
- status: `completed`
- owner: `codex`
- related_feature: `docs/features/micro-frontend/README.md`
- source_paths:
  - `src/micro-apps.ts`
  - `src/router/modules/remaining.ts`
  - `src/views/micro/MicroAppHost.vue`
  - `.env.dev`
  - `.env.local`
  - `.env.stage`
  - `.env.test`
  - `.env.prod`
  - `docs/features/micro-frontend/README.md`
  - `docs/features/micro-frontend/impl.md`
  - `docs/features/micro-frontend/onboarding.md`
- created_at: `2026-07-08`
- updated_at: `2026-07-08`

## Goal

将“切片分析看板”作为新的外部子应用接入宿主项目，支持通过宿主统一微前端承载访问。

## Scope

- 在宿主中注册新的子应用配置
- 增加对应的隐藏 catch-all 承载路由
- 支持直接使用 `index.html` 作为子应用入口 URL
- 更新微前端 feature 文档和任务记录

## Out of Scope

- 后端菜单实际落库
- 远端子应用自身的嵌入态改造
- 远端服务可达性与跨域配置调整

## Skills

- `project-feature-implementation`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 新增切片分析看板的宿主微前端配置与深链承载路由
2. 增强 `MicroAppHost`，兼容 `index.html` 型入口 URL
3. 更新任务文档与微前端 feature 文档
4. 运行宿主构建验证

## Completion Criteria

- 宿主存在可用的 `slice-analysis-dashboard` 子应用配置
- `/slice-analysis-dashboard/**` 深链可落到 `MicroAppHost`
- `index.html` 入口 URL 可被正确解析
- 文档和任务记录已同步更新

## Write-back

- 更新 `docs/features/micro-frontend/README.md` 的 `related_tasks`
- 更新 `docs/features/micro-frontend/impl.md` / `onboarding.md`
