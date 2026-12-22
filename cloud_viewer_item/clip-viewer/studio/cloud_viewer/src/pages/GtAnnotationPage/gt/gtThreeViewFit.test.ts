/**
 * 三视图 auto-fit 纯数学单测（node env，THREE 纯数学）
 *
 * <p>覆盖：8 角点相机空间投影 → ortho 半宽/半高（padding）、宽高比修正、
 * yaw 旋转后 extents 交换、far 投影深度 slab、平移不变性。
 *
 * @module pages/GtAnnotationPage/gt/gtThreeViewFit.test
 */

import { describe, expect, it } from 'vitest'
import * as THREE from 'three'

import { computeThreeViewFit } from './gtThreeViewFit'

/** 顶视相机：center 正上方 +z，up=+y（与 THREE_VIEWS[0] 同约定） */
function topCamera(center: THREE.Vector3): THREE.OrthographicCamera {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 200)
  cam.position.set(center.x, center.y, center.z + 100)
  cam.up.set(0, 1, 0)
  cam.lookAt(center)
  cam.updateMatrixWorld()
  return cam
}

/** 框世界矩阵：compose(位置, 旋转, scale=lwh)（GtBoxLayer 同约定） */
function boxMatrix(
  pos: [number, number, number],
  lwh: [number, number, number],
  yawDeg = 0,
): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, (yawDeg * Math.PI) / 180)),
    new THREE.Vector3(...lwh),
  )
}

describe('computeThreeViewFit（8 角点 auto-fit）', () => {
  const center = new THREE.Vector3(10, 20, 5)
  const box = boxMatrix([10, 20, 5], [4, 2, 2])
  const cam = topCamera(center)

  it('轴对齐框：半宽/半高 = 半 extents × padding，far = 深度 + 余量', () => {
    const fit = computeThreeViewFit(box, cam.matrixWorldInverse, 2)
    // 顶视相机空间 x=世界x(半2)、y=世界y(半1)；aspect=2 恰等于 extents 比 → 不修正
    expect(fit.halfW).toBeCloseTo(2 * 1.15, 10)
    expect(fit.halfH).toBeCloseTo(1 * 1.15, 10)
    // 相机距中心 100，框半深 1 → 最大投影深度 101
    expect(fit.far).toBeCloseTo(101.5, 10)
  })

  it('宽高比修正：aspect 大于 extents 比 → 半宽按半高×aspect 扩张（不裁框）', () => {
    const fit = computeThreeViewFit(box, cam.matrixWorldInverse, 4)
    expect(fit.halfH).toBeCloseTo(1.15, 10)
    expect(fit.halfW).toBeCloseTo(1.15 * 4, 10)
  })

  it('宽高比修正：aspect 小于 extents 比 → 半高按半宽/aspect 扩张', () => {
    const fit = computeThreeViewFit(box, cam.matrixWorldInverse, 1)
    expect(fit.halfW).toBeCloseTo(2.3, 10)
    expect(fit.halfH).toBeCloseTo(2.3, 10)
  })

  it('yaw 90°：顶视 extents 交换（x↔y）', () => {
    const rotated = boxMatrix([10, 20, 5], [4, 2, 2], 90)
    const fit = computeThreeViewFit(rotated, cam.matrixWorldInverse, 2)
    // 旋转后世界 x 半=1、y 半=2 → raw 比 0.5 < aspect 2 → 半宽=半高×2
    expect(fit.halfH).toBeCloseTo(2 * 1.15, 10)
    expect(fit.halfW).toBeCloseTo(2 * 1.15 * 2, 10)
  })

  it('自定义 padding 生效', () => {
    const fit = computeThreeViewFit(box, cam.matrixWorldInverse, 2, 1)
    expect(fit.halfW).toBeCloseTo(2, 10)
    expect(fit.halfH).toBeCloseTo(1, 10)
  })

  it('平移不变：相机跟随框中心 → 半宽/半高与位置无关', () => {
    const box2 = boxMatrix([-30, 8, -2], [4, 2, 2])
    const cam2 = topCamera(new THREE.Vector3(-30, 8, -2))
    const fit = computeThreeViewFit(box2, cam2.matrixWorldInverse, 2)
    expect(fit.halfW).toBeCloseTo(2.3, 10)
    expect(fit.halfH).toBeCloseTo(1.15, 10)
  })

  it('extraWorldPoints：箭头尖端伸出框外 → 并入 extents 不裁', () => {
    // 框 [4,2,2] 中心 (10,20,5)，顶视；尖端世界 (13.5,20,5)（前脸 x=12 外伸 1.5）
    const tip = new THREE.Vector3(13.5, 20, 5)
    const fit = computeThreeViewFit(box, cam.matrixWorldInverse, 2, 1.15, [tip])
    // 相机空间尖端 x=3.5 > 框半 2 → maxX=3.5；aspect2 → 半高=半宽/2
    expect(fit.halfW).toBeCloseTo(3.5 * 1.15, 10)
    expect(fit.halfH).toBeCloseTo((3.5 * 1.15) / 2, 10)
  })

  it('extraWorldPoints 空数组 → 与纯 8 角点一致', () => {
    const a = computeThreeViewFit(box, cam.matrixWorldInverse, 2)
    const b = computeThreeViewFit(box, cam.matrixWorldInverse, 2, 1.15, [])
    expect(b.halfW).toBeCloseTo(a.halfW, 10)
    expect(b.halfH).toBeCloseTo(a.halfH, 10)
    expect(b.far).toBeCloseTo(a.far, 10)
  })
})