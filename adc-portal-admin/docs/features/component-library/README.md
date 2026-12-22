---
status: completed
owner: xingyu
source_paths:
  - src/components/Form/index.ts
  - src/components/Table/index.ts
  - src/components/Dialog/index.ts
  - src/components/Search/index.ts
  - src/components/ContentWrap/index.ts
  - src/components/ContentDetailWrap/index.ts
  - src/components/CountTo/index.ts
  - src/components/Echart/index.ts
  - src/components/Editor/index.ts
  - src/components/Icon/index.ts
  - src/components/ImageViewer/index.vue
  - src/components/InputPassword/index.ts
  - src/components/UploadFile/index.vue
  - src/components/Verifition/index.vue
  - src/components/DiyEditor/index.vue
  - src/components/DiyEditor/components/mobile/*
  - src/components/FormCreate/index.vue
  - src/components/BasicInfo/index.ts
  - src/components/DictTag/index.ts
  - src/components/Card/index.ts
  - src/components/Backtop/index.ts
  - src/components/JsonEditor/index.ts
  - src/components/MarkdownView/index.ts
  - src/components/IFrame/index.ts
  - src/components/Hightlight/index.ts
  - src/components/Qrcode/index.ts
  - src/components/XButton/index.ts
  - src/components/Sticky/index.ts
  - src/components/Pagination/index.ts
  - src/components/Crontab/index.vue
  - src/components/Cropper/index.vue
  - src/components/ColorInput/index.vue
  - src/components/Map/index.vue
  - src/components/SummaryCard/index.ts
  - src/components/RouterSearch/index.ts
  - src/components/Infotip/index.ts
  - src/components/AppLinkInput/index.vue
  - src/components/Descriptions/index.ts
  - src/components/ConfigGlobal/index.ts
  - src/components/ShortcutDateRangePicker/index.ts
  - src/components/VerticalButtonGroup/index.ts
  - src/components/UserSelectForm/index.vue
  - src/components/DeptSelectForm/index.vue
  - src/components/Draggable/index.vue
  - src/components/MagicCubeEditor/index.vue
  - src/components/Tooltip/index.ts
  - src/components/Error/index.vue
  - src/components/Select/index.vue
last_updated: 2026-11-05
---

# 组件库

## Overview

50+ 可复用组件，覆盖 CRUD 场景（Form/Table/Search/Dialog）、富交互组件（DiyEditor/FormCreate/Map/Editor）、业务组件（DictTag/UploadFile/Verifition）等。注册为全局组件，通过 `unplugin-vue-components` 按需自动导入。其中 `<el-select>` 由本地增强版 Select 接管，多选时自动带复选框与全选/反选。

## 子文档

- [设计原理](design.md) — 组件注册策略、设计原则
- [实现细节](impl.md) — 关键组件实现要点

## 相关 Features

- [[system-management]] — CRUD 组件在管理页面中的使用
- [[configuration]] — ConfigGlobal 提供全局配置
- [[layout-system]] — DiyEditor 支持页面可视化编排