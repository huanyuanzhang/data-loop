/**
 * 点云投影 + 着色工具
 *
 * 坐标变换链：
 *   P_vehicle（PCD原始数据）──R_c^T, -R_c^T·t_c──> P_camera ──K + 畸变──> (u,v)
 *
 * - PCD 文件已在车辆坐标系中（VIEWPOINT 0 0 0 1 0 0 0，x≥6m 验证），
 *   不需要 lidar 外参变换，直接作为 P_vehicle 使用
 * - 旋转矩阵：R = Rz(yaw) · Ry(pitch) · Rx(roll)（ZYX 内旋）
 * - vehicle→camera（外参是 camera→vehicle，需逆）：P_c = R_c^T · (P_v - t_c)
 * - 过滤：P_c.z ≤ 0（相机后方）或像素越界 → 丢弃
 *
 * 畸变模型按 cameraModel 分支：
 *   - PINHOLE：OpenCV rational（k1,k2,p1,p2,k3,k4,k5,k6）
 *   - EQUIDISTANT：Kannala-Brandt 鱼眼（k1,k2,k3,k4,p1,p2,k5,k6）
 *   distortion 长度不足时降级为无畸变
 *
 * 性能设计（遵循 react-best-practices 7.6 Combine Iterations）：
 *   - 投影与着色合并为单次遍历，避免创建中间对象数组
 *   - 输出扁平 Float32Array，每点 7 元素 [u,v,depth,r,g,b,a]
 *   - 范围计算（min/max）用循环，不用 sort（遵循 7.12）
 *
 * 着色逻辑已抽离到 utils/colorize.ts，本模块只负责坐标变换
 *
 * @module utils/projection
 */

import type { CameraInfo, LidarInfo } from '../types'
import {
  writeColorInto,
  type ColorStats,
  type PointColorMode,
} from './colorize'

// 重新导出 PointColorMode，保持外部 import 路径不变
export type { PointColorMode } from './colorize'

/** 单次投影+着色结果 */
export interface ProjectionResult {
  /** 扁平输出：[u1,v1,depth1,r1,g1,b1,a1, u2,v2,...]，已过滤越界/后方点 */
  buffer: Float32Array
  /** 有效点数（buffer.length / 7） */
  count: number
  /** 深度范围 */
  depthRange: [number, number]
  /** 高度范围（车体系 z） */
  heightRange: [number, number]
  /** 强度范围 */
  intensityRange: [number, number]
}

/** 每点的元素数（u, v, depth, r, g, b, a） */
const STRIDE = 7

/** 临时缓冲每点元素数（u, v, depth, height, intensity, r, g, b）；导出供调用方计算 scratch 容量 */
export const TMP_STRIDE = 8

/**
 * 由 yaw/pitch/roll 构造 3x3 旋转矩阵（ZYX 内旋）
 * 返回行主序 Float64Array：[r00, r01, r02, r10, r11, r12, r20, r21, r22]
 */
function buildRotationMatrix(yaw: number, pitch: number, roll: number): Float64Array {
  const cy = Math.cos(yaw), sy = Math.sin(yaw)
  const cp = Math.cos(pitch), sp = Math.sin(pitch)
  const cr = Math.cos(roll), sr = Math.sin(roll)

  // R = Rz(yaw) · Ry(pitch) · Rx(roll)
  // 标准ZYX内旋公式
  return new Float64Array([
    cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr,
    sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr,
    -sp,     cp * sr,                cp * cr,
  ])
}

/**
 * PINHOLE 畸变（OpenCV rational 模型）
 * distortion: [k1,k2,p1,p2,k3,k4,k5,k6]
 *
 * 返回畸变后的归一化坐标 (x_d, y_d)
 */
function distortPinhole(
  x: number,
  y: number,
  dist: number[],
): { x: number; y: number } {
  if (dist.length < 6) return { x, y }  // 系数不足，降级无畸变

  const r2 = x * x + y * y
  const r4 = r2 * r2
  const r6 = r4 * r2

  const k1 = dist[0], k2 = dist[1], p1 = dist[2], p2 = dist[3]
  const k3 = dist[4], k4 = dist[5], k5 = dist[6] ?? 0, k6 = dist[7] ?? 0

  // 径向畸变（rational 模型）
  const num = 1 + k1 * r2 + k2 * r4 + k3 * r6
  const den = 1 + k4 * r2 + k5 * r4 + k6 * r6
  const radial = num / den

  // 切向畸变
  const dx = 2 * p1 * x * y + p2 * (r2 + 2 * x * x)
  const dy = p1 * (r2 + 2 * y * y) + 2 * p2 * x * y

  return { x: radial * x + dx, y: radial * y + dy }
}

/**
 * EQUIDISTANT 鱼眼畸变（Kannala-Brandt 模型）
 * distortion: [k1,k2,k3,k4,p1,p2,k5,k6]
 *
 * 返回畸变后的归一化坐标 (x_d, y_d)
 */
function distortEquidistant(
  x: number,
  y: number,
  dist: number[],
): { x: number; y: number } {
  if (dist.length < 4) return { x, y }  // 系数不足，降级无畸变

  const r = Math.sqrt(x * x + y * y)
  if (r < 1e-9) return { x, y }

  const theta = Math.atan2(r, 1)
  const t2 = theta * theta
  const t4 = t2 * t2
  const t6 = t4 * t2
  const t8 = t4 * t4

  const k1 = dist[0], k2 = dist[1], k3 = dist[2], k4 = dist[3]
  const thetaD = theta * (1 + k1 * t2 + k2 * t4 + k3 * t6 + k4 * t8)

  const cdist = thetaD / r
  return { x: x * cdist, y: y * cdist }
}

interface ProjectAndColorizeInput {
  /** PCD xyz 扁平数组，长度 N*3 */
  positions: Float32Array
  /** PCD intensity（可选，长度 N） */
  intensities: Float32Array | null
  /** PCD rgb（可选，扁平数组，长度 N*3） */
  rgbs: Float32Array | null
  /** Lidar 外参 */
  lidar: LidarInfo
  /** 相机内外参 */
  camera: CameraInfo
  /** 着色模式 */
  colorMode: PointColorMode
  /** 全局范围统计（可选）：提供时着色按全局范围归一化（与 3D 点云一致），否则用本相机有效点范围 */
  globalStats?: ColorStats
  /** 复用临时缓冲（可选）：长度须 ≥ pointCount*TMP_STRIDE，不足时内部分配兜底 */
  scratch?: Float64Array
}

/**
 * 投影 + 着色（单次遍历，扁平输出）
 *
 * 流程：
 *   1. 第一阶段：遍历所有点，做坐标变换+畸变+越界过滤，记录 depth/height 的 min/max
 *      同时把有效点的中间数据写入临时 buffer（避免二次投影计算）
 *   2. 第二阶段：遍历有效点，按着色范围（globalStats 优先，否则本相机范围）着色，写入最终 buffer
 *
 * 返回扁平 Float32Array，每点 7 元素 [u,v,depth,r,g,b,a]
 *
 * @returns ProjectionResult
 */
export function projectAndColorize(input: ProjectAndColorizeInput): ProjectionResult {
  const { positions, intensities, rgbs, camera, colorMode, globalStats, scratch } = input

  const pointCount = positions.length / 3
  if (pointCount === 0) {
    return {
      buffer: new Float32Array(0),
      count: 0,
      depthRange: [0, 0],
      heightRange: [0, 0],
      intensityRange: [0, 0],
    }
  }

  // PCD 已在车辆坐标系，只需 camera 外参变换
  // lidar 参数保留在接口中以兼容未来 lidar 坐标系的 PCD 数据
  const R_c = buildRotationMatrix(camera.rotation.yaw, camera.rotation.pitch, camera.rotation.roll)

  // camera 平移（camera→vehicle）
  const tc = camera.translation

  // 选择畸变函数
  const isEquidistant = camera.cameraModel.toUpperCase() === 'EQUIDISTANT'
  const dist = camera.distortion
  const distortFn = isEquidistant ? distortEquidistant : distortPinhole

  // 相机内参
  const fx = camera.fx, fy = camera.fy, cx = camera.cx, cy = camera.cy
  const imgW = camera.imageWidth, imgH = camera.imageHeight

  // 第一阶段：投影 + 过滤 + 范围计算
  // 临时 buffer 存储有效点的 [u, v, depth, height, intensity, r, g, b]
  // scratch 复用：长度足够则共享调用方缓冲（跨相机复用，避免每相机巨量分配），不足兜底新分配
  const need = pointCount * TMP_STRIDE
  const tmpBuffer = scratch && scratch.length >= need ? scratch : new Float64Array(need)
  let validCount = 0

  let depthMin = Infinity, depthMax = -Infinity
  let heightMin = Infinity, heightMax = -Infinity
  let intensityMin = Infinity, intensityMax = -Infinity

  for (let i = 0; i < pointCount; i++) {
    const pIdx = i * 3

    // PCD 数据直接作为车辆坐标
    const vx = positions[pIdx]
    const vy = positions[pIdx + 1]
    const vz = positions[pIdx + 2]

    // P_vehicle - t_c（camera 平移是 camera→vehicle，所以减去）
    const dx = vx - tc.x
    const dy = vy - tc.y
    const dz = vz - tc.z

    // P_camera = R_c^T · (P_vehicle - t_c)
    // R_c^T 的行 = R_c 的列
    const cx_ = R_c[0] * dx + R_c[3] * dy + R_c[6] * dz
    const cy_ = R_c[1] * dx + R_c[4] * dy + R_c[7] * dz
    const cz_ = R_c[2] * dx + R_c[5] * dy + R_c[8] * dz

    // 过滤相机后方
    if (cz_ <= 0) continue

    // 归一化坐标
    const xn = cx_ / cz_
    const yn = cy_ / cz_

    // 畸变
    const d = distortFn(xn, yn, dist)

    // 像素坐标
    const u = fx * d.x + cx
    const v = fy * d.y + cy

    // 越界过滤
    if (u < 0 || u >= imgW || v < 0 || v >= imgH) continue

    // PCD rgb（如有）
    let pr = 0, pg = 0, pb = 0
    if (rgbs) {
      pr = rgbs[pIdx]
      pg = rgbs[pIdx + 1]
      pb = rgbs[pIdx + 2]
    }
    // PCD intensity（如有）
    const intensity = intensities ? intensities[i] : 0

    // 写入临时 buffer
    const tIdx = validCount * TMP_STRIDE
    tmpBuffer[tIdx] = u
    tmpBuffer[tIdx + 1] = v
    tmpBuffer[tIdx + 2] = cz_  // depth
    tmpBuffer[tIdx + 3] = vz   // height（车体系 z）
    tmpBuffer[tIdx + 4] = intensity
    tmpBuffer[tIdx + 5] = pr
    tmpBuffer[tIdx + 6] = pg
    tmpBuffer[tIdx + 7] = pb

    // 更新范围
    if (cz_ < depthMin) depthMin = cz_
    if (cz_ > depthMax) depthMax = cz_
    if (vz < heightMin) heightMin = vz
    if (vz > heightMax) heightMax = vz
    if (intensity < intensityMin) intensityMin = intensity
    if (intensity > intensityMax) intensityMax = intensity

    validCount++
  }

  // 处理无有效点的情况
  if (validCount === 0) {
    return {
      buffer: new Float32Array(0),
      count: 0,
      depthRange: [0, 0],
      heightRange: [0, 0],
      intensityRange: [0, 0],
    }
  }

  const depthRange: [number, number] = [depthMin, depthMax]
  const heightRange: [number, number] = [heightMin, heightMax]
  const intensityRange: [number, number] = [intensityMin, intensityMax]
  const stats: ColorStats = { depthRange, heightRange, intensityRange }

  // 着色范围：高度/强度优先全局统计（与 3D 点云归一化范围一致）；
  // 深度相对相机而言，始终用本相机有效点范围
  const colorStats: ColorStats = globalStats
    ? { depthRange, heightRange: globalStats.heightRange, intensityRange: globalStats.intensityRange }
    : stats
  // intensity 数据缺失时回退高度着色，避免全部点同色
  const effectiveMode: PointColorMode =
    colorMode === 'intensity' && !intensities ? 'height' : colorMode

  // 第二阶段：着色 + 写入最终 buffer（直写，零每点分配）
  const buffer = new Float32Array(validCount * STRIDE)
  const hasRgb = !!rgbs
  for (let i = 0; i < validCount; i++) {
    const tIdx = i * TMP_STRIDE
    const bIdx = i * STRIDE

    buffer[bIdx] = tmpBuffer[tIdx]         // u
    buffer[bIdx + 1] = tmpBuffer[tIdx + 1] // v
    buffer[bIdx + 2] = tmpBuffer[tIdx + 2] // depth
    writeColorInto(
      effectiveMode,
      tmpBuffer[tIdx + 2], // depth
      tmpBuffer[tIdx + 3], // height
      tmpBuffer[tIdx + 4], // intensity
      tmpBuffer[tIdx + 5], // r
      tmpBuffer[tIdx + 6], // g
      tmpBuffer[tIdx + 7], // b
      hasRgb,
      colorStats,
      buffer,
      bIdx + 3,
    )
    buffer[bIdx + 6] = 255  // alpha
  }

  return {
    buffer,
    count: validCount,
    depthRange,
    heightRange,
    intensityRange,
  }
}

// ---------------------------------------------------------------------------
// 标注折线投影（点云视角「标注」功能）
//
// 用户点云 3D 视图画线的顶点位于车辆坐标系（raycast 命中点云表面即是），
// 投影到相机复用上述 projectAndColorize 相同的坐标变换与畸变模型，保证与
// 点云投影（融合）几何完全一致。折线投影需额外做「相机前方裁剪」：顶点在
// 相机后方（cz ≤ 0）的线段会被截断到 cz = NEAR_PLANE，避免折线穿到相机
// 后方产生错误的 2D 连线。
// ---------------------------------------------------------------------------

/** 车辆坐标系 3D 点（标注折线顶点） */
export interface AnnotationPoint {
  x: number
  y: number
  z: number
}

/** 投影后的像素点（原图分辨率坐标，尚未换算为 canvas 坐标） */
export interface PixelPoint {
  u: number
  v: number
}

/** 相机前方裁剪平面：限制归一化坐标幅度，避免畸变多项式在 z→0 处发散产生飞线 */
const NEAR_PLANE = 0.3

/** 每相机安全归一化半径缓存（key = model|distortion） */
const safeRadiusCache = new Map<string, number>()

/**
 * 相机畸变模型的有效归一化半径上限 R_safe：
 * 径向畸变 rd(r) 保持「分母>0 且严格单调增」的最大 r（留 5% 裕量）。
 * 超出该域 rational 分母过零 / 径向折叠 → 像素发散翻侧（飞线/弯曲根因）。
 * 系数不足降级或理想针孔 → Infinity（不约束）。
 */
function safeRadiusFor(model: string, dist: number[]): number {
  const eq = model.toUpperCase() === 'EQUIDISTANT'
  if (eq ? dist.length < 4 : dist.length < 6) return Infinity
  const key = `${eq ? 'E' : 'P'}|${dist.join(',')}`
  const hit = safeRadiusCache.get(key)
  if (hit !== undefined) return hit

  let rd: (r: number) => number
  if (eq) {
    const k1 = dist[0], k2 = dist[1], k3 = dist[2], k4 = dist[3]
    rd = (r) => {
      const th = Math.atan(r)
      const t2 = th * th
      return th * (1 + k1 * t2 + k2 * t2 * t2 + k3 * t2 * t2 * t2 + k4 * t2 * t2 * t2 * t2)
    }
  } else {
    const k1 = dist[0], k2 = dist[1], k3 = dist[4]
    const k4 = dist[5], k5 = dist[6] ?? 0, k6 = dist[7] ?? 0
    rd = (r) => {
      const r2 = r * r, r4 = r2 * r2, r6 = r4 * r2
      const den = 1 + k4 * r2 + k5 * r4 + k6 * r6
      if (den <= 0) return NaN
      return (r * (1 + k1 * r2 + k2 * r4 + k3 * r6)) / den
    }
  }

  let prev = 0
  let limit = Infinity
  for (let r = 0.01; r <= 64; r += 0.01) {
    const v = rd(r)
    if (!Number.isFinite(v) || v <= prev) {
      limit = (r - 0.01) * 0.95
      break
    }
    prev = v
  }
  safeRadiusCache.set(key, limit)
  return limit
}

/**
 * 线段 P(t)=a+(b-a)t 落在相机有效域 {cz>NEAR_PLANE ∩ r<R_safe} 内的参数区间 [t0,t1]；
 * 无交集返回 null。r<R_safe 等价凸锥 cx²+cy² < R_safe²·cz²，代入得二次式 f(t)<0。
 * 凸性保证单区间，至多 2 个截断点。
 */
function clipSegmentToCameraDomain(
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
  rSafe: number,
): [number, number] | null {
  // cz > NEAR_PLANE 区间
  let n0 = 0, n1 = 1
  const dz = b.z - a.z
  if (dz === 0) {
    if (a.z <= NEAR_PLANE) return null
  } else {
    const t = (NEAR_PLANE - a.z) / dz
    if (dz > 0) n0 = Math.max(n0, t)
    else n1 = Math.min(n1, t)
  }
  if (n1 - n0 <= 1e-9) return null

  // 锥内区间（R_safe=Infinity 时不约束）。f(t)<0 为锥内；双锥非凸，
  // A<0 时锥内为两根之外的两条射线，需分别与 cz>0 区间 [n0,n1] 求交后取有效支
  //（cz>0 单叶凸 → 至多一支与 [n0,n1] 相交）。
  if (!Number.isFinite(rSafe)) return [n0, n1]
  const R2 = rSafe * rSafe
  const dx = b.x - a.x, dy = b.y - a.y
  const A = dx * dx + dy * dy - R2 * dz * dz
  const B = 2 * (a.x * dx + a.y * dy - R2 * a.z * dz)
  const C = a.x * a.x + a.y * a.y - R2 * a.z * a.z

  const pick = (c0: number, c1: number): [number, number] | null => {
    const t0 = Math.max(n0, c0), t1 = Math.min(n1, c1)
    return t1 - t0 > 1e-9 ? [t0, t1] : null
  }

  if (A === 0) {
    if (B === 0) return C < 0 ? [n0, n1] : null
    const t = -C / B
    return B > 0 ? pick(0, t) : pick(t, 1)
  }
  const disc = B * B - 4 * A * C
  if (disc <= 0) return A < 0 ? [n0, n1] : null // f 恒<0 全内 / 恒≥0 全外
  const s = Math.sqrt(disc)
  const r1 = (-B - s) / (2 * A)
  const r2 = (-B + s) / (2 * A)
  const lo = Math.min(r1, r2), hi = Math.max(r1, r2)
  if (A > 0) return pick(lo, hi) // 锥内 = 两根之间
  return pick(0, lo) ?? pick(hi, 1) // 锥内 = 两根之外，取与 [n0,n1] 相交支
}

/**
 * 将单个车辆坐标系点投影到相机像素坐标（含畸变，与点云投影同一套模型）
 *
 * @returns 投影点；若点在相机后方（cz ≤ NEAR_PLANE）返回 null
 */
export function projectPointToCamera(
  camera: CameraInfo,
  point: AnnotationPoint,
): PixelPoint | null {
  const R_c = buildRotationMatrix(camera.rotation.yaw, camera.rotation.pitch, camera.rotation.roll)
  const tc = camera.translation

  // vehicle → camera：P_c = R_c^T · (P_v - t_c)
  const dx = point.x - tc.x
  const dy = point.y - tc.y
  const dz = point.z - tc.z
  const cx_ = R_c[0] * dx + R_c[3] * dy + R_c[6] * dz
  const cy_ = R_c[1] * dx + R_c[4] * dy + R_c[7] * dz
  const cz_ = R_c[2] * dx + R_c[5] * dy + R_c[8] * dz

  if (cz_ <= NEAR_PLANE) return null

  const xn = cx_ / cz_
  const yn = cy_ / cz_
  if (Math.hypot(xn, yn) > safeRadiusFor(camera.cameraModel, camera.distortion)) return null

  const isEquidistant = camera.cameraModel.toUpperCase() === 'EQUIDISTANT'
  const dist = camera.distortion
  const d = (isEquidistant ? distortEquidistant : distortPinhole)(xn, yn, dist)

  return {
    u: camera.fx * d.x + camera.cx,
    v: camera.fy * d.y + camera.cy,
  }
}

/**
 * 车辆坐标系点的相机空间深度（cz，米；>0 = 相机前方）
 *
 * 与 projectPointToCamera 同一套坐标变换（R_c^T · (P_v - t_c) 的 z 分量），
 * 供 2D 反选命中多候选深度排序用。
 */
export function cameraSpaceDepth(camera: CameraInfo, point: AnnotationPoint): number {
  const R_c = buildRotationMatrix(camera.rotation.yaw, camera.rotation.pitch, camera.rotation.roll)
  const tc = camera.translation
  const dx = point.x - tc.x
  const dy = point.y - tc.y
  const dz = point.z - tc.z
  return R_c[2] * dx + R_c[5] * dy + R_c[8] * dz
}

/**
 * 将车辆坐标系折线投影到相机，返回若干段像素折线（相机前方裁剪后）
 *
 * 返回数组的每个元素是一段连续可见的像素点序列；不可见（整体在相机后方）
 * 的段被丢弃，可见段按相机前方平面（cz = NEAR_PLANE）插值截断。
 */
export function projectPolylineToCamera(
  camera: CameraInfo,
  points: AnnotationPoint[],
): PixelPoint[][] {
  if (points.length === 0) return []

  const R_c = buildRotationMatrix(camera.rotation.yaw, camera.rotation.pitch, camera.rotation.roll)
  const tc = camera.translation
  const isEquidistant = camera.cameraModel.toUpperCase() === 'EQUIDISTANT'
  const dist = camera.distortion
  const rSafe = safeRadiusFor(camera.cameraModel, dist)

  // 逐个顶点 → 相机坐标（保留 cz 用于前方裁剪）
  const cam: Array<{ x: number; y: number; z: number }> = points.map((p) => {
    const dx = p.x - tc.x
    const dy = p.y - tc.y
    const dz = p.z - tc.z
    return {
      x: R_c[0] * dx + R_c[3] * dy + R_c[6] * dz,
      y: R_c[1] * dx + R_c[4] * dy + R_c[7] * dz,
      z: R_c[2] * dx + R_c[5] * dy + R_c[8] * dz,
    }
  })

  const toPixel = (c: { x: number; y: number; z: number }): PixelPoint => {
    const xn = c.x / c.z
    const yn = c.y / c.z
    const d = (isEquidistant ? distortEquidistant : distortPinhole)(xn, yn, dist)
    return { u: camera.fx * d.x + camera.cx, v: camera.fy * d.y + camera.cy }
  }

  const segments: PixelPoint[][] = []
  let current: PixelPoint[] = []

  const pushPoint = (p: PixelPoint) => {
    current.push(p)
  }
  // 一段结束时提交（至少 2 点才构成线段）
  const flush = () => {
    if (current.length >= 2) segments.push(current)
    current = []
  }

  for (let i = 1; i < cam.length; i++) {
    const a = cam[i - 1]
    const b = cam[i]
    // 有效域区间裁剪：cz>NEAR ∩ r<R_safe（截断点 r 恰=R_safe 或 cz=NEAR，皆安全）
    const iv = clipSegmentToCameraDomain(a, b, rSafe)
    if (!iv) {
      flush()
      continue
    }
    const [t0, t1] = iv
    const pa = t0 <= 0 ? a : {
      x: a.x + (b.x - a.x) * t0,
      y: a.y + (b.y - a.y) * t0,
      z: a.z + (b.z - a.z) * t0,
    }
    const pb = t1 >= 1 ? b : {
      x: a.x + (b.x - a.x) * t1,
      y: a.y + (b.y - a.y) * t1,
      z: a.z + (b.z - a.z) * t1,
    }
    if (current.length === 0) pushPoint(toPixel(pa))
    pushPoint(toPixel(pb))
    if (t1 < 1) flush()
  }

  flush()

  // 2D 裁剪：近平面截断点投影后像素坐标可能极大（畸变发散），
  // 用 Liang-Barsky 把每段折线裁剪到图片边界，防止飞线
  const W = camera.imageWidth
  const H = camera.imageHeight

  // ===== 诊断日志（纯观测，不改变任何投影/裁剪逻辑）=====
  // 采集：畸变降级标志、相机空间深度范围、归一化半径极值、近平面后方顶点数、
  // 裁剪前像素极值（发散/飞线证据）、非有限像素数。供 GT 投影弯曲/变形定位。
  {
    const distLen = dist.length
    const degraded = isEquidistant ? distLen < 4 : distLen < 6
    let czMin = Infinity, czMax = -Infinity, maxR = 0, behind = 0
    for (const c of cam) {
      if (c.z < czMin) czMin = c.z
      if (c.z > czMax) czMax = c.z
      if (c.z > NEAR_PLANE) {
        const r = Math.hypot(c.x / c.z, c.y / c.z)
        if (r > maxR) maxR = r
      } else behind++
    }
    let maxAbsPx = 0, nonFinite = 0, prePts = 0
    for (const seg of segments) for (const p of seg) {
      prePts++
      if (!Number.isFinite(p.u) || !Number.isFinite(p.v)) nonFinite++
      const m = Math.max(Math.abs(p.u), Math.abs(p.v))
      if (m > maxAbsPx) maxAbsPx = m
    }
    console.log('[gt-proj-diag] ' + JSON.stringify({
      cam: camera.id, model: camera.cameraModel, distLen, degraded,
      rSafe: Number.isFinite(rSafe) ? +rSafe.toFixed(3) : null,
      fx: camera.fx, fy: camera.fy, cx: camera.cx, cy: camera.cy, W, H,
      nPts: points.length, czMin: +czMin.toFixed(3), czMax: +czMax.toFixed(3),
      behind, maxR: +maxR.toFixed(3), nearPlane: NEAR_PLANE,
      segsPreClip: segments.length, prePts, maxAbsPx: Math.round(maxAbsPx), nonFinite,
    }))
  }

  return segments
    .map((seg) => clipPolylineToRect(seg, 0, 0, W, H))
    .flat()
}

/**
 * Liang-Barsky 直线裁剪：把 (x0,y0)-(x1,y1) 裁剪到矩形内
 *
 * @returns 裁剪后的端点对；完全在矩形外返回 null
 */
function clipLineToRect(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  xmin: number,
  ymin: number,
  xmax: number,
  ymax: number,
): [[number, number], [number, number]] | null {
  let t0 = 0
  let t1 = 1
  const dx = x1 - x0
  const dy = y1 - y0
  const p = [-dx, dx, -dy, dy]
  const q = [x0 - xmin, xmax - x0, y0 - ymin, ymax - y0]
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null
    } else {
      const r = q[i] / p[i]
      if (p[i] < 0) {
        if (r > t1) return null
        if (r > t0) t0 = r
      } else {
        if (r < t0) return null
        if (r < t1) t1 = r
      }
    }
  }
  return [
    [x0 + t0 * dx, y0 + t0 * dy],
    [x0 + t1 * dx, y0 + t1 * dy],
  ]
}

/** 折线逐段裁剪到矩形（投影后像素段近似直线，逐段裁剪足够） */
function clipPolylineToRect(
  seg: PixelPoint[],
  xmin: number,
  ymin: number,
  xmax: number,
  ymax: number,
): PixelPoint[][] {
  const out: PixelPoint[][] = []
  let current: PixelPoint[] = []
  const flushClip = () => {
    if (current.length >= 2) out.push(current)
    current = []
  }
  for (let i = 1; i < seg.length; i++) {
    const a = seg[i - 1]
    const b = seg[i]
    const clipped = clipLineToRect(a.u, a.v, b.u, b.v, xmin, ymin, xmax, ymax)
    if (!clipped) {
      // 该段完全在画面外：断开当前折线
      flushClip()
      continue
    }
    const [ca, cb] = clipped
    if (current.length === 0 || Math.abs(current[current.length - 1].u - ca[0]) > 0.01 || Math.abs(current[current.length - 1].v - ca[1]) > 0.01) {
      current.push({ u: ca[0], v: ca[1] })
    }
    current.push({ u: cb[0], v: cb[1] })
  }
  flushClip()
  return out
}

/**
 * 由标注草稿生成长方体的 12 条棱边折线（车辆坐标系，供相机投影绘制）
 *
 * 以 (x0, y0) 为中心、hd 为底面朝向（与自车 +x 轴夹角，度）、
 * l 沿朝向、w 垂直、h 向上，底面贴地（z = z0）。
 */
export function draftBoxEdges(d: {
  x0: number | null
  y0: number | null
  z0: number
  l: number
  w: number
  h: number
  hd: number
}): AnnotationPoint[][] {
  if (d.x0 == null || d.y0 == null) return []
  const rad = (d.hd * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const hl = d.l / 2
  const hw = d.w / 2

  // 底面局部坐标 (沿朝向, 垂直) → 车辆系 (x 前, y 左)
  const toV = (a: number, b: number, z: number): AnnotationPoint => ({
    x: d.x0! + a * cos - b * sin,
    y: d.y0! + a * sin + b * cos,
    z,
  })

  const z0 = d.z0
  const z1 = d.z0 + d.h
  // 8 角点：0-3 底面，4-7 顶面
  const p = [
    toV(hl, hw, z0),
    toV(hl, -hw, z0),
    toV(-hl, -hw, z0),
    toV(-hl, hw, z0),
    toV(hl, hw, z1),
    toV(hl, -hw, z1),
    toV(-hl, -hw, z1),
    toV(-hl, hw, z1),
  ]

  // 12 棱边：底面 4 + 顶面 4 + 竖棱 4
  return [
    [p[0], p[1]],
    [p[1], p[2]],
    [p[2], p[3]],
    [p[3], p[0]],
    [p[4], p[5]],
    [p[5], p[6]],
    [p[6], p[7]],
    [p[7], p[4]],
    [p[0], p[4]],
    [p[1], p[5]],
    [p[2], p[6]],
    [p[3], p[7]],
  ]
}

/**
 * 解算漏检盒在当前帧的 2D 姿态（位置 + 朝向）
 *
 * 3D 画布回显与相机投影共用，从结构上杜绝两侧逻辑分叉。
 * 规则：
 *   - 编辑中（isActive）：显示活跃关键帧对应的盒子，不做帧插值——
 *     「止」激活且止坐标已摆放 → x1/y1 + hdEnd??hd；否则回退起坐标 + 起朝向
 *   - 区间非编辑：止已摆放 → 位置在起/止间线性插值 + 朝向最短角插值；
 *     止未摆放 → 停在起姿态
 *   - 单帧 / 其余 → 起姿态
 *
 * x0/y0 为 null 时按 ?? 0 兜底返回（是否跳过渲染由调用方决定：
 * 投影侧 x0==null 直接 skip；画布侧保持原有原点回显行为）。
 */
export function resolveMissBoxPose(
  d: {
    x0: number | null
    y0: number | null
    x1: number | null
    y1: number | null
    f0: number
    f1: number | null
    single: boolean
    hd: number
    hdEnd?: number
  },
  opts: {
    /** 是否为当前编辑中的草稿（active） */
    isActive: boolean
    /** 编辑中的活跃关键帧 */
    activeKf: 'start' | 'end'
    /** 当前展示帧（1-based，与草稿帧号一致） */
    displayFrame: number
  },
): { x: number; y: number; hdDeg: number } {
  // 编辑中：按活跃关键帧显示对应盒子（止未摆放回退起坐标）
  if (opts.isActive) {
    const useEnd = opts.activeKf === 'end' && d.x1 != null && d.y1 != null
    return {
      x: useEnd ? d.x1! : (d.x0 ?? 0),
      y: useEnd ? d.y1! : (d.y0 ?? 0),
      hdDeg: useEnd ? (d.hdEnd ?? d.hd) : d.hd,
    }
  }
  // 区间非编辑：止已摆放 → 按当前帧插值
  if (!d.single && d.x1 != null && d.y1 != null && d.f1 != null && d.f1 > d.f0) {
    const t = Math.min(1, Math.max(0, (opts.displayFrame - d.f0) / (d.f1 - d.f0)))
    // 朝向最短角插值（差值规整到 (-180, 180]，避免 350°→10° 绕远路）
    const hdEndDeg = d.hdEnd ?? d.hd
    let diff = hdEndDeg - d.hd
    diff = ((diff + 180) % 360 + 360) % 360 - 180
    return {
      x: (d.x0 ?? 0) + (d.x1 - (d.x0 ?? 0)) * t,
      y: (d.y0 ?? 0) + (d.y1 - (d.y0 ?? 0)) * t,
      hdDeg: d.hd + diff * t,
    }
  }
  // 单帧 / 止未摆放 → 起姿态
  return { x: d.x0 ?? 0, y: d.y0 ?? 0, hdDeg: d.hd }
}
