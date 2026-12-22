# 简体中文国际化 — 技术实现

> 总索引见 [README.md](./README.md)

## 一、翻译文件结构

每个英文文件 `en/xxx.ts` 导出 `export const xxx = { ... }`，zh-CN 同名文件导出同结构对象。以 `addPanel` 为例：

```typescript
// en/addPanel.ts
export const addPanel = {
  addPanel: "Add panel",
  noLayoutSelected: "<selectLayoutLink>Select a layout</selectLayoutLink> to get started!",
  // ...
};

// zh-CN/addPanel.ts
export const addPanel = {
  addPanel: "添加面板",
  noLayoutSelected: "<selectLayoutLink>选择一个布局</selectLayoutLink>以开始使用！",
  // ...
};
```

## 二、语言注册

`packages/suite-base/src/i18n/index.ts`：

```typescript
import * as en from "./en";
import * as zhCN from "./zh-CN";

export const translations = { en, "zh-CN": zhCN };
export type Language = keyof typeof translations; // "en" | "zh-CN"
```

`i18next` 初始化时 `resources: translations` 将全部语言的翻译注入框架。`fallbackLng: "en"` 确保缺失 key 时回退英文；同时桌面端可以通过 `initialLanguage` 显式指定首启语言。

## 三、语言检测与切换

浏览器环境通过 `i18next-browser-languagedetector` 自动检测：

```typescript
const browserContextOptions: DetectorOptions = {
  order: ["localStorage", "navigator"],
  caches: ["localStorage"],
};
```

- `navigator.language` 返回 `zh-CN` 时自动匹配对应的翻译资源
- 用户在 Settings 中手动切换后写入 localStorage 持久化
- Electron 桌面端在未保存语言设置时，默认使用 `zh-CN`
- Electron 主进程和渲染进程都可通过 `initialLanguage` 直接指定启动语言，避免首屏先渲染英文再切中文

## 四、TypeScript 类型

类型声明在 `packages/suite-base/src/typings/i18next.d.ts`：

```typescript
import { translations, defaultNS } from "@lichtblick/suite-base/i18n";

declare module "i18next" {
  interface CustomTypeOptions {
    returnNull: false;
    defaultNS: typeof defaultNS;
    resources: (typeof translations)["en"]; // 以 en 作为类型基准
  }
}
```

`resources` 以 `en` 的 shape 作为所有语言的类型基准，zh-CN 结构必须与 en 完全一致才能通过类型检查。新增 key 时须同步更新两边文件。

## 五、已知局限

- `i18next` 的 `CustomTypeOptions.resources` 以 `en` 为单一类型基准，zh-CN 额外的翻译 key（如果比 en 多）不会触发类型提示
- 专有名词（如 `Header Stamp`、`Receive Time`）保持英文，需团队对齐哪些术语必须本地化
