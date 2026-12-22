import * as THREE from 'three'
import { Lut } from 'three/examples/jsm/math/Lut.js'

// 从 Xtreme1 pc-render/utils 抽出，仅保留 PointsMaterial 所需部分

const colorKeyCode = 'PointColor'
const lut = new Lut()

/** 默认主题色：绿 → 黄 → 红（高度渐变） */
export function getThemeColor(): number[] {
  // 注意：Lut.addColorMap 要求颜色值为十六进制数字，不能是字符串
  // color.setHex(number) 不支持字符串，传字符串会静默失败导致颜色为黑
  return [0x00ff00, 0xffff00, 0xff0000]
}

/** 生成 64 级颜色查找表，传给 shader 的 colorTable uniform */
export function getColorTable(count = 64): THREE.Color[] {
  const colors = getThemeColor()
  const len = colors.length - 1
  const lookupTable = colors.map((color, index) => {
    return [index / len, color]
  })
  lut.addColorMap(colorKeyCode, lookupTable as any)
  lut.setColorMap(colorKeyCode, count)
  return lut.lut.slice(0, count)
}

/**
 * JET 彩虹色表单点采样（蓝 → 青 → 绿 → 黄 → 红）
 * 与 utils/colorize.ts 的强度着色分段公式保持一致，t ∈ [0, 1]
 */
function jetColor(t: number): [number, number, number] {
  if (t < 0.25) {
    const k = t / 0.25
    return [0, Math.round(k * 255), 255]
  } else if (t < 0.5) {
    const k = (t - 0.25) / 0.25
    return [0, 255, Math.round(255 - k * 255)]
  } else if (t < 0.75) {
    const k = (t - 0.5) / 0.25
    return [Math.round(k * 255), 255, 0]
  } else {
    const k = (t - 0.75) / 0.25
    return [255, Math.round(255 - k * 255), 0]
  }
}

/**
 * 生成 N 级 JET 彩虹查找表（用于强度着色 intensityTable uniform）
 * 不依赖 Lut，直接线性采样，保证与投影融合的强度色视觉一致
 */
export function getJetColorTable(count = 64): THREE.Color[] {
  const table: THREE.Color[] = []
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : i / (count - 1)
    const [r, g, b] = jetColor(t)
    table.push(new THREE.Color(r / 255, g / 255, b / 255))
  }
  return table
}
