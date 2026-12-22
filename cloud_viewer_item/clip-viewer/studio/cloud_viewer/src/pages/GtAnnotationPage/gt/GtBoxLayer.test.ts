/**
 * GtBoxLayer 单测（node env，THREE 纯数学；标签默认关 → 无 canvas 依赖）
 *
 * <p>覆盖：拾取补偿数学（绝对外扩 0.15m）、id 增量 diff（Group 实例恒等）、
 * 位姿/旋转序、射线拾取（命中/外扩内命中/外扩外漏选/最近命中）、选中材质切换。
 *
 * @module pages/GtAnnotationPage/gt/GtBoxLayer.test
 */

import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'

import { GtBoxLayer, computePickScale } from './GtBoxLayer'
import type { GtClassName, GtObject } from './gtTypes'

/** 构造合法 GtObject（边界校验后的内部形态） */
function makeObject(
  id: string,
  opts?: {
    xyz?: [number, number, number]
    lwh?: [number, number, number]
    ypr?: [number, number, number]
    className?: GtClassName
  },
): GtObject {
  return {
    version: '1.0.0',
    objects_2d: [],
    objects_3d: [
      {
        sensor_name: 'lidar',
        box: {
          xyz_m: opts?.xyz ?? [0, 0, 0],
          lwh_m: opts?.lwh ?? [4.2, 1.7, 1.4],
          ypr_deg: opts?.ypr ?? [0, 0, 0],
        },
      },
    ],
    tracking_info: { version: '1.0.0', id },
    class_name: opts?.className ?? 'car',
    raw: {},
  }
}

describe('computePickScale（绝对外扩 0.15m/边）', () => {
  it('轿车 (4.2,1.7,1.4)：世界拾取尺寸 = lwh + 0.3', () => {
    const lwh: [number, number, number] = [4.2, 1.7, 1.4]
    const scale = computePickScale(lwh)
    lwh.forEach((dim, i) => {
      expect(dim * scale[i]).toBeCloseTo(dim + 0.3, 10)
    })
  })

  it('货运车 (12,2.5,3.5)：外扩恒 0.3，不随框尺寸等比缩放', () => {
    const lwh: [number, number, number] = [12, 2.5, 3.5]
    const scale = computePickScale(lwh)
    lwh.forEach((dim, i) => {
      expect(dim * scale[i]).toBeCloseTo(dim + 0.3, 10)
    })
    // 大框补偿比例更小（绝对边距的直接推论）
    expect(scale[0]).toBeLessThan(computePickScale([4.2, 1.7, 1.4])[0])
  })
})

describe('updateFrame id 增量 diff', () => {
  it('新增/消失/存续：存续框 Group 实例恒等，消失框移出 parent', () => {
    const parent = new THREE.Group()
    const layer = new GtBoxLayer(parent)
    layer.updateFrame([makeObject('a'), makeObject('b')])
    expect(parent.children.length).toBe(2)
    const groupA = layer.getGroup('a')
    expect(groupA).toBeDefined()

    layer.updateFrame([makeObject('a', { xyz: [1, 2, 3] }), makeObject('c')])
    expect(layer.getGroup('a')).toBe(groupA) // 实例恒等（非重建）
    expect(layer.getGroup('b')).toBeUndefined()
    expect(parent.children.length).toBe(2)
    expect(groupA!.position.toArray()).toEqual([1, 2, 3])
    expect(parent.children).toContain(layer.getGroup('c'))
  })

  it('存续框尺寸变化 → 拾取补偿重算', () => {
    const parent = new THREE.Group()
    const layer = new GtBoxLayer(parent)
    layer.updateFrame([makeObject('a', { lwh: [4.2, 1.7, 1.4] })])
    const pick = layer.getGroup('a')!.getObjectByName('pick') as THREE.Mesh
    expect(pick.scale.x).toBeCloseTo(4.5 / 4.2, 10)

    layer.updateFrame([makeObject('a', { lwh: [12, 2.5, 3.5] })])
    expect(pick.scale.x).toBeCloseTo(12.3 / 12, 10)
    expect(pick.scale.y).toBeCloseTo(2.8 / 2.5, 10)
    expect(pick.scale.z).toBeCloseTo(3.8 / 3.5, 10)
  })

  it('空帧清空全部框', () => {
    const parent = new THREE.Group()
    const layer = new GtBoxLayer(parent)
    layer.updateFrame([makeObject('a'), makeObject('b')])
    layer.updateFrame([])
    expect(parent.children.length).toBe(0)
    expect(layer.getGroup('a')).toBeUndefined()
  })
})

describe('位姿与旋转序（设计 §1.4）', () => {
  it('position=xyz / scale=lwh / Euler(roll,pitch,yaw,ZYX)', () => {
    const parent = new THREE.Group()
    const layer = new GtBoxLayer(parent)
    layer.updateFrame([
      makeObject('a', { xyz: [10, -5, 1.5], lwh: [4.2, 1.7, 1.4], ypr: [90, 10, 5] }),
    ])
    const group = layer.getGroup('a')!
    expect(group.position.toArray()).toEqual([10, -5, 1.5])
    expect(group.scale.toArray()).toEqual([4.2, 1.7, 1.4])
    expect(group.rotation.order).toBe('ZYX')
    expect(group.rotation.x).toBeCloseTo(THREE.MathUtils.degToRad(5), 10)
    expect(group.rotation.y).toBeCloseTo(THREE.MathUtils.degToRad(10), 10)
    expect(group.rotation.z).toBeCloseTo(THREE.MathUtils.degToRad(90), 10)
  })
})

describe('pick 射线拾取', () => {
  function setup() {
    const parent = new THREE.Group()
    const layer = new GtBoxLayer(parent)
    layer.updateFrame([makeObject('a', { lwh: [4.2, 1.7, 1.4] })])
    parent.updateMatrixWorld(true)
    return { parent, layer }
  }

  it('正上方射线命中框中心', () => {
    const { layer } = setup()
    const rc = new THREE.Raycaster()
    rc.set(new THREE.Vector3(0, 0, 10), new THREE.Vector3(0, 0, -1))
    expect(layer.pick(rc)).toBe('a')
  })

  it('框外 0.1m（< 0.15m 外扩）仍命中', () => {
    const { layer } = setup()
    const rc = new THREE.Raycaster()
    // l/2 = 2.1，pick 半宽 = 2.25；x=2.2 在面外、拾取盒内
    rc.set(new THREE.Vector3(2.2, 0, 10), new THREE.Vector3(0, 0, -1))
    expect(layer.pick(rc)).toBe('a')
  })

  it('框外 0.2m（> 0.15m 外扩）漏选返回 null', () => {
    const { layer } = setup()
    const rc = new THREE.Raycaster()
    rc.set(new THREE.Vector3(2.3, 0, 10), new THREE.Vector3(0, 0, -1))
    expect(layer.pick(rc)).toBeNull()
  })

  it('多框重叠取最近命中', () => {
    const parent = new THREE.Group()
    const layer = new GtBoxLayer(parent)
    layer.updateFrame([makeObject('a'), makeObject('b', { xyz: [0, 0, 5] })])
    parent.updateMatrixWorld(true)
    const rc = new THREE.Raycaster()
    rc.set(new THREE.Vector3(0, 0, 20), new THREE.Vector3(0, 0, -1))
    expect(layer.pick(rc)).toBe('b')
  })

  it('框整体隐藏时不拾取', () => {
    const { parent, layer } = setup()
    parent.visible = false
    const rc = new THREE.Raycaster()
    rc.set(new THREE.Vector3(0, 0, 10), new THREE.Vector3(0, 0, -1))
    expect(layer.pick(rc)).toBeNull()
  })
})

describe('选中/hover 材质切换', () => {
  it('setSelected 换高亮材质，取消恢复常态；selected 优先于 hover', () => {
    const parent = new THREE.Group()
    const layer = new GtBoxLayer(parent)
    layer.updateFrame([makeObject('a')])
    const edges = layer.getGroup('a')!.getObjectByName('edges') as THREE.LineSegments
    const normalMat = edges.material

    layer.setHover('a')
    const hoverMat = edges.material
    expect(hoverMat).not.toBe(normalMat)

    layer.setSelected('a')
    const selectedMat = edges.material
    expect(selectedMat).not.toBe(hoverMat)

    // 选中态下 hover 切换不影响选中材质
    layer.setHover(null)
    expect(edges.material).toBe(selectedMat)

    layer.setSelected(null)
    expect(edges.material).toBe(normalMat)
  })
})

describe('dispose（D4 所有权分离）', () => {
  it('dispose 清空框；disposeSharedResources 独立可调', () => {
    const parent = new THREE.Group()
    const layer = new GtBoxLayer(parent)
    layer.updateFrame([makeObject('a'), makeObject('b')])
    layer.dispose()
    expect(parent.children.length).toBe(0)
    expect(layer.getGroup('a')).toBeUndefined()
    expect(() => layer.disposeSharedResources()).not.toThrow()
  })
})

describe('朝向箭头（顶面杆 + V 撑满整个顶面 + 固定醒目粗线 + 完整 3D 朝向）', () => {
  it('每框建 arrow 子节点：顶面中心微抬、单位 scale、共享几何/材质、杆 + V 头', () => {
    const parent = new THREE.Group()
    const layer = new GtBoxLayer(parent)
    layer.updateFrame([
      makeObject('a', { lwh: [4.2, 1.7, 1.4] }),
      makeObject('b', { lwh: [12, 2.5, 3.5] }),
    ])
    const arrowA = layer.getGroup('a')!.getObjectByName('arrow') as LineSegments2
    expect(arrowA).toBeInstanceOf(LineSegments2)
    // 单位杆 + V：锚点顶面中心、上抬 0.02m；scale=(1,1,1) 由 Group scale=(l,w,h) 拉伸
    expect(arrowA.position.x).toBe(0)
    expect(arrowA.position.y).toBe(0)
    expect(arrowA.position.z).toBeCloseTo(0.5 + 0.02 / 1.4, 10)
    expect(arrowA.scale.toArray()).toEqual([1, 1, 1])
    const arrowB = layer.getGroup('b')!.getObjectByName('arrow') as LineSegments2
    expect(arrowB.geometry).toBe(arrowA.geometry) // 共享几何
    expect(arrowB.material).toBe(arrowA.material) // 共享固定色粗线材质
    expect(arrowB.position.z).toBeCloseTo(0.5 + 0.02 / 3.5, 10)
    // 主视图几何 3 段（杆 + V 头，无垂直 V；Line2 实例化几何 instanceCount）；
    // 三视图几何保留原展示 5 段（普通 BufferGeometry）
    expect(arrowA.geometry.instanceCount).toBe(3)
    expect(layer.getViewArrowGeometry().getAttribute('position').count).toBe(10)
  })

  it('小框 (l=0.6)：杆全长抵前/后两边，V 尖端抵前缘中点、两尾在侧边中点', () => {
    const parent = new THREE.Group()
    const layer = new GtBoxLayer(parent)
    layer.updateFrame([makeObject('a', { lwh: [0.6, 0.6, 1.7] })])
    const group = layer.getGroup('a')!
    const arrow = group.getObjectByName('arrow') as LineSegments2
    expect(arrow.scale.toArray()).toEqual([1, 1, 1])
    group.updateMatrixWorld(true)
    const shaftTail = arrow.localToWorld(new THREE.Vector3(-0.5, 0, 0))
    const tip = arrow.localToWorld(new THREE.Vector3(0.5, 0, 0))
    const wingL = arrow.localToWorld(new THREE.Vector3(0, 0.5, 0))
    const wingR = arrow.localToWorld(new THREE.Vector3(0, -0.5, 0))
    expect(shaftTail.x).toBeCloseTo(-0.3, 6) // 杆尾抵后缘中点
    expect(shaftTail.y).toBeCloseTo(0, 6)
    expect(tip.x).toBeCloseTo(0.3, 6) // 尖端抵前缘中点
    expect(tip.y).toBeCloseTo(0, 6)
    expect(wingL.x).toBeCloseTo(0, 6) // V 尾在左侧边中点
    expect(wingL.y).toBeCloseTo(0.3, 6)
    expect(wingR.x).toBeCloseTo(0, 6) // V 尾在右侧边中点
    expect(wingR.y).toBeCloseTo(-0.3, 6)
    expect(shaftTail.z).toBeCloseTo(0.85 + 0.02, 6) // 贴顶面上抬
    expect(tip.z).toBeCloseTo(0.85 + 0.02, 6)
    expect(wingL.z).toBeCloseTo(0.85 + 0.02, 6)
    expect(wingR.z).toBeCloseTo(0.85 + 0.02, 6)
  })

  it('存续框尺寸变化 → 杆 + V 随顶面拉伸（世界长恒 = 框长、宽恒 = 框宽）', () => {
    const parent = new THREE.Group()
    const layer = new GtBoxLayer(parent)
    layer.updateFrame([makeObject('a', { lwh: [4.2, 1.7, 1.4] })])
    const arrow = layer.getGroup('a')!.getObjectByName('arrow') as LineSegments2
    layer.updateFrame([makeObject('a', { lwh: [12, 2.5, 3.5] })])
    expect(arrow.scale.toArray()).toEqual([1, 1, 1])
    expect(arrow.position.z).toBeCloseTo(0.5 + 0.02 / 3.5, 10)
    const group = layer.getGroup('a')!
    group.updateMatrixWorld(true)
    const shaftTail = arrow.localToWorld(new THREE.Vector3(-0.5, 0, 0))
    const tip = arrow.localToWorld(new THREE.Vector3(0.5, 0, 0))
    const wing = arrow.localToWorld(new THREE.Vector3(0, 0.5, 0))
    expect(shaftTail.x).toBeCloseTo(-6, 6) // 杆尾抵后缘 -l/2
    expect(tip.x).toBeCloseTo(6, 6) // 尖端抵前缘 l/2
    expect(wing.x).toBeCloseTo(0, 6) // V 尾在侧边中点（长度方向居中）
    expect(wing.y).toBeCloseTo(1.25, 6) // 侧边 w/2
    // 缩到小框：锚点仍顶面中心
    layer.updateFrame([makeObject('a', { lwh: [0.6, 0.6, 1.7] })])
    expect(arrow.position.x).toBe(0)
    expect(arrow.position.z).toBeCloseTo(0.5 + 0.02 / 1.7, 10)
  })

  it('yaw 90°：尖端世界方向 = R·(+x)，抵前缘中点（完整 3D 朝向）', () => {
    const parent = new THREE.Group()
    const layer = new GtBoxLayer(parent)
    layer.updateFrame([makeObject('a', { lwh: [4.2, 1.7, 1.4], ypr: [90, 0, 0] })])
    const group = layer.getGroup('a')!
    group.updateMatrixWorld(true)
    const arrow = group.getObjectByName('arrow') as LineSegments2
    const tip = arrow.localToWorld(new THREE.Vector3(0.5, 0, 0))
    // 尖端 R·(2.1, 0, 0.72)；yaw90 → (0, 2.1, 0.72)
    expect(tip.x).toBeCloseTo(0, 6)
    expect(tip.y).toBeCloseTo(2.1, 6)
    expect(tip.z).toBeCloseTo(0.72, 6)
  })

  it('箭头固定醒目色粗线：不随选中/hover 切换，与棱边类别材质解耦', () => {
    const parent = new THREE.Group()
    const layer = new GtBoxLayer(parent)
    layer.updateFrame([makeObject('a')])
    const group = layer.getGroup('a')!
    const edges = group.getObjectByName('edges') as THREE.LineSegments
    const arrow = group.getObjectByName('arrow') as LineSegments2
    const mat = arrow.material
    expect(mat).toBeInstanceOf(LineMaterial)
    expect(mat.color.getHex()).toBe(0xccff00)
    expect(mat.uniforms.linewidth.value).toBe(2)
    expect(mat.worldUnits).toBe(false)
    expect(mat).not.toBe(edges.material)
    layer.setSelected('a')
    expect(arrow.material).toBe(mat)
    layer.setHover('a')
    expect(arrow.material).toBe(mat)
    layer.setSelected(null)
    layer.setHover(null)
    expect(arrow.material).toBe(mat)
    expect(mat.color.getHex()).toBe(0xccff00)
  })
})