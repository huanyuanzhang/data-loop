/**
 * useViewerStore —— store React 绑定（Context + selector 订阅）
 *
 * <p>与 ViewerStoreProvider.tsx 分文件：react-refresh/only-export-components（error 级）
 * 要求组件文件只导出组件，hook/常量收敛于此。
 *
 * <p>多字段订阅用 useShallow 避免每渲染新对象导致无限重渲染：
 * {@code useViewerStore(useShallow(s => ({ a: s.x, b: s.y })))}
 *
 * @module store/useViewerStore
 */

import { createContext, useContext } from 'react'
import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'

import type { ViewerEngines, ViewerState, ViewerStore } from './viewerStore'

/** 每实例 store Context（Provider 注入；否决模块单例） */
export const ViewerStoreContext = createContext<ViewerStore | null>(null)

/** selector 订阅 store 态（必须在 ViewerStoreProvider 内使用） */
export function useViewerStore<T>(selector: (s: ViewerState) => T): T {
  const store = useContext(ViewerStoreContext)
  if (!store) throw new Error('useViewerStore must be used within ViewerStoreProvider')
  return useStore(store, selector)
}

/** 行为引擎句柄（稳定对象，订阅恒等不变；imperative 调用时读最新句柄） */
export function useViewerEngines(): ViewerEngines {
  return useViewerStore((s) => s.engines)
}

export { useShallow }