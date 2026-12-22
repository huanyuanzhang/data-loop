/**
 * 共享线渲染辅助工具
 *
 * <p>注：em/lanes 车道线在 lichtblick 中走的是 native THREE.Line 分支
 * （1px，depthTest=false，renderOrder=10000+id），由 EmLanesLayer 直接用
 * 原生 Line 实现。
 *
 * @module QuickAnnotateView/layers/instances/lineRendering
 */

import * as THREE from 'three'

/**
 * 递归释放 Object3D 子树的 geometry / material 资源
 *
 * <p>各 Layer 的 clearGroup / dispose 共用，避免重复编写 traverse 释放逻辑。
 */
export function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh
    if (mesh.geometry) mesh.geometry.dispose()
    const material = (node as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined
    if (material) {
      if (Array.isArray(material)) material.forEach((m) => m.dispose())
      else material.dispose()
    }
  })
}
