# Task Plan: trigger-config-management

## Metadata

- task_name: `trigger-config-management`
- status: `completed`
- owner: `frontend`
- related_feature: `docs/features/trigger-console/README.md`
- source_paths:
  - `src/api/trigger/config/index.ts`
  - `src/views/trigger/config-management/`
  - `src/views/trigger/rule-management/`
  - `src/views/trigger/version-management/`
  - `src/views/trigger/release-management/`
- created_at: `2026-07-29`
- updated_at: `2026-08-10`

## Goal

基于 Trigger OpenAPI 实现配置、规则、版本和发布管理；规则、配置和版本使用抽屉详情，发布使用只读全页流水线详情。

## Scope

- Trigger 定义 CRUD
- Trigger 配置 CRUD 与关联规则查看
- 配置版本创建、查询和回滚
- 配置版本发布、发布批次查询、逐车下发详情与车辆选择
- 菜单路由配置说明

## Out of Scope

- OpenAPI 未提供的发布暂停、重试、Diff 和独立详情接口
- 直接写入远程菜单
- 后端接口与字典数据创建

## Skills

- `project-feature-implementation`
- `project-api-change`
- `menu-management`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 实现 API 层与契约类型
2. 实现四个列表页、表单与抽屉详情
3. 更新 feature 与 task 文档
4. 执行构建验证并输出菜单路由配置

## Completion Criteria

- [x] OpenAPI 中配置域接口均有对应前端入口
- [x] 规则、配置和版本使用抽屉详情，发布使用只读全页流水线详情
- [x] `pnpm build:dev` 通过
- [x] Trigger 文档和任务索引完成回写
- [x] 发布详情改为与新建发布一致的只读全页四步流水线，并按当前阶段激活步骤

## Write-back

- 更新 `docs/features/trigger-console/README.md`
- 更新 `docs/features/trigger-console/design.md` 与 `impl.md`
