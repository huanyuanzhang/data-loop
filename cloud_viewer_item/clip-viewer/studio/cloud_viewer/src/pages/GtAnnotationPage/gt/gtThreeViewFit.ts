/**
 * 三视图 auto-fit 纯数学 + 视口相机摆位（设计 §6 / M3-2，单测覆盖）
 *
 * <p>视图轴向（设计 v5）：顶/正(+x)/侧(+y) 沿框自身轴（extractRotation 去 lwh scale）、
 * up 经框旋转矩阵变换、lookAt 框中心；中性轴向标签（不语义车头）。
 * fit：单位立方体 8 角点经 box.matrixWorld→相机空间 → 宽高比+padding 设 ortho 边界，
 * near=0/far=投影深度 slab；auto-fit 无用户 zoom。
 *
 * @module pages/GtAnnotationPage/gt/gtThreeViewFit
 */

import * as THREE from 'three'

/** 三视图定义：中性轴向标签 + 框局部轴偏移/up（设计 v5，不语义车头） */
export const THREE_VIEWS = [
  { label: '顶', axis: new THREE.Vector3(0, 0, 1), up: new THREE.Vector3(0, 1, 0) },
  { label: '正 (+x)', axis: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 0, 1) },
  { label: '侧 (+y)', axis: new THREE.Vector3(0, 1, 0), up: new THREE.Vector3(0, 0, 1) },
]

/** ortho 相机距离（ortho 下距离仅影响 near/far 裁剪，取固定足够大值） */
export const VIEW_CAMERA_DIST = 100

/** auto-fit 结果：ortho 半宽/半高（含 padding+宽高比修正）+ far（投影深度 slab） */
export interface ThreeViewFit {
  halfW: number
  halfH: number
  far: number
}

/**
 * 单位立方体 8 角点（±0.5，Group scale=lwh 已含于 boxMatrixWorld）→ 世界 → 相机空间，
 * 取 max|x|/|y| × padding 为 ortho 半宽/半高，按视口宽高比修正（扩张短边不裁框）；
 * far = 最大投影深度 + 0.5m 余量（near=0 由调用方设）。
 * extraWorldPoints：额外世界点（如朝向箭头尖端，伸出框外）仅经相机逆变换并入 extents，
 * 避免被 ortho 边界裁剪；默认空 → 与纯 8 角点行为一致。
 */
export function computeThreeViewFit(
  boxMatrixWorld: THREE.Matrix4,
  cameraMatrixWorldInverse: THREE.Matrix4,
  aspect: number,
  padding = 1.15,
  extraWorldPoints?: readonly THREE.Vector3[],
): ThreeViewFit {
  const m = new THREE.Matrix4().multiplyMatrices(cameraMatrixWorldInverse, boxMatrixWorld)
  const corner = new THREE.Vector3()
  let maxX = 0
  let maxY = 0
  let maxDepth = 0
  for (let i = 0; i < 8; i++) {
    corner
      .set(i & 1 ? 0.5 : -0.5, i & 2 ? 0.5 : -0.5, i & 4 ? 0.5 : -0.5)
      .applyMatrix4(m)
    maxX = Math.max(maxX, Math.abs(corner.x))
    maxY = Math.max(maxY, Math.abs(corner.y))
    maxDepth = Math.max(maxDepth, -corner.z)
  }
  if (extraWorldPoints) {
    for (const p of extraWorldPoints) {
      corner.copy(p).applyMatrix4(cameraMatrixWorldInverse)
      maxX = Math.max(maxX, Math.abs(corner.x))
      maxY = Math.max(maxY, Math.abs(corner.y))
      maxDepth = Math.max(maxDepth, -corner.z)
    }
  }
  let halfW = maxX * padding
  let halfH = maxY * padding
  if (halfW / halfH < aspect) halfW = halfH * aspect
  else halfH = halfW / aspect
  return { halfW, halfH, far: maxDepth + 0.5 }
}

/** 视口相机摆位：偏移/up 沿框自身轴（extractRotation 去 scale），lookAt 框中心 */
export function placeViewCamera(
  camera: THREE.OrthographicCamera,
  boxMatrixWorld: THREE.Matrix4,
  axis: THREE.Vector3,
  up: THREE.Vector3,
): void {
  const rot = new THREE.Matrix4().extractRotation(boxMatrixWorld)
  const center = new THREE.Vector3().setFromMatrixPosition(boxMatrixWorld)
  camera.position
    .copy(center)
    .addScaledVector(axis.clone().transformDirection(rot), VIEW_CAMERA_DIST)
  camera.up.copy(up.clone().transformDirection(rot))
  camera.lookAt(center)
  camera.updateMatrixWorld()
}