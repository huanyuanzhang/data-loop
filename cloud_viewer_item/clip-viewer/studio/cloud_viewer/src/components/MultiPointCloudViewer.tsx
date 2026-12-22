/**
 * MultiPointCloudViewer - 多路点云 3D 查看器
 *
 * 职责：
 *   1. 管理 PointCloudEngine 生命周期（创建/销毁）
 *   2. 根据 urls prop 加载多路 PCD 到同一引擎的 pointsGroup
 *   3. 暴露着色模式、点大小、重置视角等控制接口
 *   4. 加载状态与错误处理
 *
 * 与 PointCloudViewer 的区别：
 *   - PointCloudViewer 单路 PCD，使用 engine.loadPCD（内部 this.points）
 *   - MultiPointCloudViewer 多路 PCD，直接创建 Points 对象加入 pointsGroup
 *   - 共享同一个 material，所有点云统一着色
 *
 * React 最佳实践：
 *   - 5.9 rerender-split-combined-hooks：engine init 与 PCD 加载分离为独立 effect
 *   - 5.7 rerender-functional-setstate：setState 使用函数式更新
 *   - 5.5 rerender-dependencies：urls 序列化为字符串作为 effect 依赖
 *   - 2.3 bundle-dynamic-imports：three.js 由 engine 内部导入，不在此处重复导入
 *
 * @module components/MultiPointCloudViewer
 */

import { useEffect, useRef, useState } from 'react'
import { Loader2, AlertCircle } from 'lucide-react'

import { PointCloudEngine, EGO_DEFAULT_VIEW } from '@/engine/PointCloudEngine'
import Points from '@/engine/Points'
import { ColorModeEnum } from '@/engine/types'
import type { AnnotationPoint } from '@/utils/projection'

/** 单路点云加载项 */
export interface PointCloudItem {
  /** Lidar ID（如 'front_long'） */
  id: string
  /** PCD 文件完整 URL */
  url: string
}

interface MultiPointCloudViewerProps {
  /** 待加载的多路点云列表 */
  urls: PointCloudItem[]
  /** 着色模式 */
  colorMode: ColorModeEnum
  /** 点大小 */
  pointSize: number
  /** 重置视角触发 key（变化时重置） */
  resetViewKey: number
  /** 加载完成回调 */
  onLoadComplete?: (info: { totalPoints: number }) => void
  /** 加载状态回调 */
  onLoadingChange?: (loading: boolean) => void
  /** 标注模式开关（开启后双击 canvas 进入画线态） */
  annotationEnabled: boolean
  /** 完成一条标注折线回调（esc 结束，>= 2 点） */
  onAnnotationLineComplete?: (points: AnnotationPoint[]) => void
  /** 删除一条标注折线回调（入参为线序号） */
  onAnnotationLineRemove?: (index: number) => void
  /** 平移一条标注折线回调（方向键移动，入参为线序号与移动后顶点） */
  onAnnotationLineMove?: (index: number, points: AnnotationPoint[]) => void
}

/**
 * 将 urls 序列化为稳定字符串 key（避免数组引用变化导致 effect 重跑，遵循 5.5）
 */
function serializeUrls(urls: PointCloudItem[]): string {
  return urls.map((u) => `${u.id}:${u.url}`).join('|')
}

/** 套用默认视角（环绕中心 = 自车；与 GT 主视图共用 EGO_DEFAULT_VIEW 同一参数） */
function applyDefaultView(engine: PointCloudEngine): void {
  engine.camera.position.set(...EGO_DEFAULT_VIEW.position)
  engine.controls.target.set(...EGO_DEFAULT_VIEW.target)
  engine.controls.update()
}

export default function MultiPointCloudViewer({
  urls,
  colorMode,
  pointSize,
  resetViewKey,
  onLoadComplete,
  onLoadingChange,
  annotationEnabled,
  onAnnotationLineComplete,
  onAnnotationLineRemove,
  onAnnotationLineMove,
}: MultiPointCloudViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<PointCloudEngine | null>(null)
  const pointsMapRef = useRef<Map<string, Points>>(new Map())
  // 是否已完成首次视角自适应（首次加载点云后置 true；清空点云时重置 false）
  const hasFittedViewRef = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  // urls 序列化 key（原始数组引用每次 render 都不同，序列化后仅在内容变化时改变）
  const urlsKey = serializeUrls(urls)
  // 用 ref 保存最新 urls，供 effect 内部读取（effect 依赖 urlsKey 而非 urls）
  const urlsRef = useRef(urls)
  urlsRef.current = urls

  // ===== Effect 1: 引擎初始化（仅一次） =====
  useEffect(() => {
    if (!containerRef.current) return

    const engine = new PointCloudEngine(containerRef.current, {
      pointSize: 1,
      colorMode: ColorModeEnum.HEIGHT,
    })
    engineRef.current = engine

    return () => {
      // 清理所有 Points 对象
      pointsMapRef.current.forEach((points) => {
        engine.pointsGroup.remove(points)
        points.geometry.dispose()
      })
      pointsMapRef.current.clear()
      engine.dispose()
      engineRef.current = null
    }
  }, [])

  // ===== Effect 2: 加载多路 PCD（依赖 urlsKey） =====
  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return

    let cancelled = false

    // 清理上一批 Points 对象
    pointsMapRef.current.forEach((points) => {
      engine.pointsGroup.remove(points)
      points.geometry.dispose()
    })
    pointsMapRef.current.clear()

    const currentUrls = urlsRef.current
    if (currentUrls.length === 0) {
      // 点云被清空：重置「已自适应视角」标记，下次首次加载时重新套用默认视角
      hasFittedViewRef.current = false
      setError(null)
      setLoading(false)
      onLoadingChange?.(false)
      engine.requestRender()
      return
    }

    setError(null)
    setLoading(true)
    onLoadingChange?.(true)

    // 为每路点云创建 Points 对象，共享 engine.material
    const loadPromises = currentUrls.map(({ id, url }) => {
      const points = new Points(engine.material)
      engine.pointsGroup.add(points)
      pointsMapRef.current.set(id, points)
      return points.loadUrl(url)
    })

    Promise.all(loadPromises)
      .then((results) => {
        if (cancelled) return

        // 更新高度范围 + 强度范围
        engine.updateHeightRange()
        engine.updateIntensityRange()
        // 仅首次加载（从无点云到有点云）时套用默认视角；切换雷达时保留用户当前视角
        if (!hasFittedViewRef.current) {
          applyDefaultView(engine)
          hasFittedViewRef.current = true
        }
        engine.requestRender()

        const totalPoints = results.reduce(
          (sum, data: any) => sum + (data.position?.length ?? 0) / 3,
          0,
        )

        setLoading(false)
        onLoadingChange?.(false)
        onLoadComplete?.({ totalPoints })
      })
      .catch((err) => {
        if (cancelled) return
        const msg = err instanceof Error ? err.message : String(err)
        if (!/abort/i.test(msg)) {
          setError(msg)
        }
        setLoading(false)
        onLoadingChange?.(false)
      })

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlsKey])

  // ===== Effect 3: 着色模式 =====
  useEffect(() => {
    engineRef.current?.setColorMode(colorMode)
  }, [colorMode])

  // ===== Effect 4: 点大小 =====
  useEffect(() => {
    engineRef.current?.setPointSize(pointSize)
  }, [pointSize])

  // ===== Effect 5: 重置视角（回到默认视角：环绕中心 = 自车） =====
  useEffect(() => {
    if (resetViewKey > 0 && engineRef.current) {
      applyDefaultView(engineRef.current)
    }
  }, [resetViewKey])

  // ===== Effect 6: 标注模式开关 =====
  useEffect(() => {
    engineRef.current?.setAnnotationMode(annotationEnabled)
  }, [annotationEnabled])

  // ===== Effect 7: 标注线完成回调（esc 结束一条线） =====
  useEffect(() => {
    engineRef.current?.setAnnotationLineCallback(onAnnotationLineComplete ?? null)
  }, [onAnnotationLineComplete])

  // ===== Effect 8: 标注线删除回调 =====
  useEffect(() => {
    engineRef.current?.setAnnotationLineRemoveCallback(onAnnotationLineRemove ?? null)
  }, [onAnnotationLineRemove])

  // ===== Effect 9: 标注线平移回调 =====
  useEffect(() => {
    engineRef.current?.setAnnotationLineMoveCallback(onAnnotationLineMove ?? null)
  }, [onAnnotationLineMove])

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />

      {/* 加载中指示器 */}
      {loading && (
        <div className="absolute right-3 top-3 flex items-center gap-2 rounded bg-background/80 px-3 py-1.5 text-xs text-muted-foreground backdrop-blur-sm">
          <Loader2 className="size-3 animate-spin" />
          加载点云中...
        </div>
      )}

      {/* 错误提示 */}
      {error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-background/80 text-destructive">
          <AlertCircle className="size-6" />
          <span className="text-sm">点云加载失败</span>
          <span className="max-w-md text-center text-xs text-muted-foreground">
            {error}
          </span>
        </div>
      )}
    </div>
  )
}
