# Architecture Decisions

## ADR-001: Vue 3 + Composition API + TypeScript

**Context**：后端管理系统需要长期维护，选择主流且类型安全的技术栈。
**Decision**：Vue 3 Composition API + TypeScript + Vite 构建。
**Rationale**：Composition API 便于逻辑复用；TypeScript 提升大型项目可维护性；Vite 提供快速 HMR。
**Date**：2024-Q2

## ADR-002: Pinia 作为状态管理

**Context**：需要替代 Vuex，选择一个更简洁、类型友好的状态管理方案。
**Decision**：采用 Pinia，配合 `pinia-plugin-persistedstate` 做持久化。
**Rationale**：Pinia 天然支持 TypeScript、无 mutations 模板代码、支持 Composition API 风格。
**Date**：2024-Q2

## ADR-003: 动态路由 + RBAC 权限模型

**Context**：不同角色看到的菜单和可操作按钮不同，后端管理菜单树。
**Decision**：前端不硬编码路由，登录后根据后端返回的菜单树动态生成路由，配合 v-hasPermi/v-hasRole 指令做按钮级控制。
**Rationale**：后端统一管理权限 → 前端通用化，新增菜单无需前端发版。
**Date**：2024-Q2

## ADR-004: Axios 统一请求层

**Context**：需要统一处理 Token 注入、过期刷新、错误提示和重复请求取消。
**Decision**：基于 Axios 封装统一的 service.ts，通过请求/响应拦截器实现 cross-cutting concerns。
**Rationale**：避免每个 API 调用重复处理认证和错误逻辑。
**Date**：2024-Q2

## ADR-005: WujieVue 微前端方案

**Context**：ADC 平台包含数据采集、数据管理、数据可视化三个独立子应用，需要集成到主应用中。
**Decision**：采用 WujieVue（无界）作为微前端框架，子应用独立开发部署，通过 iframe 沙箱隔离。
**Rationale**：Wujie 相比 qiankun 配置更少、性能更好、对子应用侵入性更小。
**Date**：2024-Q3

## ADR-006: Element Plus 作为基础 UI 库

**Context**：需要成熟的桌面端 UI 组件库。
**Decision**：Element Plus（Vue 3 官方推荐版本）。
**Rationale**：社区成熟、组件丰富、支持国际化、与后台管理系统场景匹配度高。
**Date**：2024-Q2

## ADR-007: 字典数据前端缓存 + 惰性加载

**Context**：系统中有大量类型/状态字段，需要在前端展示为文本标签。
**Decision**：dictStore 按字典类型惰性加载并缓存，DictTag 组件负责渲染，不持久化（每次刷新后重新加载）。
**Rationale**：避免每次刷新全量加载字典；不持久化确保字典修改后刷新即生效。
**Date**：2024-Q2

## ADR-008: pnpm workspace + 单仓库

**Context**：主应用 + 多个微前端子应用需要共享依赖。
**Decision**：pnpm workspace monorepo 结构。
**Rationale**：pnpm 节省磁盘空间、workspace 方便本地 link、统一版本管理。
**Date**：2024-Q2