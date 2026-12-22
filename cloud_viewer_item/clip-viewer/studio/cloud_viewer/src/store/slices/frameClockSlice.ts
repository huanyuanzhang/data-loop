/**
 * frameClock slice —— 帧时钟（当前帧 / 播放态 / 等待态 / 倍速）
 *
 * <p>映射自 ViewerPage currentFrameIndex/playbackSpeed useState 与 usePlayback 响应式输出。
 * totalFrames 为派生 selector（selectTotalFrames），不落 state，避免双事实源。
 *
 * <p>play/pause/toggle/seek 为简单委托 playback 引擎句柄；次相机起播/缓存作废等
 * 业务编排仍在 ViewerPage（读 engines + 派生态），GT 模式无次相机可直接用本 slice actions。
 *
 * @module store/slices/frameClockSlice
 */

import type { StateCreator } from 'zustand/vanilla'

import type { ViewerState } from '../viewerStore'

export interface FrameClockSlice {
  /** 当前帧索引（0-based） */
  currentFrameIndex: number
  /** 是否正在播放（usePlayback 引擎写入） */
  isPlaying: boolean
  /** strictWait 模式缓存等待态（usePlayback 引擎写入，UI loading） */
  isWaiting: boolean
  /** 播放倍速（主时钟帧间隔 + 视频 playbackRate 同速驱动） */
  speed: number

  setCurrentFrameIndex: (index: number) => void
  setIsPlaying: (isPlaying: boolean) => void
  setIsWaiting: (isWaiting: boolean) => void
  setSpeed: (speed: number) => void
  /** 开始播放（委托 playback 引擎；末帧无效由引擎保证） */
  play: () => void
  /** 暂停（委托 playback 引擎） */
  pause: () => void
  /** 切换播放/暂停（委托 playback 引擎） */
  toggle: () => void
  /** 选帧：暂停 + 写当前帧（次相机缓存作废编排在 ViewerPage handleSeek） */
  seek: (index: number) => void
}

/** 总帧数（派生自 datasetIndex，不落 state） */
export const selectTotalFrames = (s: ViewerState): number =>
  s.datasetIndex?.frames.length ?? 0

export const createFrameClockSlice: StateCreator<ViewerState, [], [], FrameClockSlice> = (
  set,
  get,
) => ({
  currentFrameIndex: 0,
  isPlaying: false,
  isWaiting: false,
  speed: 1,
  setCurrentFrameIndex: (currentFrameIndex) => set({ currentFrameIndex }),
  setIsPlaying: (isPlaying) => set({ isPlaying }),
  setIsWaiting: (isWaiting) => set({ isWaiting }),
  setSpeed: (speed) => set({ speed }),
  play: () => get().engines.playback?.play(),
  pause: () => get().engines.playback?.pause(),
  toggle: () => get().engines.playback?.toggle(),
  seek: (index) => {
    get().engines.playback?.pause()
    set({ currentFrameIndex: index })
  },
})