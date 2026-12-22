---
status: completed
owner: xingyu
source_paths:
  - src/config/axios/index.ts
  - src/config/axios/service.ts
  - src/config/axios/config.ts
  - src/config/axios/errorCode.ts
  - src/api/index.ts
  - src/api/login/index.ts
  - src/api/login/types.ts
  - src/api/infra/apiAccessLog/index.ts
  - src/api/infra/apiErrorLog/index.ts
  - src/api/infra/codegen/index.ts
  - src/api/infra/config/index.ts
  - src/api/infra/dataSourceConfig/index.ts
  - src/api/infra/file/index.ts
  - src/api/infra/fileConfig/index.ts
  - src/api/infra/job/index.ts
  - src/api/infra/jobLog/index.ts
  - src/api/infra/redis/index.ts
  - src/api/system/area/index.ts
  - src/api/system/dept/index.ts
  - src/api/system/dict/dict.data.ts
  - src/api/system/dict/dict.type.ts
  - src/api/system/loginLog/index.ts
  - src/api/system/menu/index.ts
  - src/api/system/notice/index.ts
  - src/api/system/operatelog/index.ts
  - src/api/system/permission/index.ts
  - src/api/system/post/index.ts
  - src/api/system/role/index.ts
  - src/api/system/tenant/index.ts
  - src/api/system/tenantPackage/index.ts
  - src/api/system/user/index.ts
  - src/api/system/mail/account/index.ts
  - src/api/system/mail/log/index.ts
  - src/api/system/mail/template/index.ts
  - src/api/system/notify/message/index.ts
  - src/api/system/notify/template/index.ts
  - src/api/system/oauth2/client.ts
  - src/api/system/oauth2/token.ts
  - src/api/system/sms/smsChannel/index.ts
  - src/api/system/sms/smsLog/index.ts
  - src/api/system/sms/smsTemplate/index.ts
  - src/api/system/social/client/index.ts
  - src/api/system/social/user/index.ts
last_updated: 2026-06-17
---

# HTTP API 层

## Overview

基于 Axios 的统一 HTTP 请求层，覆盖配置管理、请求/响应拦截、错误处理、Token 注入与自动刷新。全系统 48+ API 模块均基于此层构建。

## 子文档

- [设计原理](design.md) — 拦截器链、错误码模型
- [实现细节](impl.md) — 请求流程、API 模块结构

## 相关 Features

- [[authentication]] — Token 注入与刷新
- [[dynamic-routing-permission]] — 路由守卫调用 API
- [[system-management]] — 所有 CRUD API