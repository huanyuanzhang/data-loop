---
status: completed
owner: xingyu
source_paths:
  - src/plugins/vueI18n/index.ts
  - src/locales/zh-CN.ts
  - src/locales/en.ts
  - src/store/modules/locale.ts
  - src/layout/components/LocaleDropdown/index.vue
  - src/hooks/web/useLocale.ts
  - src/hooks/web/useI18n.ts
  - src/hooks/web/useTimeAgo.ts
last_updated: 2026-06-17
---

# 国际化（i18n）

## Overview

基于 vue-i18n 11 的国际化方案，支持中/英文切换。提供语言切换组件、hook 封装和本地化工具函数。

## 子文档

- [设计原理](design.md) — 架构策略、扩展方式
- [实现细节](impl.md) — 语言文件结构、切换流程

## 相关 Features

- [[state-management]] — localeStore 管理语言偏好
- [[layout-system]] — LocaleDropdown 组件