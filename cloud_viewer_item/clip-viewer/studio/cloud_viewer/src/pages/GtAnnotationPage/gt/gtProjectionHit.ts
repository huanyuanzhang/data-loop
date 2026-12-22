/**
 * gtProjectionHit —— GT 投影框 2D 反选命中检测（纯函数，无 DOM / three 依赖）
 *
 * <p>输入 = 投影裁剪后的像素段（native 坐标，projectPolylineToCamera 产出）+
 * 框中心相机空间深度。命中判定 = 点在投影凸包内 OR 到任一棱边段距离 ≤ 容差
 * （容差由调用方按屏幕像素换算为 native 像素，保证缩放后手感恒定）。
 *
 * <p>框中心在相机后方（depth ≤ 0）时投影凸包不可靠（近平面截断飞线），
 * 仅做棱边距离命中，不做凸包包含判定。
 *
 * <p>多候选重叠：按框中心深度最近优先；同深度取绘制序靠后（视觉上层）。
 *
 * @module pages/GtAnnotationPage/gt/gtProjectionHit
 */

import type { PixelPoint } from '../../../utils/projection'

/** 单个候选框（id + 投影像素段 + 框中心相机空间深度） */
export interface AnnotationHitCandidate {
  id: string
  /** 投影裁剪后的像素段（native 坐标；每段 ≥2 点） */
  segments: PixelPoint[][]
  /** 框中心相机空间深度（米；≤0 = 中心在相机后方，仅边命中） */
  depth: number
}

/** 叉积 (a-o)×(b-o) */
function cross(o: PixelPoint, a: PixelPoint, b: PixelPoint): number {
  return (a.u - o.u) * (b.v - o.v) - (a.v - o.v) * (b.u - o.u)
}

/**
 * 凸包（monotone chain，输出逆时针；共线点剔除）
 *
 * 投影后的 3D 盒轮廓是凸集，凸包即其可点击区域。
 */
export function convexHull(points: PixelPoint[]): PixelPoint[] {
  if (points.length < 3) return [...points]
  const pts = [...points].sort((a, b) => a.u - b.u || a.v - b.v)
  const lower: PixelPoint[] = []
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop()
    }
    lower.push(p)
  }
  const upper: PixelPoint[] = []
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop()
    }
    upper.push(p)
  }
  // 首尾各重复一次，去掉后拼接
  return [...lower.slice(0, -1), ...upper.slice(0, -1)]
}

/** 点在凸多边形内（含边界；hull 须为逆时针） */
export function pointInConvexPolygon(u: number, v: number, hull: PixelPoint[]): boolean {
  if (hull.length < 3) return false
  const p: PixelPoint = { u, v }
  for (let i = 0; i < hull.length; i++) {
    if (cross(hull[i], hull[(i + 1) % hull.length], p) < -1e-9) return false
  }
  return true
}

/** 点到线段最短距离 */
export function distToSegment(u: number, v: number, a: PixelPoint, b: PixelPoint): number {
  const dx = b.u - a.u
  const dy = b.v - a.v
  const len2 = dx * dx + dy * dy
  let t = len2 > 0 ? ((u - a.u) * dx + (v - a.v) * dy) / len2 : 0
  t = Math.min(1, Math.max(0, t))
  const px = a.u + dx * t
  const py = a.v + dy * t
  return Math.hypot(u - px, v - py)
}

/**
 * 单框命中：凸包内（仅 depth>0）OR 到任一棱边段距离 ≤ tolerance（native 像素）
 */
export function hitCandidate(
  u: number,
  v: number,
  candidate: AnnotationHitCandidate,
  tolerance: number,
): boolean {
  const { segments, depth } = candidate
  if (segments.length === 0) return false

  // 凸包包含（中心在相机前方才可靠）
  if (depth > 0) {
    const pts: PixelPoint[] = []
    for (const seg of segments) for (const p of seg) pts.push(p)
    if (pts.length >= 3 && pointInConvexPolygon(u, v, convexHull(pts))) return true
  }

  // 棱边距离容差（细框 / 中心在相机后方的框仅靠此命中）
  for (const seg of segments) {
    for (let i = 1; i < seg.length; i++) {
      if (distToSegment(u, v, seg[i - 1], seg[i]) <= tolerance) return true
    }
  }
  return false
}

/**
 * 多候选拾取：命中集合中按深度最近优先，同深度取绘制序靠后（视觉上层）
 *
 * @returns 命中框 id；无命中返回 null
 */
export function pickAnnotationHit(
  u: number,
  v: number,
  candidates: AnnotationHitCandidate[],
  tolerance: number,
): string | null {
  let bestId: string | null = null
  let bestDepth = Infinity
  let bestIndex = -1
  candidates.forEach((cand, index) => {
    if (!hitCandidate(u, v, cand, tolerance)) return
    if (cand.depth < bestDepth || (cand.depth === bestDepth && index > bestIndex)) {
      bestId = cand.id
      bestDepth = cand.depth
      bestIndex = index
    }
  })
  return bestId
}
