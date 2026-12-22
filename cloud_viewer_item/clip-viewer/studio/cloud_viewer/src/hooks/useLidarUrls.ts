/**
 * useLidarUrls - 后端代理模式的多路 PCD URL 清单（播放时冻结）
 *
 * <p>自 ViewerPage syncLidarUrls useMemo + frozenLidarUrlsRef 逐行抽出：
 * 非播放时同步构造后端 URL 并更新冻结值；播放时返回冻结值，避免 3D 面板重载。
 * 冻结 ref 为纯行为 ref，留 hook 内部（不入 store）；输出由 ViewerPage 桥接写 store.pointCloud。
 *
 * @module hooks/useLidarUrls
 */

import { useMemo, useRef } from 'react'

import type { DatasetIndex, DataSource, FrameInfo } from '../types'
import { buildMemberUrlBySource } from '../services/api'
import type { PointCloudItem } from '../components/MultiPointCloudViewer'

interface UseLidarUrlsParams {
  /** 是否直连模式（label / BOS 直连开关）：直连时本 hook 返回空清单，URL 由直连异步 effect 提供 */
  directLidar: boolean
  datasetIndex: DatasetIndex | null
  currentFrame: FrameInfo | undefined
  selectedLidarIds: ReadonlySet<string>
  source: DataSource | null
  isPlaying: boolean
}

export function useLidarUrls({
  directLidar,
  datasetIndex,
  currentFrame,
  selectedLidarIds,
  source,
  isPlaying,
}: UseLidarUrlsParams): PointCloudItem[] {
  const frozenLidarUrlsRef = useRef<PointCloudItem[]>([])
  return useMemo<PointCloudItem[]>(() => {
    if (directLidar || !datasetIndex || !currentFrame || !source) return []
    const urls = Array.from(selectedLidarIds)
      .sort()
      .map((id) => {
        const ref = currentFrame.pointClouds[id]
        if (!ref) return null
        return { id, url: buildMemberUrlBySource(source, ref) }
      })
      .filter((x): x is PointCloudItem => x !== null)
    // 非播放时更新冻结值；播放时返回冻结值，避免 3D 面板重载
    if (!isPlaying) {
      frozenLidarUrlsRef.current = urls
    }
    return isPlaying ? frozenLidarUrlsRef.current : urls
  }, [directLidar, datasetIndex, currentFrame, selectedLidarIds, source, isPlaying])
}
