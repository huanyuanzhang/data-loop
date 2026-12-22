---
status: completed
owner: xingyu
source_paths:
  - src/views/system/user/index.vue
  - src/views/system/role/index.vue
  - src/views/system/menu/index.vue
  - src/views/system/dept/index.vue
  - src/views/system/post/index.vue
  - src/views/system/dict/index.vue
  - src/views/system/tenant/index.vue
  - src/views/system/tenantPackage/index.vue
  - src/views/system/notice/index.vue
  - src/views/system/operatelog/index.vue
  - src/views/system/loginlog/index.vue
  - src/views/system/area/index.vue
  - src/views/system/mail/account/index.vue
  - src/views/system/mail/log/index.vue
  - src/views/system/mail/template/index.vue
  - src/views/system/notify/message/index.vue
  - src/views/system/notify/template/index.vue
  - src/views/system/oauth2/client/index.vue
  - src/views/system/oauth2/token/index.vue
  - src/views/system/sms/channel/index.vue
  - src/views/system/sms/log/index.vue
  - src/views/system/sms/template/index.vue
  - src/views/system/social/client/index.vue
  - src/views/system/social/user/index.vue
  - src/api/system/*
related_tasks:
  - docs/90-tasks/menu-management-cli/plan.md
last_updated: 2026-06-23
---

# 系统管理

## Overview

完整的系统管理模块，覆盖用户、角色、菜单、部门、岗位、字典、租户、通知、公告、操作日志、登录日志等核心管理功能。基于后端 RuoYi-Vue-Pro 框架的权限体系。

当前用户管理页（`/system/user`）已经调整为纯列表页，不再在左侧显示部门树筛选。原因是当前环境下部门数据未稳定维护，继续暴露该入口会导致点击报错。

## 子文档

- [设计原理](design.md) — 权限模型、模块边界
- [实现细节](impl.md) — CRUD 页面模式、API 调用

## 相关 Features

- [[component-library]] — CRUD 组件驱动管理页面
- [[dynamic-routing-permission]] — 权限控制
- [[data-dictionary]] — 字典模块集成
- [[state-management]] — 用户/权限状态
  - [[menu-management-cli]] — 菜单管理 CLI 工具
