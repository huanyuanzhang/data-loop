/**
 * ViewerStoreProvider —— 每实例 store Provider
 *
 * <p>useState 惰性初始化保证 store 每实例只创建一次（与 ViewerPage 同生命周期）；
 * entrySource 转工厂决定 rootPath 预填与 source 派生。
 * hook（useViewerStore/useViewerEngines/useShallow）见 ./useViewerStore。
 *
 * @module store/ViewerStoreProvider
 */

import { useState } from 'react'
import type { ReactNode } from 'react'

import type { EntrySource } from '../types'
import { createViewerStore } from './viewerStore'
import { ViewerStoreContext } from './useViewerStore'

interface ViewerStoreProviderProps {
  /** 入口数据源（外部平台跳转；null = 默认 clip 手动流程） */
  entrySource?: EntrySource | null
  children: ReactNode
}

export function ViewerStoreProvider({ entrySource = null, children }: ViewerStoreProviderProps) {
  // 惰性初始化：仅首次渲染创建 store，后续渲染恒等复用（不用 ref 避免 render 期读 ref）
  const [store] = useState(() => createViewerStore(entrySource))
  return <ViewerStoreContext.Provider value={store}>{children}</ViewerStoreContext.Provider>
}