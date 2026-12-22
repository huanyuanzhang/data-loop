---
status: completed
owner: xingyu
source_paths:
  - src/views/infra/apiAccessLog/index.vue
  - src/views/infra/apiErrorLog/index.vue
  - src/views/infra/codegen/index.vue
  - src/views/infra/config/index.vue
  - src/views/infra/dataSourceConfig/index.vue
  - src/views/infra/demo/demo01/index.vue
  - src/views/infra/demo/demo02/index.vue
  - src/views/infra/demo/demo03/*
  - src/views/infra/druid/index.vue
  - src/views/infra/file/index.vue
  - src/views/infra/fileConfig/index.vue
  - src/views/infra/job/index.vue
  - src/views/infra/redis/index.vue
  - src/views/infra/server/index.vue
  - src/views/infra/skywalking/index.vue
  - src/views/infra/swagger/index.vue
  - src/views/infra/webSocket/index.vue
  - src/views/infra/build/index.vue
  - src/api/infra/*
last_updated: 2026-06-17
---

# 基础设施管理

## Overview

ADC 平台的基础设施运维页面集合，覆盖 API 日志、代码生成、配置管理、文件管理、任务调度、Redis 监控、数据库连接管理、Swagger 文档等运维功能。

## 子文档

- [设计原理](design.md) — 模块划分、导航入口
- [实现细节](impl.md) — 关键页面实现

## 相关 Features

- [[component-library]] — CRUD 组件在管理页面中的应用
- [[system-management]] — 配套的系统管理模块