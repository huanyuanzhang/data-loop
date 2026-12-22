/**
 * 坐标系变换工具
 *
 * <h3>坐标系约定（与 lichtblick 一致，遵循 ROS REP-103）</h3>
 * <ul>
 *   <li>Topic payload 坐标系（vehicle frame）：+x 前、+y 左、+z 上</li>
 *   <li>Scene 坐标系：与 payload 完全一致，无需任何变换</li>
 *   <li>Yaw / theta 约定：0 朝 +x（前向），逆时针为正</li>
 *   <li>朝向向量：(cos(theta), sin(theta), 0)</li>
 * </ul>
 *
 * <h3>历史背景</h3>
 * <p>此前 scene 坐标系曾约定 +x 右、+y 前、+z 上（three.js 默认 Y-up 风格），
 * 需要把 payload 的 +x 前/+y 左 翻转到 scene 的 +y 前/-x 左。
 * 这导致：
 * <ul>
 *   <li>Layer 需要为每个点做 (x,y) → (-y,x) 翻转</li>
 *   <li>EgoModelLayer 需要额外的 rotation.z = PI/2</li>
 *   <li>BoxGeometry(length, height, width) 参数顺序违反三个轴的语义，导致车高方向错误</li>
 * </ul>
 * 改为与 lichtblick 一致的「scene 即 vehicle frame」后，所有变换变成恒等，
 * Layer 渲染代码大幅简化且不易出错。</p>
 *
 * @see https://www.ros.org/reps/rep-0103.html
 * @module QuickAnnotateView/layers/instances/transform
 */

import * as THREE from 'three'
import type { Vec3 } from '@/services/topicData'

/**
 * 把 payload 点坐标写入 target。
 * scene 系 = payload 系（ROS REP-103），故为恒等变换。
 * 保留函数签名是为了 Layer 代码可读性，且若未来 scene 系约定改变，
 * 只需改本文件即可，无需逐 Layer 修改。
 */
export function egoToScene(p: Vec3, target: THREE.Vector3): THREE.Vector3 {
  return target.set(p.x, p.y, p.z)
}

/** payload theta 直接作为 scene rotation.z（0 朝 +x，逆时针为正） */
export function egoThetaToSceneZ(theta: number): number {
  return theta
}

/** payload 点序列 → scene Vector3 数组（恒等映射） */
export function egoPointsToScene(points: Vec3[]): THREE.Vector3[] {
  return points.map((p) => new THREE.Vector3(p.x, p.y, p.z))
}
