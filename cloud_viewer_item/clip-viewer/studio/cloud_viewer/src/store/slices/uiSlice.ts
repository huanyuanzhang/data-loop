/**
 * ui slice —— 视图模式 / 沉浸 / 投影开关 / 文件树刷新 / header 元信息
 *
 * <p>映射自 ViewerPage viewMode/focusMode/projectionEnabled/selectedFile/
 * treeNonce/treeRefreshing useState 与 header 派生值（header 由 ViewerPage 计算后写入）。
 * forceRightCollapsed 为 M1 GT 态右栏强制收起预留。
 *
 * @module store/slices/uiSlice
 */

import type { StateCreator } from 'zustand/vanilla'

import type { ViewMode } from '../../pages/ViewerPage/components/toolbar/ViewTabs'
import type { ViewerState } from '../viewerStore'

/** 主画布 header 元信息（clipNo / BOS 地址 / PingCode） */
export interface ViewerHeader {
  clipNo?: string
  clipRoot: string
  pingCode?: string
}

export interface UiSlice {
  /** 视图模式（快速标注 / 九宫格 / 主画面 / 点云） */
  viewMode: ViewMode
  /** 沉浸模式（隐藏标题栏 / 左栏 / 右栏，最大化主视区） */
  focusMode: boolean
  /** 右栏强制收起（GT 态；M1 启用） */
  forceRightCollapsed: boolean
  /** 投影开关（播放时自动关闭/置灰，停止后恢复原态） */
  projectionEnabled: boolean
  /** 文件树选中文件（预览） */
  selectedFile: string | null
  /** 手动刷新序号：递增即重触发文件树请求 */
  treeNonce: number
  /** 文件树刷新中（侧栏图标自旋） */
  treeRefreshing: boolean
  /** 主画布 header 元信息 */
  header: ViewerHeader

  setViewMode: (mode: ViewMode) => void
  toggleFocus: () => void
  setFocusMode: (focusMode: boolean) => void
  setForceRightCollapsed: (collapsed: boolean) => void
  toggleProjection: () => void
  setSelectedFile: (path: string | null) => void
  /** 手动刷新文件树（treeNonce + 1） */
  refreshTree: () => void
  setTreeRefreshing: (refreshing: boolean) => void
  setHeader: (header: ViewerHeader) => void
}

export const createUiSlice: StateCreator<ViewerState, [], [], UiSlice> = (set) => ({
  viewMode: 'quick',
  focusMode: false,
  forceRightCollapsed: false,
  projectionEnabled: false,
  selectedFile: null,
  treeNonce: 0,
  treeRefreshing: false,
  header: { clipRoot: '' },
  setViewMode: (viewMode) => set({ viewMode }),
  toggleFocus: () => set((s) => ({ focusMode: !s.focusMode })),
  setFocusMode: (focusMode) => set({ focusMode }),
  setForceRightCollapsed: (forceRightCollapsed) => set({ forceRightCollapsed }),
  toggleProjection: () => set((s) => ({ projectionEnabled: !s.projectionEnabled })),
  setSelectedFile: (selectedFile) => set({ selectedFile }),
  refreshTree: () => set((s) => ({ treeNonce: s.treeNonce + 1 })),
  setTreeRefreshing: (treeRefreshing) => set({ treeRefreshing }),
  setHeader: (header) => set({ header }),
})