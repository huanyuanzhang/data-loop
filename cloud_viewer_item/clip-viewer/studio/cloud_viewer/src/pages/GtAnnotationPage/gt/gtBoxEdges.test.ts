/**
 * gtBoxEdges 单测（M4-1）：
 * 12 边 × 17 点 / 零旋转角点 = xyz±lwh/2 / 全旋转与 THREE.Euler(roll,pitch,yaw,'ZYX')
 * 一致（GtBoxLayer 同约定）/ 细分端点 = 角点 + 中间点线性 / 中心锚定（8 角点均值 = xyz_m）。
 *
 * @module pages/GtAnnotationPage/gt/gtBoxEdges.test
 */

import { describe, expect, it } from 'vitest'
import * as THREE from 'three'

import { gtBoxEdges } from './gtBoxEdges'
import type { GtBox } from './gtTypes'

function makeBox(overrides: Partial<GtBox> = {}): GtBox {
  return {
    xyz_m: [10, 2, 1],
    lwh_m: [4.5, 1.8, 1.6],
    ypr_deg: [0, 0, 0],
    ...overrides,
  }
}

/** 8 角点局部坐标（序同实现：0-3 底面 -hh，4-7 顶面 +hh） */
function localCorners(box: GtBox): THREE.Vector3[] {
  const [l, w, h] = box.lwh_m
  const hl = l / 2, hw = w / 2, hh = h / 2
  return [
    new THREE.Vector3(hl, hw, -hh),
    new THREE.Vector3(hl, -hw, -hh),
    new THREE.Vector3(-hl, -hw, -hh),
    new THREE.Vector3(-hl, hw, -hh),
    new THREE.Vector3(hl, hw, hh),
    new THREE.Vector3(hl, -hw, hh),
    new THREE.Vector3(-hl, -hw, hh),
    new THREE.Vector3(-hl, hw, hh),
  ]
}

/** 期望车空间角点：GtBoxLayer 同约定 Euler(roll,pitch,yaw,'ZYX') + 中心平移 */
function expectedCorners(box: GtBox): THREE.Vector3[] {
  const [yaw, pitch, roll] = box.ypr_deg
  const euler = new THREE.Euler(
    THREE.MathUtils.degToRad(roll),
    THREE.MathUtils.degToRad(pitch),
    THREE.MathUtils.degToRad(yaw),
    'ZYX',
  )
  const center = new THREE.Vector3(...box.xyz_m)
  return localCorners(box).map((v) => v.applyEuler(euler).add(center))
}

/** 从 12 边提取 8 角点（前 8 边的起点恰为角点 0-7） */
function cornersOf(edges: ReturnType<typeof gtBoxEdges>): THREE.Vector3[] {
  return edges.slice(0, 8).map((e) => new THREE.Vector3(e[0].x, e[0].y, e[0].z))
}

/** 12 棱边拓扑（角点索引对，同 draftBoxEdges） */
const EDGE_PAIRS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
]

function expectPointClose(
  actual: { x: number; y: number; z: number },
  expected: THREE.Vector3,
): void {
  expect(actual.x).toBeCloseTo(expected.x, 9)
  expect(actual.y).toBeCloseTo(expected.y, 9)
  expect(actual.z).toBeCloseTo(expected.z, 9)
}

describe('gtBoxEdges 结构', () => {
  it('默认 12 棱边 × 17 点（16 段细分）', () => {
    const edges = gtBoxEdges(makeBox())
    expect(edges).toHaveLength(12)
    for (const edge of edges) expect(edge).toHaveLength(17)
  })

  it('自定义 segments=1 → 每边 2 点（仅角点）', () => {
    const edges = gtBoxEdges(makeBox(), 1)
    expect(edges).toHaveLength(12)
    for (const edge of edges) expect(edge).toHaveLength(2)
  })

  it('细分端点 = 角点，中间点线性共线', () => {
    const box = makeBox({ ypr_deg: [35, -12, 8] })
    const edges = gtBoxEdges(box)
    const corners = expectedCorners(box)
    edges.forEach((edge, i) => {
      const [a, b] = EDGE_PAIRS[i]
      expectPointClose(edge[0], corners[a])
      expectPointClose(edge[edge.length - 1], corners[b])
      // 中间点 = 两端点线性插值（车空间细分）
      for (let k = 1; k < edge.length - 1; k++) {
        const t = k / 16
        expect(edge[k].x).toBeCloseTo(corners[a].x + (corners[b].x - corners[a].x) * t, 9)
        expect(edge[k].y).toBeCloseTo(corners[a].y + (corners[b].y - corners[a].y) * t, 9)
        expect(edge[k].z).toBeCloseTo(corners[a].z + (corners[b].z - corners[a].z) * t, 9)
      }
    })
  })
})

describe('gtBoxEdges 几何', () => {
  it('零旋转：角点 = xyz ± lwh/2', () => {
    const box = makeBox()
    const corners = cornersOf(gtBoxEdges(box))
    const [cx, cy, cz] = box.xyz_m
    const [l, w, h] = box.lwh_m
    const expected: Array<[number, number, number]> = [
      [cx + l / 2, cy + w / 2, cz - h / 2],
      [cx + l / 2, cy - w / 2, cz - h / 2],
      [cx - l / 2, cy - w / 2, cz - h / 2],
      [cx - l / 2, cy + w / 2, cz - h / 2],
      [cx + l / 2, cy + w / 2, cz + h / 2],
      [cx + l / 2, cy - w / 2, cz + h / 2],
      [cx - l / 2, cy - w / 2, cz + h / 2],
      [cx - l / 2, cy + w / 2, cz + h / 2],
    ]
    corners.forEach((c, i) => {
      expect(c.x).toBeCloseTo(expected[i][0], 9)
      expect(c.y).toBeCloseTo(expected[i][1], 9)
      expect(c.z).toBeCloseTo(expected[i][2], 9)
    })
  })

  it('全旋转与 THREE.Euler(roll,pitch,yaw,ZYX) 一致（GtBoxLayer 同约定）', () => {
    const box = makeBox({ ypr_deg: [35, -12, 8] })
    const corners = cornersOf(gtBoxEdges(box))
    const expected = expectedCorners(box)
    corners.forEach((c, i) => expectPointClose(c, expected[i]))
  })

  it('仅 yaw 90°：长边沿 +y（Rz 旋转方向验证）', () => {
    const box = makeBox({ xyz_m: [0, 0, 0], ypr_deg: [90, 0, 0] })
    const corners = cornersOf(gtBoxEdges(box))
    // 局部 (+hl,+hw,-hh) → 车空间 (-hw,+hl,-hh)
    expect(corners[0].x).toBeCloseTo(-box.lwh_m[1] / 2, 9)
    expect(corners[0].y).toBeCloseTo(box.lwh_m[0] / 2, 9)
    expect(corners[0].z).toBeCloseTo(-box.lwh_m[2] / 2, 9)
  })

  it('中心锚定：8 角点均值 = xyz_m（任意旋转）', () => {
    const box = makeBox({ xyz_m: [12.5, -3.2, 0.8], ypr_deg: [47, 15, -9] })
    const corners = cornersOf(gtBoxEdges(box))
    const mean = corners
      .reduce((acc, c) => acc.add(c), new THREE.Vector3())
      .divideScalar(corners.length)
    expect(mean.x).toBeCloseTo(box.xyz_m[0], 9)
    expect(mean.y).toBeCloseTo(box.xyz_m[1], 9)
    expect(mean.z).toBeCloseTo(box.xyz_m[2], 9)
  })
})