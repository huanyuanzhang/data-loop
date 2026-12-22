/**
 * MainDisplay - 中间主显示区（Canvas 方案）
 *
 * 职责：
 *   1. 用 Canvas 居中绘制当前帧图片（黑边填充模式）
 *   2. 优先从 useFramePlayer 缓存同步读取 ImageBitmap，未命中时降级到异步加载
 *
 * 渲染方案：Canvas + drawBitmapCentered（非 <img> 标签）
 *   - framePlayer.getFrame(frameIndex) 同步读取已缓存帧并绘制
 *   - 未命中（首帧/新相机）时先等批量路径（150p WebP，500ms 兜底），
 *     让 useFramePlayer 的预下载/预热链能补上当前帧，避免首屏走 4K 原图
 *   - 仍未命中时 framePlayer.loadFrame 异步拉取（4K 原图，seek 场景兜底）
 *
 * 关键设计：
 *   - 首帧/新相机 vs seek 分流：避免 4K 原图 GET 走为首屏路径
 *   - 请求版本号：快速切换帧时，旧请求的 .then() 会被丢弃，避免画面错乱
 *   - 防抖 resize：容器尺寸变化（窗口缩放 / 拖拽左右栏分隔条 / 拖拽相机区分隔条等）
 *     用 ResizeObserver 监听容器重绘，150ms 防抖避免拖拽时高频触发
 *   - React.memo：避免 ViewerPage 重渲染时连带重渲染（5.6）
 *
 * @module pages/ViewerPage/components/MainDisplay
 */

import { memo, useEffect, useRef, useState } from 'react'
import { Loader2, ImageIcon } from 'lucide-react'

import type { FramePlayer } from '../../../hooks/useFramePlayer'
import type { ProjectionResult } from '../../../utils/projection'
import { setupCanvas, drawFrame } from '../../../utils/canvasDraw'

interface MainDisplayProps {
  /** 当前帧索引 */
  frameIndex: number
  /** 帧播放器（来自 useFramePlayer，提供缓存帧位图与降级加载） */
  framePlayer: FramePlayer
  /** 次相机慢帧等待中（usePlayback 严格等待态），显示 loading */
  isWaiting: boolean
  /** 主相机投影结果（可选，投影开启且非播放时存在） */
  projection?: ProjectionResult | null
  /** 相机原图宽度（投影坐标基准） */
  nativeWidth?: number
  /** 相机原图高度（投影坐标基准） */
  nativeHeight?: number
  /** 投影点透明度（0~1） */
  opacity?: number
  /** 抑制加载（视频模式：canvas 被 video/占位覆盖）：仅同步画缓存帧垫底，不发起任何拉取，
   *  避免播放逐帧触发 sign-members；降级回 canvas（expected→false）时自动恢复加载 */
  suppressLoading?: boolean
}

/** 单次绘制任务（用于竞态防护） */
interface DrawTask {
  /** 自增版本号，仅当与当前版本一致时才提交绘制 */
  version: number
}

/** 等批量路径的最大时长（ms）。主相机预下载首批 ~100-300ms，留 500ms 兜底 */
const WAIT_BATCH_TIMEOUT_MS = 500

/**
 * 中间主显示区（Canvas 渲染）
 *
 * 用 React.memo 包裹，避免 ViewerPage 重渲染时连带重渲染（5.6）。
 */
function MainDisplay({
  frameIndex,
  framePlayer,
  isWaiting,
  projection,
  nativeWidth,
  nativeHeight,
  opacity,
  suppressLoading = false,
}: MainDisplayProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [hasError, setHasError] = useState(false)

  // 当前绘制任务版本号（每次 frameIndex 变化时自增）
  const drawTaskRef = useRef<DrawTask | null>(null)

  // 投影叠加参数镜像（供同步绘制 / resize 回调读取最新值，避免闭包过期）
  const projectionRef = useRef({ projection, nativeWidth, nativeHeight, opacity })
  projectionRef.current = { projection, nativeWidth, nativeHeight, opacity }

  // 在 Canvas 上绘制当前帧 + 投影叠加（同步绘制，调用方需确保 canvas 仍存在）
  const drawNow = (bitmap: ImageBitmap) => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container) return
    const setup = setupCanvas(canvas, container)
    if (!setup) return
    const p = projectionRef.current
    drawFrame(setup.ctx, bitmap, setup.width, setup.height, {
      projection: p.projection ?? null,
      nativeWidth: p.nativeWidth,
      nativeHeight: p.nativeHeight,
      opacity: p.opacity,
    })
  }

  // 单帧降级：拉 4K 原图（seek 跳出窗口的兜底路径）
  const fallbackLoad = (version: number) => {
    setIsLoading(true)
    setHasError(false)
    framePlayer
      .loadFrame(frameIndex)
      .then((b) => {
        // 异步期间已切换帧，放弃这次绘制
        if (drawTaskRef.current?.version !== version) return
        if (!b) {
          const canvas = canvasRef.current
          const container = containerRef.current
          if (canvas && container) {
            const setup = setupCanvas(canvas, container)
            if (setup) {
              setup.ctx.fillStyle = '#000'
              setup.ctx.fillRect(0, 0, setup.width, setup.height)
            }
          }
          setIsLoading(false)
          return
        }
        drawNow(b)
        setIsLoading(false)
      })
      .catch(() => {
        if (drawTaskRef.current?.version !== version) return
        setHasError(true)
        setIsLoading(false)
      })
  }

  // 加载并绘制当前帧（同步缓存 → 等批量 → 单帧降级）
  const loadAndDraw = async (version: number) => {
    // 1. 同步读缓存
    const cached = framePlayer.getFrame(frameIndex)
    if (cached) {
      drawNow(cached)
      setIsLoading(false)
      return
    }

    // 2. 主相机首帧：先等批量路径（150p WebP 批量，500ms 兜底），避免一上来就走 4K 原图降级
    //    - 次相机：不再预热，直接走单帧原图降级（其起播阶段由 isStarting 分支接管 loading）
    //    - 主相机非首帧（seek）：跳过此步，立即降级以保证响应
    const shouldWaitForBatch = framePlayer.isPrimaryCamera && frameIndex === 0
    if (shouldWaitForBatch) {
      setIsLoading(true)
      setHasError(false)
      await Promise.race([
        framePlayer.ensureFrames(frameIndex, 1),
        new Promise<void>((r) => setTimeout(r, WAIT_BATCH_TIMEOUT_MS)),
      ])
      // 异步等待期间已切换帧，放弃这次绘制
      if (drawTaskRef.current?.version !== version) return

      // 批量路径已就绪：再试一次同步读
      const ready = framePlayer.getFrame(frameIndex)
      if (ready) {
        drawNow(ready)
        setIsLoading(false)
        return
      }
      // 等不到 → 走单帧降级兜底
    }

    // 3. 单帧降级（主相机 seek / 其他相机超时 / 任何兜底）
    fallbackLoad(version)
  }

  // 帧索引变化时重新绘制
  useEffect(() => {
    // 自增版本号，使前序未完成的请求失效
    const version = (drawTaskRef.current?.version ?? 0) + 1
    drawTaskRef.current = { version }
    // 视频模式抑制：canvas 被 video/占位覆盖，仅同步画缓存帧垫底（供降级无缝回 canvas），
    // 不发起任何拉取（fallbackLoad/ensureFrames），杜绝播放逐帧触发 sign-members（bug1）
    if (suppressLoading) {
      const cached = framePlayer.getFrame(frameIndex)
      if (cached) drawNow(cached)
      setIsLoading(false)
      setHasError(false)
      return
    }
    // 次相机起播中：仅显示 loading，不主动降级加载（起播完成后 framePlayer 变化会重新触发）
    if (framePlayer.isStarting) {
      setIsLoading(true)
      setHasError(false)
      return
    }
    void loadAndDraw(version)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frameIndex, framePlayer, projection, suppressLoading])

  // 容器尺寸变化时重新绘制（防抖，避免拖拽时高频重绘）
  // 用 ResizeObserver 监听容器而非 window.resize：拖拽左右栏分隔条 / 相机区分隔条、
  // 收起展开面板、沉浸模式等操作只改变容器尺寸不触发 window resize，
  // 旧方案下这些场景大图不会重绘（画面停留在旧尺寸）
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let timer: ReturnType<typeof setTimeout> | null = null

    const redraw = () => {
      const bitmap = framePlayer.getFrame(frameIndex)
      if (bitmap) drawNow(bitmap)
    }

    const ro = new ResizeObserver(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(redraw, 150)
    })
    ro.observe(container)
    return () => {
      ro.disconnect()
      if (timer) clearTimeout(timer)
    }
    // drawNow 经 projectionRef 读取最新投影参数，无闭包过期问题
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frameIndex, framePlayer])

  return (
    <div ref={containerRef} className="relative h-full w-full bg-canvas">
      <canvas ref={canvasRef} className="block" />

      {/* 加载中指示器（单帧降级 / 次相机慢帧等待） */}
      {(isLoading || isWaiting) && (
        <div className="absolute inset-0 flex items-center justify-center bg-canvas/50">
          <Loader2 className="size-6 animate-spin text-muted-foreground/50" />
        </div>
      )}

      {/* 加载失败提示 */}
      {hasError && (
        <div className="absolute inset-0 flex items-center justify-center bg-canvas">
          <div className="flex flex-col items-center gap-2 text-muted-foreground/50">
            <ImageIcon className="size-8" />
            <span className="text-xs">图片加载失败</span>
          </div>
        </div>
      )}
    </div>
  )
}

export default memo(MainDisplay)