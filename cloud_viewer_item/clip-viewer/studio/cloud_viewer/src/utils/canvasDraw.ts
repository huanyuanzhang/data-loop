/**
 * Canvas 绘制工具
 *
 * 职责：
 *   1. 提供 Canvas DPR 适配初始化（统一 width/height/scale 设置）
 *   2. 提供居中黑边绘制函数（图片保持比例，四周留黑）
 *   3. 提供原图像素 ↔ Canvas 坐标的映射（供点云投影复用）
 *   4. 提供「单帧图片 + 点云投影叠加」的统一绘制入口（drawFrame）
 *
 * @module utils/canvasDraw
 */

import type { PixelPoint, ProjectionResult } from './projection'

/**
 * Canvas 2D 上下文 + CSS 尺寸
 */
export interface CanvasSetup {
  ctx: CanvasRenderingContext2D
  /** CSS 宽度（已按 DPR 缩放后，绘制坐标用此值） */
  width: number
  /** CSS 高度 */
  height: number
}

/**
 * 图片在 Canvas 上的变换参数（供点云投影复用）
 */
export interface ImageTransform {
  /** 图片缩放比（CSS 尺寸 / 原图尺寸） */
  scale: number
  /** 图片左上角 x（Canvas 坐标） */
  offsetX: number
  /** 图片左上角 y（Canvas 坐标） */
  offsetY: number
  /** 原图宽度 */
  imgWidth: number
  /** 原图高度 */
  imgHeight: number
}

/**
 * 初始化 Canvas：按容器尺寸设置 Canvas 像素缓冲并 scale DPR
 *
 * @param resolutionScale 额外分辨率倍率（默认 1 = 原有行为）。>1 时按倍率扩大
 *   像素缓冲供放大重绘保持清晰，长边封顶 4096 控制内存；默认路径逐像素不变。
 * @returns null 表示 Canvas/容器不可用或尺寸为 0
 */
export function setupCanvas(
  canvas: HTMLCanvasElement,
  container: HTMLElement,
  resolutionScale = 1,
): CanvasSetup | null {
  const dprBase = window.devicePixelRatio || 1
  const { width, height } = container.getBoundingClientRect()
  if (width === 0 || height === 0) return null

  let dpr = dprBase * resolutionScale
  if (resolutionScale > 1) {
    dpr = Math.min(dpr, Math.max(dprBase, 4096 / Math.max(width, height)))
  }

  canvas.width = width * dpr
  canvas.height = height * dpr
  canvas.style.width = `${width}px`
  canvas.style.height = `${height}px`

  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.scale(dpr, dpr)

  return { ctx, width, height }
}

/**
 * 计算「等比缩放 + 居中」的图片变换（黑边模式）
 *
 * 与 drawBitmapCentered / drawFrame 使用同一算法，确保投影点与图片对齐。
 */
export function computeContainTransform(
  imgW: number,
  imgH: number,
  canvasWidth: number,
  canvasHeight: number,
): ImageTransform {
  const scale = Math.min(canvasWidth / imgW, canvasHeight / imgH)
  const drawW = imgW * scale
  const drawH = imgH * scale
  return {
    scale,
    offsetX: (canvasWidth - drawW) / 2,
    offsetY: (canvasHeight - drawH) / 2,
    imgWidth: imgW,
    imgHeight: imgH,
  }
}

/**
 * 将原图像素坐标转换为 Canvas 坐标
 *
 * 用于点云投影点叠加绘制——投影算出的是原图像素 (u,v)，
 * 需按 drawBitmapCentered 的同一缩放+偏移换算成 Canvas 坐标。
 */
export function imageToCanvas(
  u: number,
  v: number,
  transform: ImageTransform,
): { x: number; y: number } {
  return {
    x: transform.offsetX + u * transform.scale,
    y: transform.offsetY + v * transform.scale,
  }
}

/**
 * 在 Canvas 上居中绘制单帧 ImageBitmap（黑边填充模式）
 *
 * 直接绘制整张 ImageBitmap（居中黑边），供 useFramePlayer 产出的独立帧使用。
 */
export function drawBitmapCentered(
  ctx: CanvasRenderingContext2D,
  bitmap: ImageBitmap,
  canvasWidth: number,
  canvasHeight: number,
): void {
  const imgW = bitmap.width
  const imgH = bitmap.height
  if (imgW === 0 || imgH === 0) {
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, canvasWidth, canvasHeight)
    return
  }

  const t = computeContainTransform(imgW, imgH, canvasWidth, canvasHeight)

  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, canvasWidth, canvasHeight)

  ctx.drawImage(bitmap, t.offsetX, t.offsetY, t.imgWidth * t.scale, t.imgHeight * t.scale)
}

/** drawFrame 叠加选项 */
export interface DrawFrameOptions {
  /** 该相机的投影结果（原图分辨率下的扁平 [u,v,depth,r,g,b,a]） */
  projection?: ProjectionResult | null
  /** 相机原图宽度（投影坐标基准） */
  nativeWidth?: number
  /** 相机原图高度（投影坐标基准） */
  nativeHeight?: number
  /** 投影点透明度（0~1） */
  opacity?: number
}

/**
 * 构建投影点叠加层（离屏 canvas，透明背景 + 着色点）
 *
 * 性能设计（遵循 react-best-practices 7.6 Combine Iterations）：
 *   - 单次遍历投影 buffer，直接写入 ImageData 像素，避免逐点 fillRect/fillStyle
 *   - 用深度缓冲做「近点覆盖远点」，避免点序导致的闪烁
 *
 * @returns 离屏 canvas（尺寸 = drawW×drawH），无有效点时返回 null
 */
export function buildProjectionOverlay(
  projection: ProjectionResult,
  nativeWidth: number,
  nativeHeight: number,
  drawW: number,
  drawH: number,
): HTMLCanvasElement | null {
  const count = projection.count
  // 用 !(x > 0) 而非 x <= 0：NaN <= 0 为 false 会漏判，导致 new ImageData(NaN) 抛 IndexSizeError
  if (count === 0 || !(drawW > 0) || !(drawH > 0) || !(nativeWidth > 0) || !(nativeHeight > 0)) {
    return null
  }

  const w = Math.max(1, Math.round(drawW))
  const h = Math.max(1, Math.round(drawH))
  const imgData = new ImageData(w, h)
  const data = imgData.data
  const depth = new Float32Array(w * h).fill(Infinity)

  const sx = drawW / nativeWidth
  const sy = drawH / nativeHeight
  const buf = projection.buffer

  for (let i = 0; i < count; i++) {
    const o = i * 7
    const u = buf[o]
    const v = buf[o + 1]
    const d = buf[o + 2]
    const px = (u * sx) | 0
    const py = (v * sy) | 0
    if (px < 0 || px >= w || py < 0 || py >= h) continue

    const idx = py * w + px
    // 近点覆盖远点（depth 越小越近）
    if (d >= depth[idx]) continue
    depth[idx] = d

    const p = idx * 4
    data[p] = buf[o + 3]
    data[p + 1] = buf[o + 4]
    data[p + 2] = buf[o + 5]
    data[p + 3] = 255
  }

  const overlay = document.createElement('canvas')
  overlay.width = w
  overlay.height = h
  const octx = overlay.getContext('2d')
  if (!octx) return null
  octx.putImageData(imgData, 0, 0)
  return overlay
}

/**
 * 在 Canvas 上绘制「单帧图片 + 可选点云投影叠加」
 *
 * 是主画面（MainDisplay）与相机格子（CameraCell）的统一绘制入口：
 * 先居中画图片（黑边），再按同一几何变换叠加投影点。
 */
export function drawFrame(
  ctx: CanvasRenderingContext2D,
  bitmap: ImageBitmap,
  canvasWidth: number,
  canvasHeight: number,
  options?: DrawFrameOptions,
): void {
  drawBitmapCentered(ctx, bitmap, canvasWidth, canvasHeight)

  const projection = options?.projection
  const nativeWidth = options?.nativeWidth
  const nativeHeight = options?.nativeHeight
  if (!projection || !nativeWidth || !nativeHeight) return
  // 位图已被 LRU 关闭（width/height=0）时 drawBitmapCentered 已填黑；提前返回，
  // 避免 0×Infinity=NaN 传入 buildProjectionOverlay 触发 new ImageData(NaN) 崩溃
  if (bitmap.width === 0 || bitmap.height === 0) return

  const t = computeContainTransform(bitmap.width, bitmap.height, canvasWidth, canvasHeight)
  const drawW = t.imgWidth * t.scale
  const drawH = t.imgHeight * t.scale
  const overlay = buildProjectionOverlay(projection, nativeWidth, nativeHeight, drawW, drawH)
  if (!overlay) return

  ctx.globalAlpha = options.opacity ?? 1
  ctx.drawImage(overlay, t.offsetX, t.offsetY, drawW, drawH)
  ctx.globalAlpha = 1
}

/** casing 外描边色（深色底，区分真实 2D 标注与 3D 投影线；不占用线型语义） */
const CASING_COLOR = 'rgba(0,0,0,0.85)'
/** casing 默认加宽（Canvas 逻辑像素；芯线宽 + 此值 = 外描边宽） */
const CASING_EXTRA_WIDTH = 3
/** 框角标签默认字号（Canvas 逻辑像素） */
const LABEL_FONT_SIZE = 11
/** 框角标签底色（深色 pill + 白字） */
const LABEL_BG = 'rgba(0,0,0,0.72)'

/** 标注折线叠加绘制选项 */
export interface AnnotationPolylineOptions {
  /** 线颜色（默认品红） */
  color?: string
  /** 线宽（Canvas 逻辑像素，默认 2） */
  lineWidth?: number
  /** 逐线颜色（与 polylines 第 1 层一一对应；缺省项回退 color，向后兼容） */
  colors?: string[]
  /** 逐线线宽（与 polylines 第 1 层一一对应；缺省项回退 lineWidth，向后兼容） */
  lineWidths?: number[]
  /** 逐线 casing 双层描边（深色外描边 + 芯线；缺省 false，行为同旧版） */
  casings?: boolean[]
  /** casing 外描边加宽（Canvas 逻辑像素，默认 3；zoom 时调用方除以 zoom 保持屏幕恒定） */
  casingExtraWidth?: number
  /** 逐线框角标签文本（与 polylines 第 1 层一一对应；缺省项不绘制），锚定首段首顶点 */
  labels?: Array<string | undefined>
  /** 标签字号（Canvas 逻辑像素，默认 11；zoom 时调用方除以 zoom 保持屏幕恒定） */
  labelFontSize?: number
  /** 逐线方向箭头开关（与 polylines 第 1 层一一对应；缺省 false，行为同旧版） */
  arrows?: boolean[]
  /** 方向箭头间距（Canvas 逻辑像素，默认 120；zoom 时调用方除以 zoom 保持屏幕恒定） */
  arrowSpacing?: number
  /** 方向箭头尺寸（V 形臂长，Canvas 逻辑像素，默认 9；zoom 时调用方除以 zoom 保持屏幕恒定） */
  arrowSize?: number
}

/**
 * 已投影像素折线叠加层（native 坐标，绕过 3D 投影链路）
 *
 * <p>GT 真实 2D 标注（objects_2d）专用：框坐标已是原图像素，无需相机投影，
 * 直接按 native 基准折算绘制。各数组与 polylines 第 1 层一一对应。
 */
export interface PixelPolylineOverlay {
  polylines: PixelPoint[][][]
  colors?: string[]
  lineWidths?: number[]
  casings?: boolean[]
  labels?: Array<string | undefined>
}

/** 方向箭头默认间距（Canvas 逻辑像素；zoom 时调用方除以 zoom 保持屏幕恒定） */
const ARROW_SPACING = 120
/** 方向箭头默认尺寸（V 形臂长，Canvas 逻辑像素） */
const ARROW_SIZE = 9
/** 方向箭头半角（V 形两臂与反向轴夹角，30°） */
const ARROW_HALF_ANGLE = Math.PI / 6

/**
 * 沿单段可见折线布 V 形方向箭头（chevron），顺点序 = 语义前向。
 *
 * <p>pts 为已折算到 Canvas 逻辑坐标的顶点；每 spacing 弧长布一个，apex 朝点序方向，
 * 两臂向后外侧展开 ±半角。短段（总长 < spacing）≥2×尺寸时中点布 1 个，否则不布。
 * 色/宽继承当前 ctx（调用方已设为该线芯线色宽）；不可见段已由调用方按段独立传入。
 */
function drawSegmentArrows(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
  spacing: number,
  size: number,
): void {
  const n = pts.length
  if (n < 2 || spacing <= 0 || size <= 0) return
  // 累计弧长（cum[i] = 顶点 i 处弧长）
  const cum: number[] = [0]
  for (let i = 1; i < n; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y))
  }
  const total = cum[n - 1]
  if (total <= 0) return

  // 目标弧长位置：短段中点单箭头 / 正常段每 spacing 一个
  const targets: number[] = []
  if (total < spacing) {
    if (total >= 2 * size) targets.push(total / 2)
  } else {
    for (let a = spacing; a <= total; a += spacing) targets.push(a)
  }

  const cosA = Math.cos(ARROW_HALF_ANGLE)
  const sinA = Math.sin(ARROW_HALF_ANGLE)
  for (const a of targets) {
    // 定位 a 所在边（末边兜底）；退化边（零长）跳过
    let i = 0
    while (i < n - 2 && a > cum[i + 1]) i++
    const segLen = cum[i + 1] - cum[i]
    if (segLen <= 0) continue
    const t = (a - cum[i]) / segLen
    const px = pts[i].x + (pts[i + 1].x - pts[i].x) * t
    const py = pts[i].y + (pts[i + 1].y - pts[i].y) * t
    const dx = (pts[i + 1].x - pts[i].x) / segLen
    const dy = (pts[i + 1].y - pts[i].y) / segLen
    // 两臂 = 反向(-d) 旋转 ±半角，apex 朝点序方向
    const a1x = px + size * (-dx * cosA + dy * sinA)
    const a1y = py + size * (-dx * sinA - dy * cosA)
    const a2x = px + size * (-dx * cosA - dy * sinA)
    const a2y = py + size * (dx * sinA - dy * cosA)
    ctx.beginPath()
    ctx.moveTo(a1x, a1y)
    ctx.lineTo(px, py)
    ctx.lineTo(a2x, a2y)
    ctx.stroke()
  }
}

/**
 * 在 Canvas 上叠加绘制标注投影折线（含相机前方裁剪后的多段）
 *
 * 入参 polylines 结构：多层嵌套
 *   - 第 1 层：每条标注折线（3D 折线）
 *   - 第 2 层：该折线被相机前方平面裁剪后得到的「可见段」
 *   - 第 3 层：单段折线的像素顶点序列 PixelPoint[]
 *
 * 使用与 drawFrame 完全一致的 contain 变换，保证标注线与图片/投影点对齐。
 */
export function drawAnnotationPolylines(
  ctx: CanvasRenderingContext2D,
  bitmap: ImageBitmap,
  canvasWidth: number,
  canvasHeight: number,
  polylines: PixelPoint[][][],
  nativeWidth: number,
  nativeHeight: number,
  options?: AnnotationPolylineOptions,
): void {
  const imgW = bitmap.width
  const imgH = bitmap.height
  if (imgW === 0 || imgH === 0 || polylines.length === 0) return
  if (nativeWidth <= 0 || nativeHeight <= 0) return

  // 与 drawFrame / buildProjectionOverlay 保持一致：投影像素是「原图分辨率
  // （nativeWidth×nativeHeight）」坐标，而位图可能是压缩图，必须按 native 基准
  // 折算到绘制区，否则标注线会整体错位放大。
  const t = computeContainTransform(imgW, imgH, canvasWidth, canvasHeight)
  const drawW = t.imgWidth * t.scale
  const drawH = t.imgHeight * t.scale
  const sx = drawW / nativeWidth
  const sy = drawH / nativeHeight

  ctx.save()
  // 裁剪到图片区域：超出图片边界的投影折线不绘制（避免画到黑边上）
  ctx.beginPath()
  ctx.rect(t.offsetX, t.offsetY, drawW, drawH)
  ctx.clip()
  const baseColor = options?.color ?? '#ff00ff'
  const baseWidth = options?.lineWidth ?? 2
  const casingExtra = options?.casingExtraWidth ?? CASING_EXTRA_WIDTH
  const arrowSpacing = options?.arrowSpacing ?? ARROW_SPACING
  const arrowSize = options?.arrowSize ?? ARROW_SIZE
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'

  polylines.forEach((segments, li) => {
    // 逐线色/宽（M4）：缺省回退全局色/宽，未传时行为与旧版逐像素一致
    const coreColor = options?.colors?.[li] ?? baseColor
    const coreWidth = options?.lineWidths?.[li] ?? baseWidth
    const casing = options?.casings?.[li] ?? false
    for (const seg of segments) {
      if (seg.length < 2) continue
      ctx.beginPath()
      seg.forEach((p, i) => {
        const x = t.offsetX + p.u * sx
        const y = t.offsetY + p.v * sy
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      })
      // casing 双层描边：同路径先深色加宽外描边，再类别色芯线压上（实线线型不变）
      if (casing) {
        ctx.strokeStyle = CASING_COLOR
        ctx.lineWidth = coreWidth + casingExtra
        ctx.stroke()
      }
      ctx.strokeStyle = coreColor
      ctx.lineWidth = coreWidth
      ctx.stroke()
      // 方向箭头（仅 arrows[li] 开启的线：lane/avm 米制折线，顺点序=语义前向）；
      // 色宽继承芯线，间距/尺寸已由调用方除 zoom 保持屏幕恒定
      if (options?.arrows?.[li]) {
        const arrowPts = seg.map((p) => ({ x: t.offsetX + p.u * sx, y: t.offsetY + p.v * sy }))
        drawSegmentArrows(ctx, arrowPts, arrowSpacing, arrowSize)
      }
    }
  })

  // 框角标签（L1 id·part + L2 occ/trunc 徽标由调用方合成文本）：锚定首段首顶点
  // （矩形左上角），深色 pill + 白字；超出图片上边时贴边、超出右边时左移
  const labels = options?.labels
  if (labels && labels.some((l) => l != null)) {
    const fontSize = options?.labelFontSize ?? LABEL_FONT_SIZE
    ctx.font = `bold ${fontSize}px sans-serif`
    ctx.textBaseline = 'middle'
    const gap = fontSize * 0.3
    polylines.forEach((segments, li) => {
      const text = labels[li]
      if (!text) return
      const anchor = segments[0]?.[0]
      if (!anchor) return
      const x = t.offsetX + anchor.u * sx
      const y = t.offsetY + anchor.v * sy
      const pillW = ctx.measureText(text).width + gap * 2
      const pillH = fontSize + gap * 2
      let px = x
      let py = y - pillH
      if (py < t.offsetY) py = t.offsetY
      if (px + pillW > t.offsetX + drawW) px = Math.max(t.offsetX, t.offsetX + drawW - pillW)
      ctx.fillStyle = LABEL_BG
      ctx.fillRect(px, py, pillW, pillH)
      ctx.fillStyle = '#fff'
      ctx.fillText(text, px + gap, py + pillH / 2)
    })
  }

  ctx.restore()
}