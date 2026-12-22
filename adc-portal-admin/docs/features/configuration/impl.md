# 全局配置 — 实现细节

## ConfigGlobal 组件

包裹在应用根组件外，提供全局配置上下文：
```vue
<ConfigGlobal :size="appStore.size">
  <router-view />
</ConfigGlobal>
```
通过 provide/inject 传递配置，子组件响应式更新。

## 主题切换

ThemeSwitch 组件实现亮色/暗色切换：
1. 切换 appStore.theme 值
2. 在 `<html>` 元素上添加 `dark` class
3. CSS 变量自动切换
4. Element Plus 主题同步切换

## 设置面板

Setting 组件（位于 Layout 右上角齿轮图标）提供可视化配置面板：
- 主题色预览
- 组件尺寸选择
- 标签页开关
- 页脚开关
- 水印开关
- 布局模式切换

## 页面标题

`useTitle` hook 基于 vue-router 当前路由的 meta.title 动态设置 document.title。
支持多语言：通过 i18n 翻译路由标题。