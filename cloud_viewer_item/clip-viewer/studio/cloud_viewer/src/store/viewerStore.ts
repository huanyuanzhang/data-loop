/**
 * viewerStore —— 每实例 zustand store 工厂（共享态唯一事实源）
 *
 * <p>8 slice 合并（state+actions 同置，见 slices/*）+ engines 非响应式槽位。
 * 每个 ViewerPage 实例经 ViewerStoreProvider 创建独立 store（否决模块单例）；
 * 切 clip 由 data slice resetData 重置，天然隔离。
 *
 * <h3>engines 非响应式槽位</h3>
 * <p>行为引擎句柄（framePlayer/annotation/playback）是 store 初始化时创建一次的稳定对象：
 * registerEngines 用 Object.assign 原地更新，不调 set → 不触发重渲染。
 * 组件经 useViewerEngines() 取稳定对象，imperative 调用时读 engines.framePlayer?.xxx
 * （调用时读最新句柄，无 stale closure）；响应式输出（isPlaying/currentFrames/projections 等）
 * 由 ViewerPage 写入响应式 slice。区分「态」与「引擎句柄」，不构成双事实源。
 *
 * @module store/viewerStore
 */

import { createStore } from 'zustand/vanilla'

import type { PlaybackController } from '../hooks/usePlayback'
import type { FramePlayer } from '../hooks/useFramePlayer'
import type { AnnotationApi } from '../types/annotation'
import type { EntrySource } from '../types'
import { createDataSlice, type DataSlice } from './slices/dataSlice'
import { createFrameClockSlice, type FrameClockSlice } from './slices/frameClockSlice'
import { createCameraSlice, type CameraSlice } from './slices/cameraSlice'
import { createPointCloudSlice, type PointCloudSlice } from './slices/pointCloudSlice'
import { createAnnotationSlice, type AnnotationSlice } from './slices/annotationSlice'
import { createGtSlice, type GtSlice } from './slices/gtSlice'
import { createUiSlice, type UiSlice } from './slices/uiSlice'
import { createRegionSlice, type RegionSlice } from './slices/regionSlice'

/** 行为引擎句柄（非响应式；ViewerPage 在 hook 实例化后注册） */
export interface ViewerEngines {
  /** 单帧播放器（useFramePlayer 输出，零改动 hook） */
  framePlayer: FramePlayer | null
  /** 标注 API（useAnnotation 输出） */
  annotation: AnnotationApi | null
  /** 播放控制器（usePlayback 输出） */
  playback: PlaybackController | null
  /** GT title 条播放句柄（ViewerPage 包装回调：次相机编排/播放锁/末帧重播，GtToolbar Pager 消费） */
  gtPlayback: { togglePlay: () => void; seekOrdinal: (ordinal: number) => void } | null
}

/** engines 槽位 + 注册 action（原地更新，不触发订阅） */
interface EnginesSlot {
  engines: ViewerEngines
  registerEngines: (partial: Partial<ViewerEngines>) => void
}

/** store 全量状态（8 slice + engines 槽位） */
export type ViewerState = DataSlice &
  FrameClockSlice &
  CameraSlice &
  PointCloudSlice &
  AnnotationSlice &
  GtSlice &
  UiSlice &
  RegionSlice &
  EnginesSlot

/**
 * 创建每实例 viewer store
 *
 * @param entrySource 入口数据源（决定 rootPath 预填与 source 派生）
 */
export function createViewerStore(entrySource: EntrySource | null = null) {
  // 稳定对象：store 初始化创建一次，registerEngines 原地更新，恒等不变
  const engines: ViewerEngines = { framePlayer: null, annotation: null, playback: null, gtPlayback: null }
  return createStore<ViewerState>()((set, get, api) => ({
    ...createDataSlice(entrySource)(set, get, api),
    ...createFrameClockSlice(set, get, api),
    ...createCameraSlice(set, get, api),
    ...createPointCloudSlice(set, get, api),
    ...createAnnotationSlice(set, get, api),
    ...createGtSlice(set, get, api),
    ...createUiSlice(set, get, api),
    ...createRegionSlice(set, get, api),
    engines,
    // 刻意不调 set：句柄注册是 imperative 基建，非响应式态
    registerEngines: (partial) => {
      Object.assign(engines, partial)
    },
  }))
}

/** 每实例 store 类型（Provider / useViewerStore 消费） */
export type ViewerStore = ReturnType<typeof createViewerStore>