/**
 * useCurrentFrames - 多相机「当前帧」按视图懒加载
 *
 * 职责：
 *   1. 加载「当前活动视角」下各相机格子的当前帧 ImageBitmap（非首帧缩略图）
 *   2. 播放期间冻结（不追帧）；停止/seek 后防抖 600ms 再更新
 *   3. 切数据源 / 切数据集索引时立即清空并作废在途请求
 *   4. 逐相机保留「最新一帧」位图，替换时关闭旧位图，避免内存泄漏
 *
 * 与 useFramePlayer 的关系：useFramePlayer 只负责「选中主相机」的播放缓存，
 * 本 hook 负责「格子化」显示的多路当前帧（九宫格 / 主画面辅助相机 / 点云参考相机）。
 *
 * @module hooks/useCurrentFrames
 */

import { useEffect, useRef, useState } from 'react'
import type { CameraInfo, DataSource, DatasetIndex } from '../types'
import { fetchMembersBySource, splitMemberRef } from '../services/api'
import type { OriginalTarIndex } from './useOriginalCameraTars'

/** 停止/seek 后更新当前帧的防抖时长（ms） */
const UPDATE_DEBOUNCE_MS = 600
/** 当前帧格子图像压缩高度（与播放帧一致，兼顾清晰度与带宽/内存） */
const CURRENT_FRAME_HEIGHT = 480
/** 首帧请求部分相机失败时的自动重试次数（避免瞬时网络竞争导致永久「加载中」） */
const MAX_MISSING_RETRIES = 1

interface UseCurrentFramesOptions {
  source: DataSource | null
  datasetIndex: DatasetIndex | null
  currentFrameIndex: number
  /** 当前视角需要显示的相机列表 */
  cameras: CameraInfo[]
  isPlaying: boolean
  /** 取原图高清（raw 原字节、解码不降采样）；默认 false = 480p 压缩帧。仅焦点大图等单帧场景开启 */
  original?: boolean
  /** 原始 tar 索引（cameraId → frameIndex → 原始 tar 相对路径，来自 useOriginalCameraTars）。
   * original=true 时以原始句柄替换 viewer 预览句柄；缺失时回退预览句柄（不白屏） */
  originalTars?: OriginalTarIndex | null
}

function closeBitmapSafe(bitmap: ImageBitmap | null | undefined): void {
  if (!bitmap) return
  try {
    bitmap.close()
  } catch {
    /* ImageBitmap 已关闭时忽略 */
  }
}

function sourceKey(source: DataSource | null): string {
  if (!source) return ''
  return source.kind === 'clip'
    ? `clip|${source.clipRoot}|${source.version}|${source.profile}`
    : `label|${source.rawUrl}`
}

export function useCurrentFrames({
  source,
  datasetIndex,
  currentFrameIndex,
  cameras,
  isPlaying,
  original = false,
  originalTars = null,
}: UseCurrentFramesOptions): Map<string, ImageBitmap> {
  const [frames, setFrames] = useState<Map<string, ImageBitmap>>(new Map())
  const framesRef = useRef(frames)
  framesRef.current = frames

  const timerRef = useRef<number | null>(null)
  // 每轮拉取一个 AbortController：source/profile 切换时真正中断在途网络请求，
  // 释放浏览器同域并发连接，避免旧请求阻塞新数据源的加载
  const abortRef = useRef<AbortController | null>(null)

  // 数据源 / 数据集索引切换：render 阶段同步清空，作废在途任务（竞态防护）
  const key = sourceKey(source)
  const lastKeyRef = useRef(key)
  const lastIndexRef = useRef<DatasetIndex | null>(datasetIndex)
  if (lastKeyRef.current !== key || lastIndexRef.current !== datasetIndex) {
    lastKeyRef.current = key
    lastIndexRef.current = datasetIndex
    abortRef.current?.abort()
    abortRef.current = null
    for (const bitmap of framesRef.current.values()) closeBitmapSafe(bitmap)
    setFrames(new Map())
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }

  useEffect(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }

    // 播放中：冻结，保持当前已加载帧
    if (isPlaying) return

    // 诊断日志：观测 originalTars 就绪后 effect 是否重跑（仅暂停时输出，避免播放刷屏）
    if (original) {
      console.log(`[ORIG] 帧效应 frame=${currentFrameIndex} tars=${originalTars ? originalTars.size : 'null'}`)
    }

    if (!source || !datasetIndex) {
      if (framesRef.current.size > 0) {
        for (const bitmap of framesRef.current.values()) closeBitmapSafe(bitmap)
        setFrames(new Map())
      }
      return
    }

    const frame = datasetIndex.frames[currentFrameIndex]
    if (!frame) return

    // 收集目标相机的当前帧句柄
    const orderedIds: string[] = []
    const handles: string[] = []
    for (const cam of cameras) {
      const previewHandle = frame.images[cam.id]
      if (!previewHandle) continue
      // original：原始 tar 句柄 = 原始路径#frameId（frameId 与预览句柄共用）；
      // 索引未加载/缺项时回退预览句柄，保证不白屏
      const originalTar = original ? originalTars?.get(cam.id)?.get(currentFrameIndex) : undefined
      // 诊断日志：索引已就绪但该帧缺项（如对齐索引缺帧）→ 回退预览
      if (original && originalTars && !originalTar) {
        console.log(`[ORIG] 原始tar缺项(回退预览) frame=${currentFrameIndex} cam=${cam.id}`)
      }
      const handle = originalTar
        ? `${originalTar}#${splitMemberRef(previewHandle).frame}`
        : previewHandle
      orderedIds.push(cam.id)
      handles.push(handle)
    }

    if (handles.length === 0) {
      if (framesRef.current.size > 0) {
        for (const bitmap of framesRef.current.values()) closeBitmapSafe(bitmap)
        setFrames(new Map())
      }
      return
    }

    let cancelled = false
    const controller = new AbortController()
    abortRef.current = controller
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      void (async () => {
        try {
          // 诊断日志（统一 [ORIG] 前缀，确认后可移除）：replaced=true 表示已用原始 tar 句柄
          if (original) {
            console.log(`[ORIG] 帧请求 frame=${currentFrameIndex} ${orderedIds.map((id, i) => `cam=${id} replaced=${handles[i] !== frame.images[id]} handle=${handles[i]}`).join(' ; ')}`)
          }
          const bitmaps = await fetchMembersBySource(
            source,
            handles,
            controller.signal,
            original,
            original ? undefined : CURRENT_FRAME_HEIGHT,
          )

          // 首帧瞬时网络竞争兜底：有句柄但未解出位图的成员，重试一次
          // （避免个别相机因单次失败而永久停留在「加载中」）
          const missing: number[] = []
          for (let i = 0; i < handles.length; i++) {
            if (!bitmaps.has(i)) missing.push(i)
          }
          for (let retry = 0; retry < MAX_MISSING_RETRIES && missing.length > 0; retry++) {
            if (cancelled) break
            const retryHandles = missing.map((i) => handles[i])
            try {
              const retryBitmaps = await fetchMembersBySource(
                source,
                retryHandles,
                controller.signal,
                original,
                original ? undefined : CURRENT_FRAME_HEIGHT,
              )
              for (let k = 0; k < missing.length; k++) {
                const bmp = retryBitmaps.get(k)
                if (bmp) bitmaps.set(missing[k], bmp)
              }
            } catch (e) {
              console.warn('[useCurrentFrames] 缺帧重试失败:', e)
            }
            // 重新统计仍缺失的成员
            const still: number[] = []
            for (const i of missing) {
              if (!bitmaps.has(i)) still.push(i)
            }
            missing.length = 0
            missing.push(...still)
          }

          if (cancelled) {
            for (const bitmap of bitmaps.values()) closeBitmapSafe(bitmap)
            return
          }

          // 诊断日志：重试后仍缺帧 = 该相机本轮无图（焦点大图会短暂空白，潜在风险观测点）
          if (missing.length > 0) {
            console.log(`[ORIG] 重试后仍缺帧(该相机暂时无图) frame=${currentFrameIndex} cams=${missing.map((i) => orderedIds[i]).join(',')} handles=${missing.map((i) => handles[i]).join(' ; ')}`)
          }
          // 诊断日志：解码尺寸是「真原图」的直接证据（4K 应为 3840×2160 量级）
          if (original) {
            for (const [i, bmp] of bitmaps) {
              console.log(`[ORIG] 帧解码完成 frame=${currentFrameIndex} cam=${orderedIds[i]} size=${bmp.width}x${bmp.height}`)
            }
          }

          const next = new Map<string, ImageBitmap>()
          for (let i = 0; i < orderedIds.length; i++) {
            const bitmap = bitmaps.get(i)
            if (bitmap) next.set(orderedIds[i], bitmap)
          }
          // 释放被替换的旧帧
          for (const [id, old] of framesRef.current) {
            if (!next.has(id)) closeBitmapSafe(old)
          }
          setFrames(next)
        } catch (err) {
          // AbortError：source/profile 已切换，当前帧请求被主动中断，属预期行为
          if (!(err instanceof DOMException && err.name === 'AbortError')) {
            console.warn('[useCurrentFrames] 当前帧加载失败:', err)
            if (original) {
              console.log(`[ORIG] 帧请求失败 frame=${currentFrameIndex} err=${err instanceof Error ? err.message : String(err)}`)
            }
          }
        }
      })()
    }, UPDATE_DEBOUNCE_MS)

    return () => {
      cancelled = true
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
  }, [source, datasetIndex, currentFrameIndex, cameras, isPlaying, original, originalTars])

  // 卸载时释放全部位图 + 定时器
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
      for (const bitmap of framesRef.current.values()) closeBitmapSafe(bitmap)
    }
  }, [])

  return frames
}