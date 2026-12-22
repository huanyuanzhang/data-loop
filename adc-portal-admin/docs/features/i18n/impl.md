# 国际化 — 实现细节

## 语言文件结构

`locales/zh-CN.ts` 按模块组织命名空间：
```
{
  common: { /* 通用字段 */ },
  login: { /* 登录页 */ },
  system: { /* 系统管理 */ },
  menu: { /* 菜单名 */ },
  ...
}
```

## 切换流程

```
用户点击 LocaleDropdown
  → localeStore.setLocale(lang)
  → vueI18n 实例切换 locale
  → localStorage 保存偏好
  → dayjs locale 同步切换
  → Element Plus locale 同步切换
```

## 关键实现

### vueI18n 插件初始化（src/plugins/vueI18n/index.ts）
```typescript
import { createI18n } from 'vue-i18n'
import zhCN from '@/locales/zh-CN'
import en from '@/locales/en'

const i18n = createI18n({
  locale: 'zh-CN',
  fallbackLocale: 'zh-CN',
  messages: { 'zh-CN': zhCN, 'en': en }
})
```

### useLocale hook
封装了 locale 切换的后处理逻辑：更新 dayjs locale、Element Plus locale、HTML lang 属性等。