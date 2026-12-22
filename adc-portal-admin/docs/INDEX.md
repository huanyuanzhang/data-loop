# Documentation Index

这是项目知识库的唯一入口。

## Read Order

1. `docs/00-overview/project-summary.md` — 项目总览
2. `docs/01-architecture/module-boundaries.md` — 模块边界
3. 对应 feature 文档：`docs/features/<name>/README.md` → `design.md` → `impl.md`

## Project Overview

| Document | Description |
|---|---|
| [Project Summary](00-overview/project-summary.md) | 项目总览、技术栈、核心能力 |
| [Stack Detection](00-overview/stack-detection.md) | 技术栈检测报告 |
| [Repository Tree](00-overview/repository-tree.md) | 完整文件目录树 |
| [Architecture Context](01-architecture/context.md) | 系统上下文与外部依赖 |
| [Module Boundaries](01-architecture/module-boundaries.md) | 模块职责与边界 |
| [Architecture Decisions](01-architecture/decisions.md) | 架构决策记录 |
| [Module Index](02-modules/index.md) | 模块详情 |

## Feature Index

### 核心架构

| Feature | Status | Summary | Docs |
|---|---|---|---|
| **认证与登录系统** | ✅ completed | 密码/OAuth2/社交/SSO/钉钉统一登录，双阶段认证链路 | [→](features/authentication/) |
| **动态路由与权限** | ✅ completed | 后端菜单树 → 前端动态路由，v-hasPermi/v-hasRole 指令 | [→](features/dynamic-routing-permission/) |
| **布局系统** | ✅ completed | 主布局/微前端布局，TagsView、菜单、面包屑、主题 | [→](features/layout-system/) |
| **HTTP API 层** | ✅ completed | Axios 统一请求层，Token 注入/刷新，48+ API 模块 | [→](features/http-api-layer/) |
| **状态管理** | ✅ completed | Pinia 8 模块，持久化策略，状态初始化流程 | [→](features/state-management/) |
| **国际化** | ✅ completed | vue-i18n 11，中/英文切换，语言包管理 | [→](features/i18n/) |

### 微前端

| Feature | Status | Summary | Docs |
|---|---|---|---|
| **微前端架构** | ✅ completed | 混合挂载微前端：Wujie + iframe，子应用（数据采集/管理/可视化） | [→](features/micro-frontend/) |

### 业务功能

| Feature | Status | Summary | Docs |
|---|---|---|---|
| **系统管理** | ✅ completed | 用户/角色/菜单/部门/租户/OAuth2/邮件/短信/通知 CRUD | [→](features/system-management/) |
| **基础设施管理** | ✅ completed | 代码生成/配置/文件/任务调度/Redis/日志/监控 | [→](features/infrastructure/) |
| **数据字典** | ✅ completed | 统一字典管理，dictStore 缓存，DictTag 渲染 | [→](features/data-dictionary/) |
| **切片数据** | ✅ completed | 数据资产-切片数据查询页，多条件筛选+分页+下载 | [→](features/data-slice/) |
| **数据集** | 🚧 in progress | 数据集列表、新建、详情、版本与仿真 Clip 评价配置 | [→](features/data-dataset/) |
| **Tagger 标签管理** | 🚧 in progress | Tagger 列表/详情、标签值级关联、按标签反查 | [→](features/tag/) |
| **Trigger 控制台** | 🚧 in progress | Trigger 规则、配置、版本、发布、事件与上传任务管理 | [→](features/trigger-console/) |
| **开放平台管理** | ✅ completed | 应用、API、服务组和授权管理页面 | [→](features/open-platform-admin/) |
| **测试平台** | 🚧 in progress | 测试用例库、测试计划、数采计划、出车记录（已开发，待联调验收） | [→](features/vehicle-test/) |

### 基础能力

| Feature | Status | Summary | Docs |
|---|---|---|---|
| **组件库** | ✅ completed | 50+ 全局注册组件，CRUD 核心组件，DiyEditor/FormCreate | [→](features/component-library/) |
| **全局配置** | ✅ completed | 主题/尺寸/标签页/水印，可持久化用户偏好 | [→](features/configuration/) |

## Parent-Child Relationships

```
项目 (adc-portal-admin)
├── 核心架构
│   ├── 认证与登录系统 → 动态路由与权限 → HTTP API 层
│   ├── 布局系统 → 全局配置
│   └── 状态管理 → 国际化 → 数据字典
├── 微前端架构 (基于认证 + 布局系统)
├── 业务功能
│   ├── 系统管理 (基于组件库 + 数据字典 + 动态路由)
│   └── 基础设施管理 (基于组件库)
└── 基础能力
    ├── 组件库 (基于 Element Plus)
    └── 全局配置
```

## Tasks

| Task | Status | Related Feature | Docs |
|---|---|---|---|
| [AI 初始化](../docs/90-tasks/_template/plan.md) | draft | 全部 | [→](../docs/90-tasks/) |
| [trigger-console-menus](../docs/90-tasks/trigger-console-menus/plan.md) | in-progress | Trigger 控制台 | [→](../docs/90-tasks/trigger-console-menus/) |
| [trigger-config-management](../docs/90-tasks/trigger-config-management/plan.md) | completed | Trigger 控制台 | [→](../docs/90-tasks/trigger-config-management/) |

## Navigation

- 上一级：[项目根](../CLAUDE.md)
- 概述：[Project Summary](00-overview/project-summary.md)
- 边界：[Module Boundaries](01-architecture/module-boundaries.md)
- 任务：[Task Index](90-tasks/index.md)
