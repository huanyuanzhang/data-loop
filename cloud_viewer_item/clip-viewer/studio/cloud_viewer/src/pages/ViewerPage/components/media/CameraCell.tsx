/**
 * CameraCell - 单个相机卡片（clip-viewer .cam-cell）
 *
 * 布局：
 *   ┌──────────────────────┐
 *   │ FW PINHOLE   34321pts│  ← .cam-label（深色标题条）
 *   ├──────────────────────┤
 *   │                      │
 *   │   .cam-frame (4:3)   │  ← 当前帧图片 + 可选投影叠加（Canvas 绘制）
 *   │                      │
 *   └──────────────────────┘
 *
 * 设计：
 *   - 整体使用 .cam-cell class（暗色底 #0b1220 + 圆角 + 1px 边框）
 *   - .cam-label 顶部标题条：相机代号 + 模型 + 投影点数
 *   - .cam-frame 用 Canvas 居中绘制「当前帧」图片，投影开启时叠加投影点
 *   - 缺图态：无位图时显示「加载中」占位，.missing 半透明
 *
 * 遵循 React best practices:
 *   - rerender-memo: memo 包裹
 *   - rendering-conditional-render: 用三元而非 &&
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CameraInfo } from '../../../../types'
import {
  projectPolylineToCamera,
  type AnnotationPoint,
  type PixelPoint,
  type ProjectionResult,
} from '../../../../utils/projection'
import {
  setupCanvas,
  drawFrame,
  drawAnnotationPolylines,
  computeContainTransform,
  type PixelPolylineOverlay,
} from '../../../../utils/canvasDraw'
import {
  pickAnnotationHit,
  type AnnotationHitCandidate,
} from '../../../GtAnnotationPage/gt/gtProjectionHit'


interface CameraCellProps {
  /** 相机信息 */
  camera: CameraInfo
  /** 当前帧位图（null 表示尚未加载） */
  bitmap: ImageBitmap | null
  /** 该相机投影结果（可选） */
  projection?: ProjectionResult | null
  /** 投影点透明度（0~1） */
  opacity: number
  /** 是否选中 */
  isSelected: boolean
  /** 点击回调 */
  onClick: (cameraId: string) => void
  /** 标注折线（车辆坐标系，多条）；可选，仅点云视角传入，用于投影高亮显示 */
  annotationLines?: AnnotationPoint[][]
  /** 逐线颜色（与 annotationLines 一一对应）；可选，缺省全局品红（向后兼容） */
  annotationColors?: string[]
  /** 逐线线宽（与 annotationLines 一一对应）；可选，缺省全局线宽（向后兼容） */
  annotationLineWidths?: number[]
  /** 逐线方向箭头开关（与 annotationLines 一一对应）；可选，缺省不绘（lane/avm 米制折线用） */
  annotationArrows?: boolean[]
  /** 已投影像素折线叠加层（native 坐标，绕过 3D 投影；GT 真实 2D 标注用）；可选 */
  pixelOverlay?: PixelPolylineOverlay
  /** 九宫格布局序号（注入 --grid-order，仅 grid 模式 CSS order 生效）；可选 */
  gridOrder?: number
  /** 视图缩放倍率（≥1，1/缺省 = 原有 contain 显示）；可选，仅 GT 焦点大图传入 */
  zoom?: number
  /** 视图平移 X（CSS 像素，zoom>1 时生效）；可选 */
  panX?: number
  /** 视图平移 Y（CSS 像素，zoom>1 时生效）；可选 */
  panY?: number
  /** 逐线标注 id（与 annotationLines 一一对应，反选命中按 id 分组）；可选，仅 GT 焦点大图传入 */
  annotationIds?: string[]
  /** 逐线框中心相机空间深度（与 annotationLines 一一对应，重叠命中最近优先）；可选 */
  annotationDepths?: number[]
  /** 标注反选点击回调（id = 命中框；null = 空击取消选中）；可选，仅 GT 焦点大图传入。
   *  传入后 pointerup ≤4px 判点击走反选分发；onClick 保持原语义（缩略图切相机不受影响） */
  onAnnotationClick?: (id: string | null) => void
}

/** 点击/拖拽判定阈值（像素；范式 AnnotationCanvas / GtMainView） */
const CLICK_DRAG_THRESHOLD = 4
/** 标注命中棱边容差（屏幕像素；按显示比例换算 native，缩放后手感恒定） */
const ANNOTATION_HIT_TOL_PX = 4

/** 诊断日志去重签名（仅观测用，不参与任何渲染/命中逻辑） */
let lastAnnoDiagSig = ''

/** 相机代号映射（id → 短码） */
const CAMERA_CODE: Record<string, string> = {
  front_long: 'FL-LONG',
  front_short: 'FL-SHORT',
  front_wide: 'FL-WIDE',
  leftfront_wide: 'LF-WIDE',
  left_short: 'L-SHORT',
  leftrear_wide: 'LR-WIDE',
  rightfront_wide: 'RF-WIDE',
  right_short: 'R-SHORT',
  rightrear_wide: 'RR-WIDE',
}

interface CameraFrameProps {
  bitmap: ImageBitmap | null
  projection: ProjectionResult | null
  nativeWidth: number
  nativeHeight: number
  opacity: number
  annotationPolylines: PixelPoint[][][]
  annotationColors?: string[]
  annotationLineWidths?: number[]
  annotationArrows?: boolean[]
  pixelOverlay?: PixelPolylineOverlay
  zoom?: number
  panX?: number
  panY?: number
}

/**
 * 相机图像区（Canvas 渲染「当前帧 + 投影叠加」）
 *
 * 抽出为独立 memo 组件：仅当位图/投影变化才重绘，避免父级重渲染波及。
 * 使用 propsRef 保存最新值供 ResizeObserver 回调读取，避免高频重建观察器。
 */
const CameraFrame = memo(function CameraFrame({
  bitmap,
  projection,
  nativeWidth,
  nativeHeight,
  opacity,
  annotationPolylines,
  annotationColors,
  annotationLineWidths,
  annotationArrows,
  pixelOverlay,
  zoom,
  panX,
  panY,
}: CameraFrameProps) {
  const wrapperRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // hover 命中态（绑定计算时的 overlay 引用）；overlay 变化自动失效，无需 effect 重置
  const [hover, setHover] = useState<{ overlay: PixelPolylineOverlay | null; index: number | null }>({
    overlay: null,
    index: null,
  })
  // 有效 hover 索引：仅当命中态对应当前 overlay 才生效（null = 未命中）；单标签避免常显重叠
  const hovered = hover.overlay === pixelOverlay ? hover.index : null

  const propsRef = useRef({
    bitmap,
    projection,
    nativeWidth,
    nativeHeight,
    opacity,
    annotationPolylines,
    annotationColors,
    annotationLineWidths,
    annotationArrows,
    pixelOverlay,
    hovered,
    zoom,
    panX,
    panY,
  })

  // effect 内同步最新 props（供 draw / ResizeObserver 回调读取；声明先于 draw effect 保证同帧顺序）
  useEffect(() => {
    propsRef.current = {
      bitmap,
      projection,
      nativeWidth,
      nativeHeight,
      opacity,
      annotationPolylines,
      annotationColors,
      annotationLineWidths,
      annotationArrows,
      pixelOverlay,
      hovered,
      zoom,
      panX,
      panY,
    }
  })

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    const wrapper = wrapperRef.current
    if (!canvas || !wrapper) return
    const p = propsRef.current
    const z = p.zoom && p.zoom > 1 ? p.zoom : 1
    // zoom>1 时扩大像素缓冲重绘（清晰放大）；缺省走原有路径
    const setup = setupCanvas(canvas, wrapper, z)
    if (!setup) return

    if (z > 1) {
      // 绕中心缩放 + 平移：图片与标注线共用同一变换，保证叠画对齐
      const cx = setup.width / 2
      const cy = setup.height / 2
      setup.ctx.translate(cx + (p.panX ?? 0), cy + (p.panY ?? 0))
      setup.ctx.scale(z, z)
      setup.ctx.translate(-cx, -cy)
    }

    if (p.bitmap) {
      // ===== 诊断日志：标注叠画缩放基准核对（纯观测，去重防刷屏）=====
      // 核对 native（投影基准）与 bitmap（实际位图）宽高比是否一致：
      // sx≠sy 说明非等比缩放 → 盒形变；同时覆盖焦点大图（grid-cell-diag 不采集）。
      if (p.annotationPolylines.length > 0) {
        const td = computeContainTransform(p.bitmap.width, p.bitmap.height, setup.width, setup.height)
        const sxd = (td.imgWidth * td.scale) / p.nativeWidth
        const syd = (td.imgHeight * td.scale) / p.nativeHeight
        const sig = `${p.nativeWidth}x${p.nativeHeight}|${p.bitmap.width}x${p.bitmap.height}|${setup.width}x${setup.height}|${p.annotationPolylines.length}`
        if (sig !== lastAnnoDiagSig) {
          lastAnnoDiagSig = sig
          console.log('[gt-draw-diag] ' + JSON.stringify({
            native: `${p.nativeWidth}x${p.nativeHeight}`,
            bitmap: `${p.bitmap.width}x${p.bitmap.height}`,
            canvas: `${setup.width}x${setup.height}`,
            sx: +sxd.toFixed(4), sy: +syd.toFixed(4),
            aspectMismatch: Math.abs(sxd - syd) > 1e-3,
            lines: p.annotationPolylines.length,
          }))
        }
      }
      drawFrame(setup.ctx, p.bitmap, setup.width, setup.height, {
        projection: p.projection ?? null,
        nativeWidth: p.nativeWidth,
        nativeHeight: p.nativeHeight,
        opacity: p.opacity,
      })
      drawAnnotationPolylines(
        setup.ctx,
        p.bitmap,
        setup.width,
        setup.height,
        p.annotationPolylines,
        p.nativeWidth,
        p.nativeHeight,
        {
          colors: p.annotationColors,
          // 线宽除以 zoom：变换会放大线宽，除后屏幕线宽保持恒定（z=1 时与原值一致）
          lineWidths: p.annotationLineWidths?.map((w) => w / z),
          lineWidth: 2 / z,
          // 方向箭头（lane/avm 米制折线）：间距/尺寸同除 zoom 保持屏幕恒定
          arrows: p.annotationArrows,
          arrowSpacing: 120 / z,
          arrowSize: 9 / z,
        },
      )
      // 真实 2D 标注叠加（native 像素折线，绕过 3D 投影）：后绘制压 3D 投影上层；
      // casing 外描边区分来源 + 框角标签；线宽/加宽/字号同除 zoom 保持屏幕恒定
      if (p.pixelOverlay && p.pixelOverlay.polylines.length > 0) {
        drawAnnotationPolylines(
          setup.ctx,
          p.bitmap,
          setup.width,
          setup.height,
          p.pixelOverlay.polylines,
          p.nativeWidth,
          p.nativeHeight,
          {
            colors: p.pixelOverlay.colors,
            lineWidths: p.pixelOverlay.lineWidths?.map((w) => w / z),
            lineWidth: 2 / z,
            casings: p.pixelOverlay.casings,
            casingExtraWidth: 3 / z,
            // hover 单标签：仅命中框绘制标签，其余 undefined（常显文字已移除，避免重叠）
            labels: p.pixelOverlay.labels?.map((l, i) => (i === p.hovered ? l : undefined)),
            labelFontSize: 11 / z,
          },
        )
      }
    } else {
      setup.ctx.fillStyle = '#000'
      setup.ctx.fillRect(0, 0, setup.width, setup.height)
    }
  }, [])

  // 位图 / 投影 / 视图变换变化时重绘
  useEffect(() => {
    draw()
  }, [draw, bitmap, projection, nativeWidth, nativeHeight, opacity, annotationPolylines, annotationColors, annotationLineWidths, annotationArrows, pixelOverlay, hovered, zoom, panX, panY])

  // 容器尺寸变化时重绘（ResizeObserver，避免直接监听 window resize）
  useEffect(() => {
    const wrapper = wrapperRef.current
    if (!wrapper) return
    const observer = new ResizeObserver(() => draw())
    observer.observe(wrapper)
    return () => observer.disconnect()
  }, [draw])

  // 命中测试：客户端坐标 → 反 zoom/pan → 反 contain → native 像素 → 矩形 point-in-rect（逆序取最上层）
  const hitTest = useCallback((clientX: number, clientY: number): number | null => {
    const wrapper = wrapperRef.current
    const p = propsRef.current
    if (!wrapper || !p.bitmap || !p.pixelOverlay) return null
    const rect = wrapper.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return null
    const z = p.zoom && p.zoom > 1 ? p.zoom : 1
    let cx = clientX - rect.left
    let cy = clientY - rect.top
    if (z > 1) {
      const cx0 = rect.width / 2
      const cy0 = rect.height / 2
      cx = (cx - cx0 - (p.panX ?? 0)) / z + cx0
      cy = (cy - cy0 - (p.panY ?? 0)) / z + cy0
    }
    const t = computeContainTransform(p.bitmap.width, p.bitmap.height, rect.width, rect.height)
    const sx = (t.imgWidth * t.scale) / p.nativeWidth
    const sy = (t.imgHeight * t.scale) / p.nativeHeight
    if (!(sx > 0) || !(sy > 0)) return null
    const u = (cx - t.offsetX) / sx
    const v = (cy - t.offsetY) / sy
    const polys = p.pixelOverlay.polylines
    for (let i = polys.length - 1; i >= 0; i--) {
      const seg = polys[i][0]
      if (!seg || seg.length < 4) continue
      let minU = Infinity
      let minV = Infinity
      let maxU = -Infinity
      let maxV = -Infinity
      for (const pt of seg) {
        if (pt.u < minU) minU = pt.u
        if (pt.v < minV) minV = pt.v
        if (pt.u > maxU) maxU = pt.u
        if (pt.v > maxV) maxV = pt.v
      }
      if (u >= minU && u <= maxU && v >= minV && v <= maxV) return i
    }
    return null
  }, [])

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const idx = hitTest(e.clientX, e.clientY)
      setHover((prev) =>
        prev.overlay === pixelOverlay && prev.index === idx
          ? prev
          : { overlay: pixelOverlay ?? null, index: idx },
      )
    },
    [hitTest, pixelOverlay],
  )

  const onPointerLeave = useCallback(
    () => setHover((prev) => (prev.index === null ? prev : { overlay: null, index: null })),
    [],
  )

  return (
    <div
      ref={wrapperRef}
      className="absolute inset-0"
      onPointerMove={pixelOverlay ? onPointerMove : undefined}
      onPointerLeave={pixelOverlay ? onPointerLeave : undefined}
    >
      <canvas ref={canvasRef} className="block" />
      {!bitmap && (
        <div className="absolute inset-0 grid place-items-center text-xs text-muted-foreground/70">
          加载中
        </div>
      )}
    </div>
  )
})

/**
 * 单个相机卡片（clip-viewer .cam-cell）
 */
function CameraCell({
  camera,
  bitmap,
  projection,
  opacity,
  isSelected,
  onClick,
  annotationLines = [],
  annotationColors,
  annotationLineWidths,
  annotationArrows,
  pixelOverlay,
  gridOrder,
  zoom,
  panX,
  panY,
  annotationIds,
  annotationDepths,
  onAnnotationClick,
}: CameraCellProps) {
  const code = CAMERA_CODE[camera.id] ?? camera.id
  const pointCount = projection?.count ?? 0


  // ===== 诊断日志（仅采集 DOM 实测尺寸与绘制参数，不改动任何功能逻辑）=====
  const buttonRef = useRef<HTMLButtonElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const btn = buttonRef.current
    const frame = frameRef.current
    if (!btn || !frame) return
    // 只采集九宫格视图的日志（主画面 rail / 点云侧栏不输出，避免刷屏）
    if (!btn.closest('.mode-grid')) return

    const measure = () => {
      const btnRect = btn.getBoundingClientRect()
      const frameRect = frame.getBoundingClientRect()
      const canvas = frame.querySelector('canvas')
      const bmpW = bitmap ? bitmap.width : 0
      const bmpH = bitmap ? bitmap.height : 0
      const t =
        frameRect.width > 0 && frameRect.height > 0 && bmpW > 0 && bmpH > 0
          ? computeContainTransform(bmpW, bmpH, frameRect.width, frameRect.height)
          : null
      // 单行 JSON 字符串，方便整行复制
      console.log(
        '[grid-cell-diag] ' +
          JSON.stringify({
            camera: camera.id,
            // 相机原图（索引声明）尺寸与宽高比
            native: `${camera.imageWidth}x${camera.imageHeight}`,
            nativeRatio: Number((camera.imageWidth / camera.imageHeight).toFixed(3)),
            // 实际拿到位图尺寸与宽高比（与 native 不一致则说明图片源有差异）
            bitmap: `${bmpW}x${bmpH}`,
            bitmapRatio: bmpH > 0 ? Number((bmpW / bmpH).toFixed(3)) : null,
            // button(.cam-cell) 与 div(.cam-frame) 实测矩形
            buttonRect: { w: Math.round(btnRect.width), h: Math.round(btnRect.height) },
            frameRect: { w: Math.round(frameRect.width), h: Math.round(frameRect.height) },
            // frame 是否超出 button 边界（你的假设：超出被 overflow:hidden 裁掉）
            frameExceedsButton: {
              left: btnRect.left - frameRect.left > 1,
              right: frameRect.right - btnRect.right > 1,
              top: btnRect.top - frameRect.top > 1,
              bottom: frameRect.bottom - btnRect.bottom > 1,
            },
            // canvas 缓冲/CSS 尺寸（绘制后应有值）
            canvas: canvas
              ? {
                  bufferW: canvas.width,
                  bufferH: canvas.height,
                  cssW: canvas.style.width,
                  cssH: canvas.style.height,
                }
              : null,
            // contain 变换：图片实际绘制区域与占格子高度比例
            contain: t
              ? {
                  scale: Number(t.scale.toFixed(4)),
                  drawW: Math.round(t.imgWidth * t.scale),
                  drawH: Math.round(t.imgHeight * t.scale),
                  offsetX: Math.round(t.offsetX),
                  offsetY: Math.round(t.offsetY),
                  heightCoverage: Number(
                    ((t.imgHeight * t.scale) / frameRect.height).toFixed(3),
                  ),
                }
              : null,
          }),
      )
    }

    measure()
    // 格子尺寸变化（窗口缩放 / 布局调整）时也补一条日志
    const ro = new ResizeObserver(measure)
    ro.observe(frame)
    return () => ro.disconnect()
  }, [camera.id, camera.imageWidth, camera.imageHeight, bitmap])

  // 每条 3D 标注折线投影到本相机像素坐标（含相机前方裁剪，投影几何与点云投影一致）
  // 传逐线色/宽时不过滤空段（过滤会使 colors[i] 错位；空段绘制为 no-op），未传保持原过滤
  const annotationPolylines = useMemo<PixelPoint[][][]>(() => {
    if (annotationLines.length === 0) return []
    const projected = annotationLines.map((line) => projectPolylineToCamera(camera, line))
    if (annotationColors || annotationLineWidths) return projected
    return projected.filter((segments) => segments.length > 0)
  }, [camera, annotationLines, annotationColors, annotationLineWidths])

  // ===== 反选命中候选（按 id 分组投影段；仅传 onAnnotationClick 时构建）=====
  // 传色/宽时 annotationPolylines 与 annotationLines 索引对齐（空段不过滤），id/深度逐线对应
  const hitCandidates = useMemo<AnnotationHitCandidate[] | null>(() => {
    if (!onAnnotationClick || !annotationIds || annotationIds.length === 0) return null
    const map = new Map<string, AnnotationHitCandidate>()
    annotationPolylines.forEach((segments, i) => {
      const id = annotationIds[i]
      if (id == null) return
      let entry = map.get(id)
      if (!entry) {
        entry = { id, segments: [], depth: annotationDepths?.[i] ?? 0 }
        map.set(id, entry)
      }
      for (const seg of segments) entry.segments.push(seg)
    })
    return Array.from(map.values())
  }, [onAnnotationClick, annotationIds, annotationDepths, annotationPolylines])

  // ===== 反选点击：pointerdown 记起点，pointerup 位移 ≤4px 判点击（放大拖动平移不误触）=====
  const downPosRef = useRef<{ x: number; y: number } | null>(null)
  const onAnnotationPointerDown = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button === 0) downPosRef.current = { x: e.clientX, y: e.clientY }
  }, [])
  const onAnnotationPointerUp = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return
      const down = downPosRef.current
      downPosRef.current = null
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > CLICK_DRAG_THRESHOLD) return
      const frame = frameRef.current
      if (!frame || !bitmap || !hitCandidates || !onAnnotationClick) return
      const rect = frame.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) return
      // 图像区外点击（标题条等）不参与反选
      if (
        e.clientX < rect.left || e.clientX > rect.right ||
        e.clientY < rect.top || e.clientY > rect.bottom
      ) {
        return
      }
      // 客户端 → 反 zoom/pan → 反 contain → native 像素（同 CameraFrame.hitTest 变换链）
      const z = zoom && zoom > 1 ? zoom : 1
      let cx = e.clientX - rect.left
      let cy = e.clientY - rect.top
      if (z > 1) {
        const cx0 = rect.width / 2
        const cy0 = rect.height / 2
        cx = (cx - cx0 - (panX ?? 0)) / z + cx0
        cy = (cy - cy0 - (panY ?? 0)) / z + cy0
      }
      const t = computeContainTransform(bitmap.width, bitmap.height, rect.width, rect.height)
      const sx = (t.imgWidth * t.scale) / camera.imageWidth
      const sy = (t.imgHeight * t.scale) / camera.imageHeight
      if (!(sx > 0) || !(sy > 0)) return
      const u = (cx - t.offsetX) / sx
      const v = (cy - t.offsetY) / sy
      onAnnotationClick(pickAnnotationHit(u, v, hitCandidates, ANNOTATION_HIT_TOL_PX / sx))
    },
    [bitmap, hitCandidates, onAnnotationClick, zoom, panX, panY, camera.imageWidth, camera.imageHeight],
  )

  // 拼接 className（clip-viewer .cam-cell + 状态修饰）
  const className = ['cam-cell', isSelected ? 'selected' : '', !bitmap ? 'missing' : '']
    .filter(Boolean)
    .join(' ')

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={() => onClick(camera.id)}
      onPointerDown={onAnnotationClick ? onAnnotationPointerDown : undefined}
      onPointerUp={onAnnotationClick ? onAnnotationPointerUp : undefined}
      className={className}
      aria-pressed={isSelected}
      style={gridOrder != null ? ({ '--grid-order': gridOrder } as React.CSSProperties) : undefined}
    >
      {/* 顶部标题条（.cam-label） */}
      <div className="cam-label">
        <span>{code}</span>
        <span className="model-tag">{camera.cameraModel}</span>
        {pointCount > 0 && <span>{pointCount.toLocaleString()}pts</span>}
      </div>

      {/* 图像区（.cam-frame） */}
      <div ref={frameRef} className="cam-frame">
        <CameraFrame
          bitmap={bitmap}
          projection={projection ?? null}
          nativeWidth={camera.imageWidth}
          nativeHeight={camera.imageHeight}
          opacity={opacity}
          annotationPolylines={annotationPolylines}
          annotationColors={annotationColors}
          annotationLineWidths={annotationLineWidths}
          annotationArrows={annotationArrows}
          pixelOverlay={pixelOverlay}
          zoom={zoom}
          panX={panX}
          panY={panY}
        />
      </div>
    </button>
  )
}

export default memo(CameraCell)