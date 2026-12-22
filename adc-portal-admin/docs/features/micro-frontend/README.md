---
status: completed
owner: xingyu
source_paths:
  - src/micro-apps.ts
  - src/router/modules/remaining.ts
  - src/views/micro/MicroAppHost.vue
  - src/views/micro/WujieView.vue
  - src/components/IFrame/src/IFrame.vue
  - src/layout/components/Menu/src/components/useRenderMenuItem.tsx
  - vite.config.ts
  - .env.dev
  - .env.local
  - .env.stage
  - .env.test
  - .env.prod
  - package.json
  - nginx.conf
  - .claude/skills/menu-management/menu-cli.ts
  - .claude/skills/menu-management/SKILL.md
related_tasks:
  - docs/90-tasks/menu-entry-url-override/plan.md
  - docs/90-tasks/fix-pipeline-dev-test-navigation/plan.md
  - docs/90-tasks/decouple-pipeline-standalone-deploy/plan.md
  - docs/90-tasks/add-slice-analysis-dashboard-micro-app/plan.md
last_updated: 2026-10-20
---

# 微前端架构

## Overview

ADC 门户当前采用“宿主统一承载 + 子应用按类型挂载”的微前端方案：

- 宿主统一使用 `MicroLayout + MicroAppHost`
- 子应用菜单统一落在宿主权限路由体系里
- 子应用入口支持云端菜单 `component` 的 `entryUrl` 参数覆盖，旧菜单继续使用本地环境配置
- 运行时根据 `src/micro-apps.ts` 的 `type` 决定走 `Wujie` 还是原生 `iframe`
- 部署同时支持：
  - 独立域名部署，例如 `https://traffic-viewer-test02.deepway-inc.com/`
  - 同域路径部署，例如 `/foo/`

当前已接入的子应用包括：

- `data-collection`：`Wujie`
- `data-management`：`Wujie`
- `data-visualization`：`iframe`
- `slice-analysis-dashboard`：`iframe`
- `pipeline`：`Wujie`，当前通过独立仓库 `pipline-frontend` 发布到独立子域名，宿主只负责嵌入访问
- ADC 开放平台管理后台已迁移为宿主内原生页面，不再作为 Wujie 子应用挂载

## 子文档

- [设计原理](design.md) — 挂载模型、统一菜单与承载关系
- [实现细节](impl.md) — 宿主配置、上下文传递、路由承载、部署约束
- [接入流程](onboarding.md) — 新增子应用的落地步骤、菜单创建、同域部署规范
- [菜单管理 skill](../../../.claude/skills/menu-management/SKILL.md) — 统一维护菜单、入口地址及必要的子应用嵌入检查

## 关键约束

- 远程菜单页面的 `component` 一律写成 `micro/MicroAppHost?appKey=<appKey>`；宿主原生页面直接使用本地视图组件
- 子应用接入宿主后，不能再依赖自己的侧边栏作为主入口；嵌入态应隐藏子应用侧边栏
- 新增子应用时，除了宿主配置和部署配置，还必须同步创建后端菜单
- 独立域名部署的子应用需要保证入口页和静态资源可被宿主跨域加载
- HTTPS 宿主加载独立域名子应用时，入口 URL 必须使用 HTTPS
- 同域部署的子应用仍需保证自己的构建产物可挂在固定路径前缀下

## 相关 Features

- [[layout-system]] — `MicroLayout` 承载宿主页面和子应用页面
- [[dynamic-routing-permission]] — 统一菜单与权限路由生成
