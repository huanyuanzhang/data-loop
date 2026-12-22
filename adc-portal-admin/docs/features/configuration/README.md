---
status: completed
owner: xingyu
source_paths:
  - src/components/ConfigGlobal/index.ts
  - src/components/ConfigGlobal/src/ConfigGlobal.vue
  - src/layout/components/Setting/index.vue
  - src/layout/components/ThemeSwitch/index.vue
  - src/store/modules/app.ts
  - src/hooks/web/useConfigGlobal.ts
  - src/hooks/web/useTitle.ts
  - src/hooks/web/useWatermark.ts
  - src/types/configGlobal.d.ts
last_updated: 2026-06-17
---

# 全局配置

## Overview

提供应用的全局配置能力，包括主题色切换（亮色/暗色）、组件尺寸（large/default/small）、页面标题、水印等。配置通过 Pinia 持久化到 localStorage。

## 子文档

- [设计原理](design.md) — 配置模型、持久化策略
- [实现细节](impl.md) — ConfigGlobal 组件、主题切换

## 相关 Features

- [[layout-system]] — 布局组件消费配置
- [[state-management]] — appStore 管理配置状态
- [[component-library]] — 组件响应 ConfigGlobal 上下文