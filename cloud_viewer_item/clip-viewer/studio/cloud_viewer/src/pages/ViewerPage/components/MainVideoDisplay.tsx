/**
 * MainVideoDisplay - 中间主显示区（视频方案，有 camera_video 数据时替代 MainDisplay）
 *
 * 职责：
 *   1. <video> 渲染当前相机视频（无 controls，muted + playsInline）
 *   2. 流式分流：bos 预签名 URL（http(s)）直接交给 video.src（BOS 原生 Range 边下边播）；
 *      本地 /clips/file URL 走 Blob 整段下载 → objectURL（切换即 revoke）
 *   3. contain 几何自管：video 与透明投影叠加 canvas 同 rect 精确对齐
 *      （ResizeObserver 150ms 防抖，与 MainDisplay 同款）
 *   4. phase 状态机防闪帧：loadeddata 定位 pts[当前帧] → seeked 后才显示
 *   5. error → 签名过期重签一次并从 currentTime 恢复；仍失败 / 15s 超时 → onError 降级 canvas
 *
 * 帧同步由 useVideoSync 承担（主时钟从属），本组件只管渲染与加载生命周期。
 *
 * @module pages/ViewerPage/components/MainVideoDisplay
 */

import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'

import type { ProjectionResult } from '../../../utils/projection'
import { buildProjectionOverlay, computeContainTransform } from '../../../utils/canvasDraw'
import { isGeometryLinear, type VideoGeometry } from '../../../services/cameraVideoApi'
import { useVideoSync } from '../../../hooks/useVideoSync'

interface MainVideoDisplayProps {
  /** 视频地址：bos 预签名 URL（http(s)）或本地 /clips/file URL */
  videoUrl: string
  /** pts 表（秒），与前端帧号一一对应 */
  pts: Float64Array
  /** 视频几何（投影叠加线性映射守卫） */
  geometry: VideoGeometry | null
  frameIndex: number
  isPlaying: boolean
  isWaiting: boolean
  /** 倍速 */
  speed: number
  /** 主画面视图是否可见（常驻挂载，隐藏时 false → 暂停帧同步，避免后台漂移校正） */
  active: boolean
  /** 主相机投影结果（可选，投影开启且非播放时存在） */
  projection?: ProjectionResult | null
  /** 相机原图宽度（投影坐标基准） */
  nativeWidth?: number
  /** 相机原图高度（投影坐标基准） */
  nativeHeight?: number
  /** 投影点透明度（0~1） */
  opacity?: number
  /** 加载失败（重签后仍失败/超时）：该相机降级 canvas */
  onError: () => void
  /** 签名过期重签（仅 bos；返回新 URL，失败 null） */
  onResign?: () => Promise<string | null>
}

/** 视频加载超时（ms）：超时降级 canvas */
const LOAD_TIMEOUT_MS = 15000


/** contain 绘制区（容器坐标） */
interface DrawRect {
  x: number
  y: number
  w: number
  h: number
}

function MainVideoDisplay({
  videoUrl,
  pts,
  geometry,
  frameIndex,
  isPlaying,
  isWaiting,
  speed,
  active,
  projection,
  nativeWidth,
  nativeHeight,
  opacity,
  onError,
  onResign,
}: MainVideoDisplayProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)

  /** 实际挂载的 src（远端直连 URL 或本地 Blob objectURL） */
  const [src, setSrc] = useState<string | null>(null)
  /** loading → 定位 seeked 后 visible（防闪帧） */
  const [phase, setPhase] = useState<'loading' | 'visible'>('loading')
  const [rect, setRect] = useState<DrawRect | null>(null)
  /** loadedmetadata 后的真实视频尺寸（驱动 rect 重算） */
  const [videoSize, setVideoSize] = useState<{ w: number; h: number } | null>(null)

  const frameIndexRef = useRef(frameIndex)
  frameIndexRef.current = frameIndex
  const ptsRef = useRef(pts)
  ptsRef.current = pts
  /** 重签后从错误时刻恢复（loadeddata 消费一次） */
  const resumeTimeRef = useRef<number | null>(null)
  /** 签名过期仅重签一次 */
  const retriedRef = useRef(false)
  /** 本地 Blob objectURL（切换/卸载即 revoke） */
  const blobUrlRef = useRef<string | null>(null)
  /** Blob 拉取版本号（快速切相机时旧请求作废） */
  const srcVersionRef = useRef(0)

  const isRemote = /^https?:\/\//.test(videoUrl)

  // 帧同步（主时钟从属）：播放状态机 / 暂停 seek / 倍速 / 漂移校正
  useVideoSync({ videoRef, active, isPlaying, isWaiting, frameIndex, pts, speed })

  // ===== src 解析：远端直连 / 本地 Blob =====
  useEffect(() => {
    setPhase('loading')
    setVideoSize(null)
    retriedRef.current = false
    resumeTimeRef.current = null
    const version = ++srcVersionRef.current

    if (isRemote) {
      setSrc(videoUrl)
      return
    }

    // 本地数据源：整段 fetch → objectURL（seek 全本地化）
    let cancelled = false
    fetch(videoUrl)
      .then((resp) => {
        if (!resp.ok) throw new Error(`视频加载失败: ${resp.status}`)
        return resp.blob()
      })
      .then((blob) => {
        if (cancelled || version !== srcVersionRef.current) return
        const url = URL.createObjectURL(blob)
        if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current)
        blobUrlRef.current = url
        setSrc(url)
      })
      .catch(() => {
        if (!cancelled && version === srcVersionRef.current) onError()
      })
    return () => {
      cancelled = true
    }
  }, [videoUrl, isRemote, onError])

  // 卸载释放 Blob URL
  useEffect(() => {
    return () => {
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current)
        blobUrlRef.current = null
      }
    }
  }, [])

  // ===== 加载超时：15s 未 visible → 降级 =====
  // 仅在视图可见（active）且 <video> 已挂载（rect 就绪）时计时：常驻挂载但 display:none、
  // 或窄布局 hero 宽=0 时容器 0×0，rect 无法计算、<video> 不挂载，若此时计时会误触发降级
  // （markFailed）且本 clip 内不重试，容器恢复宽度后视频也永不出现。rect 就绪后再计时，
  // 布局态由 ResizeObserver 待容器有宽度时自动挂载视频。
  useEffect(() => {
    if (!src || phase === 'visible' || !active || !rect) return
    const timer = window.setTimeout(() => onError(), LOAD_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [src, phase, onError, active, rect])

  // ===== contain 几何：video 与叠加 canvas 同 rect =====
  const computeRect = useCallback(() => {
    const container = containerRef.current
    if (!container) return
    const { width, height } = container.getBoundingClientRect()
    const v = videoRef.current
    const vw = v?.videoWidth || geometry?.encoded_size[0] || 0
    const vh = v?.videoHeight || geometry?.encoded_size[1] || 0
    console.log('[video-diag] computeRect', {
      containerW: width,
      containerH: height,
      videoMounted: !!v,
      videoWidth: v?.videoWidth ?? 0,
      videoHeight: v?.videoHeight ?? 0,
      geometryEncoded: geometry?.encoded_size ?? null,
      vw,
      vh,
    })
    if (width === 0 || height === 0 || vw === 0 || vh === 0) {
      console.warn('[video-diag] computeRect EARLY-RETURN → rect 保持 null，<video> 不会挂载', { width, height, vw, vh })
      return
    }
    const t = computeContainTransform(vw, vh, width, height)
    setRect({ x: t.offsetX, y: t.offsetY, w: t.imgWidth * t.scale, h: t.imgHeight * t.scale })
  }, [geometry])

  // 容器尺寸变化（窗口缩放 / 拖拽分隔条 / 沉浸模式）：150ms 防抖重算
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const ro = new ResizeObserver(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(computeRect, 150)
    })
    ro.observe(container)
    computeRect()
    return () => {
      ro.disconnect()
      if (timer) clearTimeout(timer)
    }
  }, [computeRect])

  // 视频真实尺寸就绪后重算（metadata 可能与 geometry 标称不一致时以实际为准）
  useEffect(() => {
    if (videoSize) computeRect()
  }, [videoSize, computeRect])

  // ===== 投影叠加：与 canvas 降级同一 buildProjectionOverlay，几何守卫防错位 =====
  useEffect(() => {
    const canvas = overlayRef.current
    if (!canvas || !rect || rect.w <= 0 || rect.h <= 0) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(rect.w * dpr)
    canvas.height = Math.round(rect.h * dpr)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.scale(dpr, dpr)
    ctx.clearRect(0, 0, rect.w, rect.h)
    if (
      !projection ||
      !nativeWidth ||
      !nativeHeight ||
      !isGeometryLinear(geometry, nativeWidth, nativeHeight)
    ) {
      return
    }
    const overlay = buildProjectionOverlay(projection, nativeWidth, nativeHeight, rect.w, rect.h)
    if (!overlay) return
    ctx.globalAlpha = opacity ?? 1
    ctx.drawImage(overlay, 0, 0, rect.w, rect.h)
    ctx.globalAlpha = 1
  }, [projection, rect, nativeWidth, nativeHeight, opacity, geometry])

  // ===== 加载生命周期：loadeddata 定位 → seeked 后显示（防闪帧） =====
  const handleLoadedData = useCallback(() => {
    const v = videoRef.current
    console.log('[video-diag] loadeddata', { videoWidth: v?.videoWidth ?? 0, videoHeight: v?.videoHeight ?? 0 })
    if (!v) return
    setVideoSize({ w: v.videoWidth, h: v.videoHeight })
    const target = resumeTimeRef.current ?? ptsRef.current[frameIndexRef.current] ?? 0
    resumeTimeRef.current = null
    if (Math.abs(v.currentTime - target) < 0.001) {
      setPhase('visible')
    } else {
      v.currentTime = target // seeked 事件后置 visible
    }
  }, [])

  const handleSeeked = useCallback(() => {
    setPhase((p) => (p === 'loading' ? 'visible' : p))
  }, [])

  // ===== error：签名过期重签一次并恢复播放位置；仍失败降级 =====
  const handleError = useCallback(() => {
    console.warn('[video-diag] video error', { isRemote, src, code: videoRef.current?.error?.code })
    if (isRemote && !retriedRef.current && onResign) {
      retriedRef.current = true
      resumeTimeRef.current = videoRef.current?.currentTime ?? null
      void onResign().then((url) => {
        if (url) {
          setPhase('loading')
          setSrc(url)
        } else {
          onError()
        }
      })
      return
    }
    onError()
  }, [isRemote, onResign, onError])

  console.log('[video-diag] render', { active, src: src ? 'set' : 'null', rect: rect ? 'set' : 'null', phase, videoWillMount: !!rect })
  return (
    <div ref={containerRef} className="relative h-full w-full bg-canvas">
      {rect && (
        <div
          className="absolute"
          style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
        >
          <video
            ref={videoRef}
            src={src ?? undefined}
            muted
            playsInline
            preload="auto"
            className="block h-full w-full"
            style={{ visibility: phase === 'visible' ? 'visible' : 'hidden' }}
            onLoadedData={handleLoadedData}
            onSeeked={handleSeeked}
            onError={handleError}
          />
          <canvas ref={overlayRef} className="pointer-events-none absolute inset-0 h-full w-full" />
        </div>
      )}

      {/* 加载中指示器（与 MainDisplay 同款） */}
      {phase === 'loading' && (
        <div className="absolute inset-0 flex items-center justify-center bg-canvas/50">
          <Loader2 className="size-6 animate-spin text-muted-foreground/50" />
        </div>
      )}
    </div>
  )
}

export default memo(MainVideoDisplay)