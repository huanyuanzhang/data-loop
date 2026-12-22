# 国际化 — 设计原理

## 解决的问题

面向国内外客户的 ADC 平台需要支持中文和英文界面，并保持后续扩展其他语言的能力。

## 架构策略

1. vue-i18n 作为核心库，配合 `@intlify/unplugin-vue-i18n` 编译器在构建时优化
2. 语言包按模块组织在 `locales/zh-CN.ts` 和 `locales/en.ts` 中
3. 语言偏好持久化到 localStorage

## 扩展方式
- 新增语言只需在 `src/locales/` 下添加新文件，在 `vueI18n plugin` 中注册
- 页面内使用 `useI18n()` hook 的 `t()` 函数进行翻译
- 日期格式化使用 dayjs locale 配合 `useTimeAgo` hook