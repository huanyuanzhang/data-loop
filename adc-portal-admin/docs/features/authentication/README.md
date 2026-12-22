---
status: completed
owner: xingyu
source_paths:
  - src/views/Login/Login.vue
  - src/views/Login/components/LoginForm.vue
  - src/views/Login/components/MobileForm.vue
  - src/views/Login/SocialLogin.vue
  - src/views/Login/OpenLoginCallback.vue
  - src/api/login/index.ts
  - src/api/login/oauth2/index.ts
  - src/api/system/tenant/index.ts
  - src/api/system/oauth2/client/index.ts
  - src/api/system/social/client/index.ts
  - src/api/system/social/user/index.ts
  - src/permission.ts
  - src/router/modules/remaining.ts
  - src/store/modules/user.ts
  - src/config/axios/service.ts
  - src/utils/auth.ts
related_tasks:
  - docs/90-tasks/_template/plan.md
  - docs/90-tasks/remember-unified-login-tenant/plan.md
  - docs/90-tasks/fix-logout-redirect-after-home-removal/plan.md
last_updated: 2026-07-08
---

# 认证与登录系统

## Overview

提供用户身份认证功能，支持多种登录方式：密码登录、OAuth2 授权码登录、社交登录和企业 SSO（单点登录）。其中 ihome / 钉钉统一登录已切换为“统一登录平台认证 → 当前系统落本地 token”的双阶段链路。

## 子文档

- [设计原理](design.md) — 认证流程、Token 管理、安全策略
- [实现细节](impl.md) — 登录流程、路由守卫、Token 刷新

## 相关 Features

- [[dynamic-routing-permission]] — 登录后动态路由生成
- [[http-api-layer]] — Token 注入与刷新拦截器
- [[state-management]] — userStore 用户状态管理
