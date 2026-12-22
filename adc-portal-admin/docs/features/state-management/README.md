---
status: completed
owner: xingyu
source_paths:
  - src/store/modules/app.ts
  - src/store/modules/user.ts
  - src/store/modules/permission.ts
  - src/store/modules/dict.ts
  - src/store/modules/locale.ts
  - src/store/modules/lock.ts
  - src/store/modules/tagsView.ts
  - src/store/modules/bpm/simpleWorkflow.ts
last_updated: 2026-06-17
---

# 状态管理

## Overview

基于 Pinia 的状态管理层，覆盖应用状态、用户信息、权限、字典、国际化、屏幕锁定、标签页导航和工作流等核心状态。部分 store 使用 `pinia-plugin-persistedstate` 持久化到 localStorage。

## 子文档

- [设计原理](design.md) — Store 职责划分、持久化策略
- [实现细节](impl.md) — Store 结构、初始化流程

## 相关 Features

- [[authentication]] — userStore 管理登录状态
- [[dynamic-routing-permission]] — permissionStore 管理路由
- [[layout-system]] — appStore + tagsViewStore 管理布局
- [[data-dictionary]] — dictStore 管理字典缓存
- [[i18n]] — localeStore 管理语言偏好