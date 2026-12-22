/**
 * GtRegionLayer 单测（node env，THREE 纯数学，无 canvas）
 *
 * <p>覆盖：地面顶点数学（矩形非对称 / 圆 96 段 z=0）、id 增量 diff（实例恒等）、
 * 几何/色变重建、逐组与总显隐、raycast 置空、dispose 释放。
 *
 * @module pages/GtAnnotationPage/gt/GtRegionLayer.test
 */

import { describe, expect, it } from 'vitest'
import * as THREE from 'three'

import { GtRegionLayer, buildRegionPositions } from './GtRegionLayer'
import type { RegionGeometry, RegionGroup } from './gtTypes'

function makeGroup(
  id: string,
  geometry: RegionGeometry,
  opts?: { color?: string; visible?: boolean },
): RegionGroup {
  return {
    id,
    name: id,
    color: opts?.color ?? '#22d3ee',
    visible: opts?.visible ?? true,
    geometry,
  }
}

const rect = (front: number, back: number, left: number, right: number): RegionGeometry => ({
  shape: 'rect',
  front,
  back,
  left,
  right,
})

describe('buildRegionPositions（z=0 地面，+x 前 / +y 左）', () => {
  it('矩形 4 顶点顺序 (F,L)(F,-R)(-B,-R)(-B,L)', () => {
    const pos = buildRegionPositions(rect(10, 6, 5, 3))
    expect(Array.from(pos)).toEqual([10, 5, 0, 10, -3, 0, -6, -3, 0, -6, 5, 0])
  })

  it('矩形非对称：中心偏移 ((F-B)/2,(L-R)/2)', () => {
    const pos = buildRegionPositions(rect(10, 2, 8, 4))
    const xs = [pos[0], pos[3], pos[6], pos[9]]
    const ys = [pos[1], pos[4], pos[7], pos[10]]
    const cx = (Math.max(...xs) + Math.min(...xs)) / 2
    const cy = (Math.max(...ys) + Math.min(...ys)) / 2
    expect(cx).toBeCloseTo((10 - 2) / 2, 10)
    expect(cy).toBeCloseTo((8 - 4) / 2, 10)
  })

  it('圆 96 段：长度 288、z 恒 0、半径恒 r、首点 (r,0,0)', () => {
    const r = 7.5
    const pos = buildRegionPositions({ shape: 'circle', radius: r })
    expect(pos.length).toBe(96 * 3)
    expect(pos[0]).toBeCloseTo(r, 10)
    expect(pos[1]).toBeCloseTo(0, 10)
    for (let i = 0; i < 96; i++) {
      expect(pos[i * 3 + 2]).toBe(0)
      const x = pos[i * 3]
      const y = pos[i * 3 + 1]
      expect(Math.hypot(x, y)).toBeCloseTo(r, 6)
    }
  })
})

describe('update id 增量 diff', () => {
  it('新增/消失/存续：存续线实例恒等，消失线移出 parent', () => {
    const parent = new THREE.Group()
    const layer = new GtRegionLayer(parent)
    layer.update([makeGroup('a', rect(10, 10, 5, 5)), makeGroup('b', rect(5, 5, 5, 5))])
    expect(parent.children.length).toBe(2)
    const lineA = parent.children[0]

    layer.update([makeGroup('a', rect(10, 10, 5, 5)), makeGroup('c', rect(3, 3, 3, 3))])
    expect(parent.children.length).toBe(2)
    expect(parent.children[0]).toBe(lineA) // 实例恒等
    expect(parent.children.some((c) => c === lineA)).toBe(true)
  })

  it('几何变化 → 重建几何（新 BufferGeometry 实例）', () => {
    const parent = new THREE.Group()
    const layer = new GtRegionLayer(parent)
    layer.update([makeGroup('a', rect(10, 10, 5, 5))])
    const line = parent.children[0] as THREE.LineLoop
    const geoBefore = line.geometry

    layer.update([makeGroup('a', rect(20, 10, 5, 5))])
    expect(line.geometry).not.toBe(geoBefore)
    const pos = line.geometry.getAttribute('position')
    expect(pos.getX(0)).toBe(20)
  })

  it('颜色变化 → 换材质', () => {
    const parent = new THREE.Group()
    const layer = new GtRegionLayer(parent)
    layer.update([makeGroup('a', rect(10, 10, 5, 5), { color: '#22d3ee' })])
    const line = parent.children[0] as THREE.LineLoop
    const matBefore = line.material

    layer.update([makeGroup('a', rect(10, 10, 5, 5), { color: '#f472b6' })])
    expect(line.material).not.toBe(matBefore)
  })

  it('空清单清空全部线', () => {
    const parent = new THREE.Group()
    const layer = new GtRegionLayer(parent)
    layer.update([makeGroup('a', rect(10, 10, 5, 5))])
    layer.update([])
    expect(parent.children.length).toBe(0)
  })
})

describe('显隐', () => {
  it('逐组 visible → line.visible；总显隐 → parent.visible', () => {
    const parent = new THREE.Group()
    const layer = new GtRegionLayer(parent)
    layer.update([
      makeGroup('a', rect(10, 10, 5, 5), { visible: true }),
      makeGroup('b', rect(5, 5, 5, 5), { visible: false }),
    ])
    expect((parent.children[0] as THREE.LineLoop).visible).toBe(true)
    expect((parent.children[1] as THREE.LineLoop).visible).toBe(false)
    layer.setVisible(false)
    expect(parent.visible).toBe(false)
    layer.setVisible(true)
    expect(parent.visible).toBe(true)
  })
})

describe('raycast 置空（不参与框拾取）', () => {
  it('射线穿过区域线框无命中', () => {
    const parent = new THREE.Group()
    const layer = new GtRegionLayer(parent)
    layer.update([makeGroup('a', rect(10, 10, 5, 5))])
    parent.updateMatrixWorld(true)
    const rc = new THREE.Raycaster()
    rc.set(new THREE.Vector3(0, 0, 10), new THREE.Vector3(0, 0, -1))
    expect(rc.intersectObjects(parent.children, true)).toEqual([])
  })
})

describe('dispose', () => {
  it('清空 parent 子节点，可重复调用', () => {
    const parent = new THREE.Group()
    const layer = new GtRegionLayer(parent)
    layer.update([makeGroup('a', rect(10, 10, 5, 5)), makeGroup('b', { shape: 'circle', radius: 5 })])
    layer.dispose()
    expect(parent.children.length).toBe(0)
    expect(() => layer.dispose()).not.toThrow()
  })
})