/**
 * gtProjectionHit 单测：
 * 凸包 / 凸多边形包含（含边界）/ 点到段距离 / 单框命中（凸包内 + 边容差 + 后方仅边命中）/
 * 多候选深度最近优先 + 同深度绘制序靠后优先 / 空候选与空段。
 *
 * @module pages/GtAnnotationPage/gt/gtProjectionHit.test
 */

import { describe, expect, it } from 'vitest'

import {
  convexHull,
  distToSegment,
  hitCandidate,
  pickAnnotationHit,
  pointInConvexPolygon,
  type AnnotationHitCandidate,
} from './gtProjectionHit'
import type { PixelPoint } from '../../../utils/projection'

/** 闭合矩形单段（native 像素） */
function rect(x0: number, y0: number, x1: number, y1: number): PixelPoint[][] {
  return [
    [
      { u: x0, v: y0 },
      { u: x1, v: y0 },
      { u: x1, v: y1 },
      { u: x0, v: y1 },
      { u: x0, v: y0 },
    ],
  ]
}

function cand(id: string, segments: PixelPoint[][], depth: number): AnnotationHitCandidate {
  return { id, segments, depth }
}

describe('convexHull', () => {
  it('方形 + 内部点 → 4 角点（逆时针）', () => {
    const hull = convexHull([
      { u: 0, v: 0 },
      { u: 100, v: 0 },
      { u: 100, v: 100 },
      { u: 0, v: 100 },
      { u: 50, v: 50 },
    ])
    expect(hull).toHaveLength(4)
    // 逆时针：相邻边叉积恒正
    for (let i = 0; i < hull.length; i++) {
      const o = hull[i]
      const a = hull[(i + 1) % hull.length]
      const b = hull[(i + 2) % hull.length]
      expect((a.u - o.u) * (b.v - o.v) - (a.v - o.v) * (b.u - o.u)).toBeGreaterThan(0)
    }
  })

  it('共线点剔除 / 少于 3 点原样返回', () => {
    const hull = convexHull([
      { u: 0, v: 0 },
      { u: 50, v: 0 },
      { u: 100, v: 0 },
      { u: 100, v: 100 },
    ])
    expect(hull).toHaveLength(3)
    expect(convexHull([{ u: 1, v: 2 }])).toHaveLength(1)
  })
})

describe('pointInConvexPolygon', () => {
  const hull = convexHull(rect(0, 0, 100, 100)[0])

  it('内部 / 边界命中，外部不命中', () => {
    expect(pointInConvexPolygon(50, 50, hull)).toBe(true)
    expect(pointInConvexPolygon(0, 50, hull)).toBe(true)
    expect(pointInConvexPolygon(100, 100, hull)).toBe(true)
    expect(pointInConvexPolygon(101, 50, hull)).toBe(false)
    expect(pointInConvexPolygon(-1, -1, hull)).toBe(false)
  })
})

describe('distToSegment', () => {
  const a: PixelPoint = { u: 0, v: 0 }
  const b: PixelPoint = { u: 10, v: 0 }

  it('垂足在段内 / 段外夹取端点 / 退化段', () => {
    expect(distToSegment(5, 3, a, b)).toBeCloseTo(3)
    expect(distToSegment(-3, 4, a, b)).toBeCloseTo(5)
    expect(distToSegment(13, 4, a, b)).toBeCloseTo(5)
    expect(distToSegment(3, 4, a, a)).toBeCloseTo(5)
  })
})

describe('hitCandidate', () => {
  const box = cand('a', rect(0, 0, 100, 100), 10)

  it('凸包内部命中（无需贴边）', () => {
    expect(hitCandidate(50, 50, box, 4)).toBe(true)
  })

  it('框外贴边 ≤ 容差命中，超出容差不命中', () => {
    expect(hitCandidate(103, 50, box, 4)).toBe(true)
    expect(hitCandidate(105, 50, box, 4)).toBe(false)
  })

  it('中心在相机后方（depth ≤ 0）：仅边命中，内部不命中', () => {
    const behind = cand('b', rect(0, 0, 100, 100), -2)
    expect(hitCandidate(50, 50, behind, 4)).toBe(false)
    expect(hitCandidate(103, 50, behind, 4)).toBe(true)
  })

  it('空段不命中', () => {
    expect(hitCandidate(50, 50, cand('c', [], 10), 4)).toBe(false)
  })
})

describe('pickAnnotationHit', () => {
  it('重叠框按深度最近优先', () => {
    const far = cand('far', rect(0, 0, 100, 100), 20)
    const near = cand('near', rect(50, 50, 150, 150), 10)
    expect(pickAnnotationHit(75, 75, [far, near], 4)).toBe('near')
    expect(pickAnnotationHit(75, 75, [near, far], 4)).toBe('near')
    // 仅 far 覆盖的区域
    expect(pickAnnotationHit(25, 25, [far, near], 4)).toBe('far')
  })

  it('同深度取绘制序靠后（视觉上层）', () => {
    const a = cand('a', rect(0, 0, 100, 100), 10)
    const b = cand('b', rect(50, 50, 150, 150), 10)
    expect(pickAnnotationHit(75, 75, [a, b], 4)).toBe('b')
  })

  it('无命中 / 空候选返回 null', () => {
    const a = cand('a', rect(0, 0, 100, 100), 10)
    expect(pickAnnotationHit(200, 200, [a], 4)).toBeNull()
    expect(pickAnnotationHit(50, 50, [], 4)).toBeNull()
  })
})
