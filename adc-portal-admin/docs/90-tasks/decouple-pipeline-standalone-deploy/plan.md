# Task Plan: decouple-pipeline-standalone-deploy

## Metadata

- task_name: `decouple-pipeline-standalone-deploy`
- status: `completed`
- owner: `Codex`
- related_feature: `docs/features/micro-frontend/README.md`
- source_paths:
  - `.env.dev`
  - `.env.local`
  - `.env.stage`
  - `.env.test`
  - `package.json`
  - `vite.config.ts`
  - `nginx.conf`
  - `docs/features/micro-frontend/README.md`
  - `docs/features/micro-frontend/design.md`
  - `docs/features/micro-frontend/impl.md`
  - `docs/features/micro-frontend/onboarding.md`
  - `../pipline-frontend/.env`
  - `../pipline-frontend/.env.local`
  - `../pipline-frontend/.env.dev`
  - `../pipline-frontend/.env.test`
  - `../pipline-frontend/.env.prod`
  - `../pipline-frontend/src/pages/trigger/TriggerSourcePage.tsx`
  - `../pipline-frontend/src/pages/rocketmq/RocketMqPublishTargetPage.tsx`
  - `../pipline-frontend/README.md`
  - `../pipline-frontend/nginx.conf`
- created_at: `2026-06-25`
- updated_at: `2026-06-26`

## Goal

将 pipeline 从主仓库联合构建/联合部署切换为独立子域名与独立仓库发布。

## Scope

- 调整宿主对 pipeline 的非生产环境访问地址
- 移除主仓库中的 pipeline 联合构建与 `/pipeline/` 静态托管假设
- 调整独立 pipeline 前端仓库的根路径部署配置与内部跳转
- 回写微前端相关文档

## Out of Scope

- 补充 pipeline 生产环境独立域名
- 修改后端网关或鉴权协议

## Skills

- `project-feature-implementation`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 清理主仓库中的 pipeline 联合部署配置
2. 调整独立 pipeline 前端仓库的根路径部署配置
3. 更新微前端 feature 文档和任务记录
4. 为独立域名部署补充 CORS 响应头（pipline-frontend/nginx.conf）并验证可加载

## Completion Criteria

- 宿主不再构建或托管 pipeline 子应用静态资源
- 独立 pipeline 前端可按根路径构建，并修复旧 `/pipeline/...` 硬编码跳转
- 微前端文档反映独立仓库与独立子域名部署模型
- 独立 pipeline 前端 Nginx 已配置 CORS，宿主可跨域加载入口页和静态资源

## Write-back

- 更新 `docs/features/micro-frontend/README.md` 的 `related_tasks`
- 更新 `docs/features/micro-frontend/design.md` / `impl.md`
