/**
 * region slice —— GT 自车区域配置（全局持久化，跨 clip 保留）
 *
 * <p>创建时从 localStorage 加载（loadRegions）；每个 action set 后 write-through
 * 回写（saveRegions）。写失败仅提示一次（模块级 flag，避免刷屏）。
 * 区域层渲染由 GtMainView 窄 selector 订阅 regions/showRegions 驱动。
 *
 * @module store/slices/regionSlice
 */

import type { StateCreator } from 'zustand/vanilla'

import type { RegionGroup } from '../../pages/GtAnnotationPage/gt/gtTypes'
import { loadRegions, saveRegions } from '../../services/gtRegionStorage'
import { showToast } from '../../components/ui/Toast'
import type { ViewerState } from '../viewerStore'

export interface RegionSlice {
  /** 区域组清单（全局一份） */
  regions: RegionGroup[]
  /** 区域层总显隐 */
  showRegions: boolean
  addRegion: (group: RegionGroup) => void
  updateRegion: (id: string, patch: Partial<Omit<RegionGroup, 'id'>>) => void
  removeRegion: (id: string) => void
  toggleRegionVisible: (id: string) => void
  toggleShowRegions: () => void
}

/** 写失败提示去重（模块级，一次会话仅提示一次） */
let saveFailedNotified = false

export const createRegionSlice: StateCreator<ViewerState, [], [], RegionSlice> = (set, get) => {
  const initial = loadRegions()

  /** set 后 write-through 持久化（失败提示一次） */
  const commit = (partial: Partial<RegionSlice>) => {
    set(partial)
    const s = get()
    const ok = saveRegions({ version: 1, showRegions: s.showRegions, groups: s.regions })
    if (!ok && !saveFailedNotified) {
      saveFailedNotified = true
      showToast('区域配置保存失败（本地存储不可用）')
    }
  }

  return {
    regions: initial.groups,
    showRegions: initial.showRegions,
    addRegion: (group) => commit({ regions: [...get().regions, group] }),
    updateRegion: (id, patch) =>
      commit({ regions: get().regions.map((g) => (g.id === id ? { ...g, ...patch } : g)) }),
    removeRegion: (id) => commit({ regions: get().regions.filter((g) => g.id !== id) }),
    toggleRegionVisible: (id) =>
      commit({
        regions: get().regions.map((g) => (g.id === id ? { ...g, visible: !g.visible } : g)),
      }),
    toggleShowRegions: () => commit({ showRegions: !get().showRegions }),
  }
}