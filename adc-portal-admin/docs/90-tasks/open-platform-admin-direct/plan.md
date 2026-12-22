# Task Plan: open-platform-admin-direct

## Metadata

- task_name: `open-platform-admin-direct`
- status: `completed`
- owner: `AI`
- related_feature: `docs/features/open-platform-admin/README.md`
- source_paths:
  - `src/api/open/`
  - `src/views/openPlatformAdmin/`
  - `src/router/modules/remaining.ts`
- created_at: `2026-09-14`
- updated_at: `2026-09-14`

## Goal

将开放平台四个管理页面直接实现到 ADC Portal 宿主内，复用统一视觉和认证体系。

## Scope

- 新增应用、API、服务组、授权四组 API 模块和页面。
- 通过远程菜单注册 `/open-platform-admin/*` 页面并兼容历史 `/open/open-platform-admin/*` 地址。
- 移除开放平台 Wujie 子应用配置。

## Out of Scope

- 不修改后端 `/admin-api/open/**` 接口契约。
- 不删除历史独立项目代码或部署资源。
- 不在本任务中操作生产菜单数据；测试环境菜单按本任务完成迁移。

## Skills

- `project-feature-implementation`
- `project-api-change`

## Rules

- `documentation-rules`
- `quality-gates-rules`

## Subtasks

1. 建立开放平台 API 模块和类型。
2. 按宿主页面规范实现四个管理页面及表单弹窗。
3. 注册路由、移除 Wujie 配置并保留旧地址兼容。
4. 运行类型检查和生产构建。

## Completion Criteria

- 四个页面使用 ADC Portal 原生布局和组件。
- 原有列表、创建、编辑、状态、发布、组内 API 和授权逻辑可用。
- 构建通过；类型检查中的既有问题与本任务新增问题可区分。
