---
status: completed
owner: xingyu
source_paths:
  - src/layout/Layout.vue
  - src/layout/MicroLayout.vue
  - src/components/IFrame/src/IFrame.vue
  - src/layout/components/AppView.vue
  - src/layout/components/ToolHeader.vue
  - src/layout/components/Breadcrumb/index.vue
  - src/layout/components/Collapse/index.vue
  - src/layout/components/ContextMenu/index.vue
  - src/layout/components/Footer/index.vue
  - src/layout/components/LocaleDropdown/index.vue
  - src/layout/components/Logo/index.vue
  - src/layout/components/Menu/index.vue
  - src/layout/components/Message/index.vue
  - src/layout/components/Screenfull/index.vue
  - src/layout/components/Setting/index.vue
  - src/layout/components/SizeDropdown/index.vue
  - src/layout/components/TabMenu/index.vue
  - src/layout/components/TagsView/index.vue
  - src/layout/components/TenantVisit/index.vue
  - src/layout/components/ThemeSwitch/index.vue
  - src/layout/components/UserInfo/index.vue
  - src/layout/components/useRenderLayout.tsx
  - src/views/micro/MicroAppHost.vue
  - src/views/micro/WujieView.vue
  - src/store/modules/app.ts
  - src/store/modules/tagsView.ts
  - src/store/modules/lock.ts
  - src/hooks/web/useTagsView.ts
  - src/hooks/web/useDesign.ts
  - src/hooks/web/usePageLoading.ts
related_tasks:
  - docs/90-tasks/layoutchange/plan.md
  - docs/90-tasks/fix-duplicate-nav-tags/plan.md
last_updated: 2026-06-25
---

# 布局系统

## Overview

提供主应用和微前端两种布局模式，包含侧边导航栏、顶栏、标签页导航、面包屑、主题切换、多语言下拉、全屏、用户信息等 UI 元素。v2 统一左侧栏方案中，宿主通过 `MicroAppHost` 将子应用页面嵌入到统一内容区，子应用嵌入态仅保留内容本身。布局状态由 Pinia 统一管理。微应用页面在标签页层默认不进入缓存，以避免切换左侧菜单时复用旧的微应用实例状态。

## 子文档

- [设计原理](design.md) — 布局模式、状态管理、定制入口
- [实现细节](impl.md) — 组件结构、布局算法
- [GI 主题与交互](gi-theme.md) — 主题入口、页面容器、弹窗与列表约定

## 相关 Features

- [[authentication]] — Layout 承载用户信息展示
- [[micro-frontend]] — MicroLayout 为子应用提供容器
- [[configuration]] — 主题/布局配置持久化
