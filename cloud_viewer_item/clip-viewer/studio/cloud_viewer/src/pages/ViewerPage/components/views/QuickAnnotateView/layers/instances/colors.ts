/**
 * 障碍物渲染颜色工具（完全对齐 lichtblick）
 *
 * <h3>来源映射</h3>
 * <ul>
 *   <li>HEADING_ARROW_COLOR: colors.ts L136 = {r:1,g:1,b:1,a:0.95}</li>
 *   <li>POLYGON_COLOR: obstacleConverters.ts L1774 = {r:1,g:0.5,b:0,a:1}</li>
 *   <li>VELOCITY_ARROW_ALPHA: obstacleConverters.ts L218 = 0.96</li>
 *   <li>ACCEL_COLOR: obstacleConverters.ts L1754 = {r:1,g:0.5,b:0,a:1}</li>
 *   <li>MEASUREMENT_COLOR: obstacleConverters.ts L1812 = {r:0,g:1,b:0.5,a:1}</li>
 * </ul>
 *
 * @module QuickAnnotateView/layers/instances/colors
 */

import * as THREE from 'three'

/**
 * 速度渐变色带（995 色，5 段拼接，对齐 lichtblick TRAJ_COLOR_BAR markerHelpers.ts L494-L512）。
 *
 * <p>色带节点（index 由小到大）：暗红 → 红 → 黄 → 青 → 蓝 → 暗蓝。
 * 关键映射：rate = 1 - speed/28（speed=0 → 暗蓝；speed=28 → 暗红）。
 */
export const TRAJ_COLOR_BAR: THREE.Color[] = (() => {
  const colors: THREE.Color[] = []
  // 段 1: 暗红 → 红（115 色）
  for (let i = 0; i < 115; i++) colors.push(new THREE.Color((140 + i) / 255, 0, 0))
  // 段 2: 红 → 黄（255 色）
  for (let i = 0; i < 255; i++) colors.push(new THREE.Color(1, i / 255, 0))
  // 段 3: 黄 → 青（255 色）
  for (let i = 0; i < 255; i++) colors.push(new THREE.Color(1 - i / 255, 1, i / 255))
  // 段 4: 青 → 蓝（255 色）
  for (let i = 0; i < 255; i++) colors.push(new THREE.Color(0, 1 - i / 255, 1))
  // 段 5: 蓝 → 暗蓝（115 色）
  for (let i = 0; i < 115; i++) colors.push(new THREE.Color(0, 0, 1 - i / 255))
  return colors
})() // 总长 995

/** 速度颜色归一化上限（m/s，对齐 lichtblick SPEED_COLOR_MAX=28） */
export const SPEED_COLOR_MAX = 28

/**
 * 速度 → 颜色（对齐 lichtblick speedToTrajectoryColor markerHelpers.ts L514-L518）
 *
 * @param speed 速度大小（m/s）
 * @returns THREE.Color 实例（克隆，避免外部修改污染色带）
 */
export function speedToTrajectoryColor(speed: number): THREE.Color {
  const rate = Math.min(1, Math.max(0, 1.0 - speed / SPEED_COLOR_MAX))
  const index = Math.min(TRAJ_COLOR_BAR.length - 1, Math.floor(rate * TRAJ_COLOR_BAR.length))
  return TRAJ_COLOR_BAR[index]!.clone()
}

/** 速度箭头透明度（对齐 lichtblick OBSTACLE_VELOCITY_ARROW_ALPHA=0.96） */
export const VELOCITY_ARROW_ALPHA = 0.96

/** 速度箭头可见阈值（m/s，对齐 lichtblick speed > 0.1 才画速度箭头） */
export const VELOCITY_ARROW_MIN_SPEED = 0.1

/** 速度箭头长度计算（对齐 lichtblick getVelocityArrowLength） */
export function getVelocityArrowLength(speed: number): number {
  return Math.min(6, Math.max(0.8, speed * 0.45))
}

/** 速度箭头 shaft 直径（对齐 lichtblick OBSTACLE_VELOCITY_ARROW_SHAFT_DIAMETER=0.24） */
export const VELOCITY_ARROW_SHAFT_DIAMETER = 0.24
/** 速度箭头 head 直径（对齐 lichtblick OBSTACLE_VELOCITY_ARROW_HEAD_DIAMETER=0.5） */
export const VELOCITY_ARROW_HEAD_DIAMETER = 0.5
/** 速度箭头 head 长度（对齐 lichtblick OBSTACLE_VELOCITY_ARROW_HEAD_LENGTH=0.3） */
export const VELOCITY_ARROW_HEAD_LENGTH = 0.3

/** 朝向箭头颜色（白色，对齐 lichtblick HEADING_ARROW_COLOR = {r:1,g:1,b:1,a:0.95}） */
export const HEADING_ARROW_COLOR = 0xffffff
/** 朝向箭头透明度 */
export const HEADING_ARROW_ALPHA = 0.95
/** 朝向箭头 shaft 直径（对齐 lichtblick pushHeadingArrow shaft=0.04） */
export const HEADING_ARROW_SHAFT_DIAMETER = 0.04
/** 朝向箭头 head 直径（对齐 lichtblick pushHeadingArrow head=0.1） */
export const HEADING_ARROW_HEAD_DIAMETER = 0.1
/** 朝向箭头 head 长度（对齐 lichtblick pushHeadingArrow headLen=0.18） */
export const HEADING_ARROW_HEAD_LENGTH = 0.18

/**
 * 手动构造圆柱体 + 圆锥体箭头（完全对齐 lichtblick makeArrow 的 RViz ARROW 规范）。
 *
 * <p>不用 THREE.ArrowHelper，因为：
 * <ul>
 *   <li>ArrowHelper 的 shaft 是 1px 细线，不是圆柱体，视觉与 lichtblick 不一致</li>
 *   <li>ArrowHelper 没有 shaftDiameter 概念，无法控制杆部粗细</li>
 *   <li>ArrowHelper 的 head 默认过大，浮在空中视觉突兀</li>
 * </ul>
 *
 * <p>本函数构造的箭头：
 * <ul>
 *   <li>shaft：CylinderGeometry，直径=shaftDiameter，长度=totalLen-headLength</li>
 *   <li>head：ConeGeometry，底面直径=headDiameter，高度=headLength</li>
 *   <li>方向：from → to，自动 orient 到 +y（Cylinder/Cone 的默认轴）</li>
 * </ul>
 *
 * @param from 起点（世界/局部系坐标）
 * @param to 终点
 * @param color 16 进制颜色
 * @param opacity 透明度（0-1）
 * @param shaftDiameter 杆部直径（米）
 * @param headDiameter 头部直径（米）
 * @param headLength 头部长度（米）
 * @returns Group，包含 shaft + head 两个 Mesh
 */
export function makeArrowMesh(
  from: THREE.Vector3,
  to: THREE.Vector3,
  color: number,
  opacity: number,
  shaftDiameter: number,
  headDiameter: number,
  headLength: number,
): THREE.Group {
  const group = new THREE.Group()
  const dir = to.clone().sub(from)
  const totalLen = dir.length()
  if (totalLen < 1e-6) return group
  dir.normalize()
  const shaftLen = Math.max(0, totalLen - headLength)

  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
  })

  // shaft：圆柱体（默认沿 +y 轴）
  if (shaftLen > 0) {
    const shaftGeo = new THREE.CylinderGeometry(
      shaftDiameter / 2,
      shaftDiameter / 2,
      shaftLen,
      8,
    )
    const shaft = new THREE.Mesh(shaftGeo, mat)
    // 定位到 from + dir * (shaftLen/2)
    shaft.position.copy(from).add(dir.clone().multiplyScalar(shaftLen / 2))
    // 旋转：+y 轴 → dir
    shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)
    group.add(shaft)
  }

  // head：圆锥（默认沿 +y 轴，顶点朝 +y）
  if (headLength > 0) {
    const headGeo = new THREE.ConeGeometry(headDiameter / 2, headLength, 12)
    const head = new THREE.Mesh(headGeo, mat)
    // 定位到 from + dir * (shaftLen + headLength/2)
    head.position
      .copy(from)
      .add(dir.clone().multiplyScalar(shaftLen + headLength / 2))
    head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)
    group.add(head)
  }

  return group
}

/** polygon 多边形颜色（橙色，对齐 obstacleConverters.ts L1774 = {r:1,g:0.5,b:0}） */
export const POLYGON_COLOR = 0xff8000
/** polygon 透明度（alpha=1.0） */
export const POLYGON_ALPHA = 1.0

/** 加速度箭头颜色（橙色，对齐 obstacleConverters.ts L1754 = {r:1,g:0.5,b:0}） */
export const ACCEL_ARROW_COLOR = 0xff8000
/** 加速度箭头透明度（alpha=1.0） */
export const ACCEL_ARROW_ALPHA = 1.0

/** 传感器测量点颜色（绿色，对齐 obstacleConverters.ts L1812 = {r:0,g:1,b:0.5}） */
export const MEASUREMENT_COLOR = 0x00ff80
/** 传感器测量点透明度（alpha=1.0） */
export const MEASUREMENT_ALPHA = 1.0
/** 传感器测量点直径（对齐 obstacleConverters.ts dia=0.12） */
export const MEASUREMENT_DIAMETER = 0.12

/** 预测轨迹颜色（蓝色，对齐 obstacleConverters.ts L1786 = {r:0.5,g:0.5,b:1}） */
export const TRAJECTORY_COLOR = 0x8080ff
/** 预测轨迹透明度（alpha=1.0） */
export const TRAJECTORY_ALPHA = 1.0
