/**
 * pointCloud slice —— 点云选中集合 / 着色模式 / 点数 / PCD URL 清单
 *
 * <p>映射自 ViewerPage selectedLidarIds/pcColorMode/pcTotalPoints useState 与 lidarUrls。
 * frozenLidarUrlsRef 等纯行为 ref 留引擎内部，不入 store（GT 不继承播放冻结逻辑）。
 *
 * @module store/slices/pointCloudSlice
 */

import type { StateCreator } from 'zustand/vanilla'

import type { PointCloudItem } from '../../components/MultiPointCloudViewer'
import { ColorModeEnum } from '../../engine/types'
import type { ViewerState } from '../viewerStore'

export interface PointCloudSlice {
  /** 选中 Lidar 集合（点云视角多选） */
  selectedLidarIds: ReadonlySet<string>
  /** 着色模式（默认高度渐变） */
  colorMode: ColorModeEnum
  /** 当前点云总点数（统计展示） */
  totalPoints: number
  /** 待加载的多路 PCD URL 清单 */
  lidarUrls: PointCloudItem[]

  setSelectedLidarIds: (ids: ReadonlySet<string>) => void
  /** 切换某路 lidar 选中态（逻辑镜像 ViewerPage handleToggleLidar） */
  toggleLidar: (id: string) => void
  setColorMode: (mode: ColorModeEnum) => void
  setTotalPoints: (total: number) => void
  setLidarUrls: (urls: PointCloudItem[]) => void
}

export const createPointCloudSlice: StateCreator<ViewerState, [], [], PointCloudSlice> = (
  set,
) => ({
  selectedLidarIds: new Set<string>(),
  colorMode: ColorModeEnum.HEIGHT,
  totalPoints: 0,
  lidarUrls: [],
  setSelectedLidarIds: (selectedLidarIds) => set({ selectedLidarIds }),
  toggleLidar: (lidarId) =>
    set((s) => {
      const next = new Set(s.selectedLidarIds)
      if (next.has(lidarId)) {
        next.delete(lidarId)
      } else {
        next.add(lidarId)
      }
      return { selectedLidarIds: next }
    }),
  setColorMode: (colorMode) => set({ colorMode }),
  setTotalPoints: (totalPoints) => set({ totalPoints }),
  setLidarUrls: (lidarUrls) => set({ lidarUrls }),
})