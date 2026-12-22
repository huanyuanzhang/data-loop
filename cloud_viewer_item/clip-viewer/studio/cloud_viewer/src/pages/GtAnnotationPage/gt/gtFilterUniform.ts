/**
 * 选中框内点染色 uniform（设计 §6 / M2-4，M3 抽模块供主视图/三视图共享）
 *
 * <p>主视图 type=0 染色持续保持不 restore；三视图 type=1 渲染后调本函数恢复
 * 主视图染色（set→render→restore 串行纪律，互不串扰）。
 *
 * @module pages/GtAnnotationPage/gt/gtFilterUniform
 */

import * as THREE from 'three'

import type PointsMaterial from '@/engine/PointsMaterial'
import type { GtBoxLayer } from './GtBoxLayer'
import { gtClassColor } from './gtColors'
import type { GtObject } from './gtTypes'

/**
 * 无选中 / 框或对象缺失 → hasFilterBox=-1 关闭；
 * 否则 type=0（染色不剔除）+ matrix=inverse(box.matrixWorld) + min/max=±0.5（单位立方体局部）
 * + 类别色。
 */
export function applyFilterUniform(
  material: PointsMaterial,
  layer: GtBoxLayer,
  objects: ReadonlyArray<GtObject>,
  selectedId: string | null,
): void {
  const group = selectedId ? layer.getGroup(selectedId) : undefined
  const obj = selectedId ? objects.find((o) => o.tracking_info.id === selectedId) : undefined
  if (!group || !obj) {
    material.setUniforms({ hasFilterBox: -1 })
    return
  }
  group.updateMatrixWorld(true)
  const inverse = new THREE.Matrix4().copy(group.matrixWorld).invert()
  material.setUniforms({
    hasFilterBox: 1,
    boxInfo: {
      type: 0,
      matrix: inverse,
      min: new THREE.Vector3(-0.5, -0.5, -0.5),
      max: new THREE.Vector3(0.5, 0.5, 0.5),
      color: new THREE.Color(gtClassColor(obj.class_name)),
    },
  })
}