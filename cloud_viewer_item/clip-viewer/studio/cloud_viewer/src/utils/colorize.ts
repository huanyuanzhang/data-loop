/**
 * 点云着色模块（独立于投影逻辑）
 *
 * 设计目标：
 *   - 投影只管坐标变换，着色集中在本模块
 *   - 新增着色模式只需：
 *       1. 在 PointColorMode 加一个值
 *       2. 在 COLOR_MODE_OPTIONS 加一个选项
 *       3. 在 colorizePoint 加一个分支
 *
 * 色表选择：
 *   - depth:     近红 → 黄 → 远蓝（深度感）
 *   - height:    低绿 → 黄 → 高红（与 3D 引擎高度 LUT 一致）
 *   - intensity: 蓝 → 青 → 绿 → 黄 → 红（JET 彩虹，强度对比鲜明）
 *   - rgb:       直接用 PCD 自带 rgb（真实色彩）
 *   - white:     纯白（无渐变）
 *
 * @module utils/colorize
 */

import { ColorModeEnum } from '../engine/types'

/** 着色模式枚举 */
export type PointColorMode = 'depth' | 'height' | 'intensity' | 'rgb' | 'white'

/**
 * 将 3D 引擎着色模式映射为投影着色模式
 *
 * 投影配色跟随点云模块的用户选择（单一事实源）：
 *   - HEIGHT → 高度着色
 *   - INTENSITY → 强度着色
 *   - WHITE → 纯白
 *   - 其余模式（PURE/RGB/VELOCITY）投影无对应实现，兜底高度着色
 */
export function mapEngineColorMode(mode: ColorModeEnum): PointColorMode {
  if (mode === ColorModeEnum.INTENSITY) return 'intensity'
  if (mode === ColorModeEnum.WHITE) return 'white'
  return 'height'
}

/** 下拉框选项常量（供 OperationPanel 复用） */
export const COLOR_MODE_OPTIONS: ReadonlyArray<{
  id: PointColorMode
  label: string
}> = [
  { id: 'depth', label: '深度着色' },
  { id: 'intensity', label: '强度着色' },
  { id: 'height', label: '高度着色' },
  { id: 'rgb', label: 'RGB 真彩' },
]

/** 单点的数据输入（投影阶段已统计好的值） */
export interface PointColorInput {
  depth: number
  height: number
  intensity: number
  rgb: [number, number, number] | null
}

/** 范围统计结果（投影第一阶段产出） */
export interface ColorStats {
  depthRange: [number, number]
  heightRange: [number, number]
  intensityRange: [number, number]
}

/**
 * 线性映射 value（∈ [inMin, inMax]）到 [0, 1]
 * 越界值 clamp 到 [0, 1]
 */
function normalize(value: number, inMin: number, inMax: number): number {
  if (inMax <= inMin) return 0.5
  const t = (value - inMin) / (inMax - inMin)
  return t < 0 ? 0 : t > 1 ? 1 : t
}

/**
 * 深度色表：近红 → 黄 → 远蓝（直写 out[o..o+2]，零每点分配）
 */
function writeDepthColor(t: number, out: Float32Array, o: number): void {
  if (t < 0.5) {
    const k = t * 2
    out[o] = 255
    out[o + 1] = Math.round(60 + 160 * k)
    out[o + 2] = 60
  } else {
    const k = (t - 0.5) * 2
    out[o] = Math.round(255 - 195 * k)
    out[o + 1] = Math.round(220 - 100 * k)
    out[o + 2] = Math.round(60 + 195 * k)
  }
}

/**
 * 高度色表：低绿 → 黄 → 高红（与 3D 引擎高度 LUT 一致；直写，零每点分配）
 */
function writeHeightColor(t: number, out: Float32Array, o: number): void {
  if (t < 0.5) {
    // 绿 (0,255,0) → 黄 (255,255,0)
    const k = t * 2
    out[o] = Math.round(255 * k)
    out[o + 1] = 255
    out[o + 2] = 0
  } else {
    // 黄 (255,255,0) → 红 (255,0,0)
    const k = (t - 0.5) * 2
    out[o] = 255
    out[o + 1] = Math.round(255 - 255 * k)
    out[o + 2] = 0
  }
}

/**
 * 强度色表：JET 彩虹（蓝 → 青 → 绿 → 黄 → 红；直写，零每点分配）
 */
function writeIntensityColor(t: number, out: Float32Array, o: number): void {
  // JET 5 段插值
  if (t < 0.25) {
    const k = t * 4
    out[o] = 0
    out[o + 1] = Math.round(k * 255)
    out[o + 2] = 255
  } else if (t < 0.5) {
    const k = (t - 0.25) * 4
    out[o] = 0
    out[o + 1] = 255
    out[o + 2] = Math.round(255 - k * 255)
  } else if (t < 0.75) {
    const k = (t - 0.5) * 4
    out[o] = Math.round(k * 255)
    out[o + 1] = 255
    out[o + 2] = 0
  } else {
    const k = (t - 0.75) * 4
    out[o] = 255
    out[o + 1] = Math.round(255 - k * 255)
    out[o + 2] = 0
  }
}

/**
 * 单点着色直写入口（热路径，零每点分配）
 *
 * 颜色分量以原始值 + hasRgb 传入，避免构造 [r,g,b] 数组与 point 对象。
 * 色表公式与逐像素输出和原数组版本完全一致（不引入 LUT 量化误差）。
 *
 * @param mode 着色模式
 * @param depth/height/intensity 单点标量
 * @param r/g/b PCD 原始 rgb 分量（hasRgb=false 时忽略）
 * @param hasRgb 是否具备 rgb
 * @param stats 范围统计
 * @param out 输出缓冲
 * @param o 输出起始下标（写 out[o..o+2]）
 */
export function writeColorInto(
  mode: PointColorMode,
  depth: number,
  height: number,
  intensity: number,
  r: number,
  g: number,
  b: number,
  hasRgb: boolean,
  stats: ColorStats,
  out: Float32Array,
  o: number,
): void {
  switch (mode) {
    case 'depth':
      writeDepthColor(normalize(depth, stats.depthRange[0], stats.depthRange[1]), out, o)
      return
    case 'height':
      writeHeightColor(normalize(height, stats.heightRange[0], stats.heightRange[1]), out, o)
      return
    case 'intensity':
      writeIntensityColor(
        normalize(intensity, stats.intensityRange[0], stats.intensityRange[1]),
        out,
        o,
      )
      return
    case 'white':
      out[o] = 255
      out[o + 1] = 255
      out[o + 2] = 255
      return
    case 'rgb':
      // PCD 无 rgb 时降级到深度着色
      if (!hasRgb) {
        writeDepthColor(normalize(depth, stats.depthRange[0], stats.depthRange[1]), out, o)
        return
      }
      out[o] = r
      out[o + 1] = g
      out[o + 2] = b
      return
    default:
      writeDepthColor(normalize(depth, stats.depthRange[0], stats.depthRange[1]), out, o)
  }
}

/**
 * 单点着色兼容入口（返回数组，供非热路径/测试）
 *
 * 数学与 writeColorInto 完全一致；热路径请用 writeColorInto 避免每点分配。
 */
export function colorizePoint(
  mode: PointColorMode,
  point: PointColorInput,
  stats: ColorStats,
): [number, number, number] {
  const out = new Float32Array(3)
  const rgb = point.rgb
  writeColorInto(
    mode,
    point.depth,
    point.height,
    point.intensity,
    rgb ? rgb[0] : 0,
    rgb ? rgb[1] : 0,
    rgb ? rgb[2] : 0,
    !!rgb,
    stats,
    out,
    0,
  )
  return [out[0], out[1], out[2]]
}
