/**
 * gtListPanel —— GT 列表面板懒加载包装（v18 P1，设计 §12.4）
 *
 * <p>插件注册表静态引用列表组件会形成 registry ↔ 组件 ↔ store(gtSlice) ↔ registry
 * 静态循环依赖；经 React.lazy 动态导入断开（组件 chunk 仅在 GT 态首次渲染时加载）。
 * Suspense fallback=null：chunk 加载期列表短暂空白，加载完成自然出现。
 *
 * @module pages/GtAnnotationPage/gt/gtListPanel
 */

import { createElement, lazy, Suspense, type ComponentType } from 'react'

/** 懒加载列表面板（default 导出组件 → 带 Suspense 边界的稳定组件引用） */
export function lazyPanel(load: () => Promise<{ default: ComponentType }>): ComponentType {
  const Inner = lazy(load)
  return function GtLazyListPanel() {
    return createElement(Suspense, { fallback: null }, createElement(Inner))
  }
}
