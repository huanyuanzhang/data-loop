---
status: done
owner: bai
source_paths:
  - packages/suite-base/src/i18n/zh-CN/
  - packages/suite-base/src/i18n/index.ts
  - packages/suite-base/src/components/AppSettingsDialog/settings.tsx
  - packages/suite-desktop/src/main/index.ts
  - packages/suite-desktop/src/renderer/index.tsx
  - desktop/renderer/index.ts
last_updated: 2026-06-29
---

# 简体中文 (zh-CN) 国际化支持

> 用户帮助文档：[设置（语言与应用配置）](../../user-guide/business/getting-started/language-settings.md)

为 Lichtblick 新增简体中文（zh-CN）语言支持，覆盖全部 23 个 i18n 命名空间，与现有英文（en）翻译保持结构一致。

> 实现细节见 [impl.md](./impl.md)

## 架构

```
src/i18n/
├── index.ts              ← 语言注册入口（translations = { en, "zh-CN": zhCN }）
├── en/                   ← 英文翻译（23 个命名空间文件）
│   ├── index.ts          ← 命名空间导出桶
│   ├── addPanel.ts
│   ├── appBar.ts
│   ├── ...
│   └── workspace.ts
└── zh-CN/                ← 简体中文翻译（文件结构镜像 en/）
    ├── index.ts
    ├── addPanel.ts
    ├── appBar.ts
    ├── ...
    └── workspace.ts
```

## 设计决策

| 决策                         | 说明                                                                        |
| ---------------------------- | --------------------------------------------------------------------------- |
| 语言代码用 `"zh-CN"`         | 与浏览器 `navigator.language` 返回值一致，便于 LanguageDetector 自动匹配    |
| 首次启动默认语言设为 `zh-CN` | 当前用户群以中文为主，未设置语言时直接进入中文界面，避免桌面端首启回退英文  |
| 文件结构镜像 `en/`           | 每个命名空间一个文件，与英文一一对应，新增 key 时两边同步修改               |
| 插值变量保持原样             | `{{namespace}}`、`{{frameId}}` 等模板变量不翻译，确保运行时参数正常替换     |
| 专有名词保留英文             | 如 `Header Stamp`、`Receive Time`、`Turbo`、`Foxglove` 等保持原文，避免歧义 |
| 覆盖全部 23 个命名空间       | 杜绝混合中英文界面                                                          |

## 文件清单

| 文件                                                                          | 职责                                       |
| ----------------------------------------------------------------------------- | ------------------------------------------ |
| `packages/suite-base/src/i18n/index.ts`                                       | 注册 `zh-CN` 语言，`Language` 类型自动扩展 |
| `packages/suite-base/src/components/AppSettingsDialog/settings.tsx`           | Settings 中的语言选项和默认值              |
| `packages/suite-desktop/src/main/index.ts`                                    | Electron 主进程首启语言选择                |
| `packages/suite-desktop/src/renderer/index.tsx` / `desktop/renderer/index.ts` | 桌面渲染进程首屏语言与默认配置注入         |
| `packages/suite-base/src/i18n/zh-CN/index.ts`                                 | 命名空间导出桶，结构与 `en/index.ts` 一致  |
| `packages/suite-base/src/i18n/zh-CN/*.ts`                                     | 23 个命名空间翻译文件，每个对应一个功能域  |

## 子文档路由

| 文档                 | 内容                                   |
| -------------------- | -------------------------------------- |
| [impl.md](./impl.md) | 实现细节：注册方式、加载流程、测试覆盖 |
