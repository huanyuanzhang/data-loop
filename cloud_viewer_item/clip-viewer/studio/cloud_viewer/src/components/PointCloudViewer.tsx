import { useEffect, useRef, useState } from 'react'
import { PointCloudEngine } from '@/engine/PointCloudEngine'
import { ColorModeEnum } from '@/engine/types'

interface PointCloudViewerProps {
  /** PCD 文件 URL */
  url: string
  /** 着色模式 */
  colorMode: ColorModeEnum
  /** 点大小 */
  pointSize: number
  /** 是否触发重置视角 */
  resetViewKey: number
  /** 加载完成回调 */
  onLoadComplete?: (info: { pointCount: number; hasColor: boolean; hasIntensity: boolean }) => void
  /** 加载进度回调 */
  onLoadProgress?: (percent: number) => void
  /** 加载状态回调 */
  onLoadingChange?: (loading: boolean) => void
}

/** 着色模式字符串 → 枚举映射 */
export const COLOR_MODE_MAP = {
  height: ColorModeEnum.HEIGHT,
  pure: ColorModeEnum.PURE,
  rgb: ColorModeEnum.RGB,
  intensity: ColorModeEnum.VELOCITY, // 注：Xtreme1 着色器 slot 3 用于 velocity，后续按需扩展 intensity
} as const

export default function PointCloudViewer({
  url,
  colorMode,
  pointSize,
  resetViewKey,
  onLoadComplete,
  onLoadProgress,
  onLoadingChange,
}: PointCloudViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<PointCloudEngine | null>(null)
  const [error, setError] = useState<string | null>(null)

  // 引擎初始化 + 加载 PCD（合并到一个 effect，避免 StrictMode 双重执行导致请求被 abort）
  useEffect(() => {
    if (!containerRef.current || !url) return

    // 标记本次 effect 是否已清理，避免 cleanup 后还设置 state
    let cancelled = false

    const engine = new PointCloudEngine(containerRef.current, {
      pointSize: 1,
      colorMode: ColorModeEnum.HEIGHT,
    })
    engineRef.current = engine

    setError(null)
    onLoadingChange?.(true)
    engine
      .loadPCD(url, {
        load_progress: ({ percent }) => {
          if (!cancelled) onLoadProgress?.(percent)
        },
        load_complete: (info) => {
          if (cancelled) return
          onLoadingChange?.(false)
          onLoadComplete?.(info)
        },
        load_error: (err) => {
          if (cancelled) return
          onLoadingChange?.(false)
          setError(err instanceof Error ? err.message : String(err))
        },
      })
      .catch((err) => {
        if (cancelled) return
        onLoadingChange?.(false)
        // ERR_ABORTED 是 StrictMode cleanup 导致的请求中止，吞掉
        const msg = err instanceof Error ? err.message : String(err)
        if (!/abort/i.test(msg)) {
          setError(msg)
        }
      })

    return () => {
      cancelled = true
      engine.dispose()
      engineRef.current = null
    }
  }, [url])

  // 着色模式
  useEffect(() => {
    engineRef.current?.setColorMode(colorMode)
  }, [colorMode])

  // 点大小
  useEffect(() => {
    engineRef.current?.setPointSize(pointSize)
  }, [pointSize])

  // 重置视角
  useEffect(() => {
    if (resetViewKey > 0) {
      engineRef.current?.resetView()
    }
  }, [resetViewKey])

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-background/80 text-destructive text-sm">
          加载失败：{error}
        </div>
      )}
    </div>
  )
}
