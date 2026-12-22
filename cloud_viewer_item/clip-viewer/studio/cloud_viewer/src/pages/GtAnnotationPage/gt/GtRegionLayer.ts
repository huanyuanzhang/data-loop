/**
 * GtRegionLayer —— GT 自车区域地面线框渲染层
 *
 * <p>独立 Group 挂 engine.scene（不挂 annotateGroup，避免受 showBoxes 显隐牵连）。
 * 每组一个 LineLoop（z=0 地面）：矩形 4 顶点 / 圆 96 段，按色缓存 LineBasicMaterial。
 * raycast 置空（不参与框拾取）。
 *
 * <p>增量更新：按 id diff（范式 GtBoxLayer）——新增建线、消失移除并释放几何、
 * 存续几何/色变才重建几何 + 换材质；逐组 visible 由 line.visible 控制，
 * 总显隐由 parent.visible 控制。
 *
 * @module pages/GtAnnotationPage/gt/GtRegionLayer
 */

import * as THREE from 'three'

import type { RegionGeometry, RegionGroup } from './gtTypes'

/** 圆分段数 */
const CIRCLE_SEGMENTS = 96

/**
 * 纯函数：几何 → 地面线框顶点（z=0，自车系 +x 前 / +y 左）。
 * 矩形 4 顶点（LineLoop 自动闭合）；圆 96 段。供单测。
 */
export function buildRegionPositions(geometry: RegionGeometry): Float32Array {
  if (geometry.shape === 'circle') {
    const r = geometry.radius
    const pos = new Float32Array(CIRCLE_SEGMENTS * 3)
    for (let i = 0; i < CIRCLE_SEGMENTS; i++) {
      const theta = (i / CIRCLE_SEGMENTS) * Math.PI * 2
      pos[i * 3] = r * Math.cos(theta)
      pos[i * 3 + 1] = r * Math.sin(theta)
      pos[i * 3 + 2] = 0
    }
    return pos
  }
  const { front: f, back: b, left: l, right: r } = geometry
  return new Float32Array([
    f, l, 0,
    f, -r, 0,
    -b, -r, 0,
    -b, l, 0,
  ])
}

export class GtRegionLayer {
  private readonly parent: THREE.Group
  /** id → 线框（增量 diff） */
  private readonly lines = new Map<string, THREE.LineLoop>()
  /** id → 几何+色签名（变更检测） */
  private readonly sigs = new Map<string, string>()
  /** 色 → 材质缓存 */
  private readonly matCache = new Map<string, THREE.LineBasicMaterial>()

  constructor(parent: THREE.Group) {
    this.parent = parent
  }

  /** 按 id 增量更新（消失移除释放、新增创建、存续几何/色变重建） */
  update(groups: ReadonlyArray<RegionGroup>): void {
    const ids = new Set(groups.map((g) => g.id))
    for (const [id, line] of this.lines) {
      if (!ids.has(id)) {
        this.parent.remove(line)
        line.geometry.dispose()
        this.lines.delete(id)
        this.sigs.delete(id)
      }
    }
    for (const g of groups) {
      const sig = JSON.stringify(g.geometry) + '|' + g.color
      let line = this.lines.get(g.id)
      if (!line) {
        line = this.createLine(g)
        this.lines.set(g.id, line)
        this.sigs.set(g.id, sig)
        this.parent.add(line)
      } else if (this.sigs.get(g.id) !== sig) {
        line.geometry.dispose()
        line.geometry = this.buildGeometry(g.geometry)
        line.material = this.getMaterial(g.color)
        this.sigs.set(g.id, sig)
      }
      line.visible = g.visible
    }
  }

  /** 总显隐（parent.visible） */
  setVisible(visible: boolean): void {
    this.parent.visible = visible
  }

  /** 释放全部线框几何 + 缓存材质 */
  dispose(): void {
    for (const line of this.lines.values()) {
      this.parent.remove(line)
      line.geometry.dispose()
    }
    this.lines.clear()
    this.sigs.clear()
    for (const mat of this.matCache.values()) mat.dispose()
    this.matCache.clear()
  }

  // ===== 内部 =====

  private buildGeometry(geometry: RegionGeometry): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(buildRegionPositions(geometry), 3))
    return geo
  }

  private getMaterial(color: string): THREE.LineBasicMaterial {
    let mat = this.matCache.get(color)
    if (!mat) {
      mat = new THREE.LineBasicMaterial({ color })
      this.matCache.set(color, mat)
    }
    return mat
  }

  private createLine(g: RegionGroup): THREE.LineLoop {
    const line = new THREE.LineLoop(this.buildGeometry(g.geometry), this.getMaterial(g.color))
    // 不参与框拾取（防 Line threshold 误选）
    line.raycast = () => {}
    line.visible = g.visible
    return line
  }
}