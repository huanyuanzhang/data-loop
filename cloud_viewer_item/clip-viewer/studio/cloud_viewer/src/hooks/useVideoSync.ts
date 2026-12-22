/**
 * useVideoSync - 视频 ↔ 主时钟（currentFrameIndex）从属同步
 *
 * 时钟策略：usePlayback 帧指针为主时钟，视频只是「大图的新渲染器」：
 *   1. 播放状态机：起播/恢复沿权威 resync（currentTime=pts[frameIndex]）+ play；
 *      暂停 → pause + 精确定位；缓冲等待（isWaiting）→ pause 冻结
 *   2. 暂停态 frameIndex 变化（seek/切相机）→ seekTo(pts[i])
 *   3. speed → playbackRate（倍速与主时钟同速）
 *   4. 播放中 250ms 漂移检查：>150ms 才校正（阈值 > 帧周期 100ms，避免逐帧追抖）；
 *      seeking / readyState 不足 / 写后 300ms cooldown 跳过，防回跳
 *
 * @module hooks/useVideoSync
 */

import { useEffect, useRef, type RefObject } from 'react'

/** 漂移检查周期（ms） */
const DRIFT_CHECK_INTERVAL = 250
/** 漂移校正阈值（秒）：>150ms 才校正，大于帧周期 100ms 避免逐帧追抖 */
const DRIFT_THRESHOLD = 0.15
/** currentTime 写入后的冷却期（ms）：期间跳过漂移检查，防 seek 未完成时回跳 */
const WRITE_COOLDOWN = 300

interface UseVideoSyncOptions {
  videoRef: RefObject<HTMLVideoElement | null>
  /** 视频模式是否生效（false 时不做任何同步） */
  active: boolean
  isPlaying: boolean
  /** 主时钟缓冲等待态（冻结视频） */
  isWaiting: boolean
  frameIndex: number
  /** pts 表（秒），与帧号一一对应 */
  pts: Float64Array | null
  /** 倍速 */
  speed: number
}

export function useVideoSync({
  videoRef,
  active,
  isPlaying,
  isWaiting,
  frameIndex,
  pts,
  speed,
}: UseVideoSyncOptions): void {
  // 最新值镜像（interval / 事件回调内读取，避免闭包过期）
  const frameIndexRef = useRef(frameIndex)
  frameIndexRef.current = frameIndex
  const ptsRef = useRef(pts)
  ptsRef.current = pts
  const lastWriteRef = useRef(0)

  /** 精确定位（幂等：已到达目标则不写，避免多余 seeked 事件） */
  const seekTo = (t: number) => {
    const v = videoRef.current
    if (!v || !Number.isFinite(t)) return
    if (Math.abs(v.currentTime - t) < 0.001) return
    v.currentTime = t
    lastWriteRef.current = performance.now()
  }

  // 1. 播放状态机：起播/恢复权威 resync + play；暂停/缓冲 → pause + 定位
  useEffect(() => {
    const v = videoRef.current
    if (!v || !active || !pts) return
    const target = pts[frameIndexRef.current]
    if (target == null) return
    if (isPlaying && !isWaiting) {
      // 起播权威定位：吸收暂停期间累积的漂移，随后播放
      v.currentTime = target
      lastWriteRef.current = performance.now()
      void v.play().catch(() => {
        /* 自动播放策略/加载中断：降级由渲染层 error 链路处理 */
      })
    } else {
      v.pause()
      seekTo(target)
    }
    return () => {
      videoRef.current?.pause()
    }
    // seekTo 经 ref 读取最新值，无闭包过期问题
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, isPlaying, isWaiting, pts])

  // 2. 暂停态帧变化（seek / 切相机）→ 精确定位
  useEffect(() => {
    if (!active || isPlaying || !pts) return
    const target = pts[frameIndex]
    if (target != null) seekTo(target)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frameIndex, active, isPlaying, pts])

  // 3. 倍速 → playbackRate
  useEffect(() => {
    const v = videoRef.current
    if (!v || !active) return
    v.playbackRate = speed
    v.defaultPlaybackRate = speed
  }, [speed, active])

  // 4. 播放中漂移检查（250ms 周期，>150ms 才校正）
  useEffect(() => {
    if (!active || !isPlaying) return
    const id = window.setInterval(() => {
      const v = videoRef.current
      const table = ptsRef.current
      if (!v || !table || v.paused || v.seeking || v.readyState < 2) return
      if (performance.now() - lastWriteRef.current < WRITE_COOLDOWN) return
      const expected = table[frameIndexRef.current]
      if (expected == null) return
      if (Math.abs(v.currentTime - expected) > DRIFT_THRESHOLD) {
        v.currentTime = expected
        lastWriteRef.current = performance.now()
      }
    }, DRIFT_CHECK_INTERVAL)
    return () => window.clearInterval(id)
  }, [active, isPlaying])
}