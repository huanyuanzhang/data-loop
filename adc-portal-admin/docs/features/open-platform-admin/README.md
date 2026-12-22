---
status: completed
owner: AI
source_paths:
  - src/api/open/application/index.ts
  - src/api/open/api/index.ts
  - src/api/open/serviceGroup/index.ts
  - src/api/open/authorization/index.ts
  - src/views/openPlatformAdmin/
  - src/router/modules/remaining.ts
last_updated: 2026-09-14
related_tasks:
  - docs/90-tasks/open-platform-admin-direct/plan.md
---

# 开放平台管理

开放平台管理后台直接运行在 ADC Portal 宿主内，使用宿主统一的 `MicroLayout`、Element Plus 主题、`ContentWrap`、`Pagination` 和 `Dialog` 组件，不再通过 Wujie 加载独立前端。入口由 ADC Portal 的远程菜单和角色权限控制，前端不再默认展示这组菜单。

## 页面

- `/open-platform-admin/apps`：应用分页、筛选、创建、编辑、重置密钥、启用/禁用
- `/open-platform-admin/apis`：API 分页、筛选、创建、编辑、Schema 校验、发布/下架
- `/open-platform-admin/groups`：服务组分页、创建、编辑、启用/禁用、组内 API 管理
- `/open-platform-admin/authorization`：按应用管理服务组和租户授权、撤销和有效期

## 接口

接口文件位于 `src/api/open/`，请求层自动拼接 `/admin-api` 前缀并注入登录 Token；页面只调用现有 `/admin-api/open/**` 契约，不在视图中创建 Axios 实例。

## 远程菜单

测试环境远程菜单目录为 `/open-platform-admin`，页面菜单使用相对路径 `apps`、`apis`、`groups`、`authorization`，组件分别指向 `openPlatformAdmin/<page>/index`。页面和按钮权限由远程菜单分配给角色，宿主代码只保留旧 `/open/open-platform-admin/*` 地址的兼容跳转。

## 设计决策

| 决策 | 原因 |
|---|---|
| 使用宿主原生页面 | 消除独立子应用与 ADC Portal 之间的主题、间距和弹窗样式差异 |
| 保留旧路径跳转 | 兼容历史 `/open/open-platform-admin/*` 菜单入口和收藏地址 |
| 使用远程菜单注册入口 | 避免页面未授权时默认显示，并复用 ADC Portal 的角色权限体系 |
| 不显示删除操作 | 应用、API、服务组均按后端契约采用禁用/下架语义 |
