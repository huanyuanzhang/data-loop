/**
 * gtBoxEdges —— GT 盒 12 棱边车空间折线（设计 v6 / M4-1）
 *
 * <p>中心锚定 xyz_m（区别于 draftBoxEdges 的底面贴地 + 仅 yaw，不复用）；
 * 全旋转 R=Rz(yaw)·Ry(pitch)·Rx(roll)（ypr_deg 角度制，与 GtBoxLayer /
 * projection.buildRotationMatrix 同约定）。12 棱边拓扑同 draftBoxEdges
 * （底面 4 + 顶面 4 + 立柱 4）。
 *
 * <p>每边统一 segments 段线性细分（默认 16，车空间细分后投影）：畸变相机下
 * 直线投影会弯曲，细分保证最坏弦高 ≤1.6px（设计 v6：六路全 PINHOLE rational）。
 *
 * @module pages/GtAnnotationPage/gt/gtBoxEdges
 */

import type { AnnotationPoint } from '../../../utils/projection'
import type { GtBox } from './gtTypes'

/** 12 棱边拓扑（角点索引对；底面 4 + 顶面 4 + 立柱 4，同 draftBoxEdges） */
const EDGES: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
]

/**
 * 由 GT 盒生成 12 条棱边折线（车辆坐标系，供相机投影绘制）
 *
 * @param box GT 盒（中心 xyz_m / 尺寸 lwh_m / 姿态 ypr_deg 角度制）
 * @param segments 每边细分数（默认 16；每边输出 segments+1 点，端点即角点）
 */
export function gtBoxEdges(box: GtBox, segments = 16): AnnotationPoint[][] {
  const [cx, cy, cz] = box.xyz_m
  const [l, w, h] = box.lwh_m
  const [yawDeg, pitchDeg, rollDeg] = box.ypr_deg
  const yaw = (yawDeg * Math.PI) / 180
  const pitch = (pitchDeg * Math.PI) / 180
  const roll = (rollDeg * Math.PI) / 180

  const cosYaw = Math.cos(yaw), sinYaw = Math.sin(yaw)
  const cosPitch = Math.cos(pitch), sinPitch = Math.sin(pitch)
  const cosRoll = Math.cos(roll), sinRoll = Math.sin(roll)

  // R = Rz(yaw)·Ry(pitch)·Rx(roll)（行主序，公式同 projection.buildRotationMatrix）
  const r00 = cosYaw * cosPitch
  const r01 = cosYaw * sinPitch * sinRoll - sinYaw * cosRoll
  const r02 = cosYaw * sinPitch * cosRoll + sinYaw * sinRoll
  const r10 = sinYaw * cosPitch
  const r11 = sinYaw * sinPitch * sinRoll + cosYaw * cosRoll
  const r12 = sinYaw * sinPitch * cosRoll - cosYaw * sinRoll
  const r20 = -sinPitch
  const r21 = cosPitch * sinRoll
  const r22 = cosPitch * cosRoll

  const hl = l / 2, hw = w / 2, hh = h / 2
  // 8 角点局部坐标（0-3 底面 -hh，4-7 顶面 +hh；序同 draftBoxEdges）
  const local: Array<[number, number, number]> = [
    [hl, hw, -hh], [hl, -hw, -hh], [-hl, -hw, -hh], [-hl, hw, -hh],
    [hl, hw, hh], [hl, -hw, hh], [-hl, -hw, hh], [-hl, hw, hh],
  ]
  // 角点 → 车空间（中心锚定 + 全旋转）
  const corners: AnnotationPoint[] = local.map(([x, y, z]) => ({
    x: cx + r00 * x + r01 * y + r02 * z,
    y: cy + r10 * x + r11 * y + r12 * z,
    z: cz + r20 * x + r21 * y + r22 * z,
  }))

  // 每边车空间线性细分 segments+1 点（旋转是线性变换，车空间细分等价局部细分）
  return EDGES.map(([a, b]) => {
    const pa = corners[a]
    const pb = corners[b]
    const pts: AnnotationPoint[] = []
    for (let i = 0; i <= segments; i++) {
      const t = i / segments
      pts.push({
        x: pa.x + (pb.x - pa.x) * t,
        y: pa.y + (pb.y - pa.y) * t,
        z: pa.z + (pb.z - pa.z) * t,
      })
    }
    return pts
  })
}