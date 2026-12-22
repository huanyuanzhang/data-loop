---
status: completed
owner: xingyu
source_paths:
  - src/router/index.ts
  - src/router/modules/remaining.ts
  - src/permission.ts
  - src/store/modules/permission.ts
  - src/store/modules/user.ts
  - src/directives/permission/hasPermi.ts
  - src/directives/permission/hasRole.ts
  - src/utils/permission.ts
  - src/utils/routerHelper.ts
  - src/api/system/menu/index.ts
  - src/api/system/permission/index.ts
last_updated: 2026-07-08
related_tasks:
  - docs/90-tasks/remove-home-default-to-data-slice/plan.md
---

# 动态路由与权限

## Overview

基于后端返回的菜单/权限树，动态生成前端路由。配合自定义指令 `v-hasPermi` 和 `v-hasRole`，实现页面级和按钮级的权限控制。v2 中动态路由还负责解析 `component=micro/MicroAppHost?appKey=...`，把子应用页面并入宿主权限链路。

## 子文档

- [设计原理](design.md) — 路由生成流程、权限模型
- [实现细节](impl.md) — 路由守卫、权限指令、API 调用

## 相关 Features

- [[authentication]] — 登录后触发路由生成
- [[layout-system]] — 菜单组件消费权限路由
- [[state-management]] — permissionStore 管理路由表
