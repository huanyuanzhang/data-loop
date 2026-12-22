/**
 * 障碍物 sub_type 映射与类型标签纹理
 *
 * <p>em-v2 数据中 {@code sub_type} 为数值编码，本模块维护
 * 「编码 → 文本」映射表与画布标签纹理（每障碍物独立创建，随障碍物 Group 释放）。
 *
 * <h3>标签视觉（对齐 lichtblick Legend 的深色玻璃拟态风格）</h3>
 * <ul>
 *   <li>深色半透明圆角矩形底（小圆角）+ 左侧彩色小圆点（垂直居中）+ 右侧上下两行文字：
 *       上行 id（主视觉：大字号/中字重/亮青色），下行「1-car」（次级：小字号/常规字重/亮白色）</li>
 *   <li>圆点颜色复用 {@link getObstacleColor}，与障碍物盒子同色成组</li>
 * </ul>
 *
 * <h3>纹理生命周期</h3>
 * <p>标签文字含障碍物 id，每个障碍物各不相同，无法跨障碍物共享纹理；
 * 因此不做全局缓存，纹理由调用方（EmObstaclesLayer）随障碍物 Group 创建/释放。
 *
 * @module QuickAnnotateView/layers/instances/obstacleSubTypes
 */

import * as THREE from 'three'
import { getObstacleColor } from './obstacleColors'

/** 子类型定义（权威类型表条目）：英文名 + 中文名 + 默认尺寸 [长, 宽, 高]（无尺寸 = 不联动覆盖） */
export interface SubTypeDef {
  /** 英文名（写入草稿 type / 归档 class_name） */
  name: string
  /** 中文名（仅数据结构内展示用，下拉框不显示） */
  cn: string
  /** 默认尺寸 [长, 宽, 高]（米）；缺失 = 该类型无尺寸联动 */
  dim?: [number, number, number]
}

/**
 * sub_type 权威类型表（业务方提供的完整清单，23 项）。
 *
 * <p>同时承载「编码 → 名称/中文名/默认尺寸」三类属性：
 * 漏检新建/切类型/重拖的尺寸联动统一查本表（{@link getSubTypeDim}），
 * 无 dim 的类型（8/18/20/21/22）不参与尺寸覆盖。
 */
export const SUB_TYPE_DEFS: Record<number, SubTypeDef> = {
  1: { name: 'car', cn: '小汽车', dim: [4.5, 1.8, 1.6] },
  2: { name: 'light_truck', cn: '轻卡', dim: [6.12, 2.31, 2.48] },
  3: { name: 'tow_truck', cn: '拖车', dim: [11.31, 2.78, 2.54] },
  4: { name: 'trailer', cn: '挂车头', dim: [2.62, 2.61, 3.59] },
  5: { name: 'freight_hauler', cn: '货运挂车', dim: [12.87, 2.8, 3.59] },
  6: { name: 'engineering_truck', cn: '工程车', dim: [8.98, 2.73, 3.56] },
  7: { name: 'bus', cn: '大巴车', dim: [9, 2.67, 3.36] },
  8: { name: 'fire_engine', cn: '消防车' },
  9: { name: 'motorcycle', cn: '摩托车', dim: [1.7, 0.72, 1.45] },
  10: { name: 'tricycle', cn: '三轮车', dim: [2.98, 1.29, 1.6] },
  11: { name: 'traffic_cone', cn: '雪糕桶', dim: [0.4, 0.4, 0.9] },
  12: { name: 'water_barrier', cn: '水马', dim: [0.4, 0.4, 0.9] },
  13: { name: 'crash_barrel', cn: '防撞桶', dim: [0.4, 0.4, 0.9] },
  14: { name: 'stone_bollard', cn: '石墩', dim: [0.4, 0.4, 0.9] },
  15: { name: 'lane_divider_post', cn: '变道杆', dim: [0.4, 0.4, 0.9] },
  16: { name: 'other_cone', cn: '其他锥桶', dim: [0.4, 0.4, 0.9] },
  17: { name: 'sign', cn: '指示牌', dim: [0.53, 0.21, 0.15] },
  18: { name: 'warning_triangle', cn: '三角指示牌' },
  19: { name: 'pedestrian', cn: '行人', dim: [0.65, 0.7, 1.7] },
  20: { name: 'cart', cn: '手推车' },
  21: { name: 'large_animal', cn: '大型动物' },
  22: { name: 'small_animal', cn: '小型动物' },
  23: { name: 'nonstandard_vehicle', cn: '非标准车辆', dim: [4.81, 2.05, 2.42] },
}

/**
 * sub_type → 文本映射（由 {@link SUB_TYPE_DEFS} 派生，签名取值与旧表一致）。
 * 未收录的编码（如 24+）由 {@link getSubTypeLabel} 兜底显示原始数字。
 */
export const SUB_TYPE_LABELS: Record<number, string> = Object.fromEntries(
  Object.entries(SUB_TYPE_DEFS).map(([code, def]) => [Number(code), def.name]),
)

/**
 * sub_type → 默认尺寸 [长, 宽, 高]；无尺寸类型 / 空值 → null（调用方保持现有尺寸）。
 */
export function getSubTypeDim(subType: number | null | undefined): [number, number, number] | null {
  if (subType == null) return null
  return SUB_TYPE_DEFS[subType]?.dim ?? null
}

/**
 * 类型名 → sub_type 编码（大小写不敏感；未收录 → null）。
 * 供旧数据反查（如 'NONSTANDARD_VEHICLE' → 23、'car' → 1）。
 */
export function subTypeCodeByName(name: string): number | null {
  const lower = name.toLowerCase()
  for (const [code, def] of Object.entries(SUB_TYPE_DEFS)) {
    if (def.name.toLowerCase() === lower) return Number(code)
  }
  return null
}

/**
 * sub_type → 展示文本「{code}-{name}」（如 "1-car"）。
 * 未收录的编码兜底显示原始数字，保证任何数据都不崩溃。
 */
export function getSubTypeLabel(subType: number): string {
  const name = SUB_TYPE_LABELS[subType]
  return name ? `${subType}-${name}` : `${subType}`
}

// ── 标签纹理工厂（每障碍物独立创建，不做全局缓存，调用方负责释放） ──────────

/** 纹理画布高度（px）：上下两行文本（id + 类型），紧凑布局（上下留白约 10px） */
const CANVAS_H = 76
/** id 字号（px，主视觉；固定字号：画布按文本实测宽度动态定宽，长文本不缩字号） */
const ID_FONT_SIZE = 26
/** 类型文本字号（px，次级） */
const TYPE_FONT_SIZE = 18
/** 字体栈 */
const FONT_STACK = "-apple-system, 'Segoe UI', sans-serif"
/** 背景底色（对齐 lichtblick Legend root：rgba(28,28,32,0.82)） */
const LABEL_BG = 'rgba(28, 28, 32, 0.82)'
/** 边框圆角半径（px）：轻微倒角，轮廓主体保持矩形 */
const LABEL_RADIUS = 12
/** id 文字颜色（亮青色：深色背景下醒目，且不与漏检金黄/误检橙标签撞色） */
const ID_COLOR = '#45d8e8'
/** 类型文本颜色（亮白色，保证重要信息清晰可读） */
const TYPE_COLOR = 'rgba(255, 255, 255, 0.92)'
/** 圆点半径（画布像素） */
const DOT_RADIUS = 9
/** 背景左右内边距（px） */
const PADDING = 14
/** 圆点区宽度：圆点直径 + 圆点与文字的间距（px） */
const DOT_AREA = DOT_RADIUS * 2 + 12
/** 文字右侧收尾留白（px） */
const TEXT_TAIL = 8
/** id 行垂直中心 Y（px）：两行文本整体相对画布垂直居中 */
const ID_CENTER_Y = 23
/** 类型文本行垂直中心 Y（px） */
const TYPE_CENTER_Y = 56

/** hex 颜色 → 'rgb(r,g,b)' CSS 字符串 */
function hexToCss(hex: number): string {
  const r = (hex >> 16) & 0xff
  const g = (hex >> 8) & 0xff
  const b = hex & 0xff
  return `rgb(${r}, ${g}, ${b})`
}

/**
 * 获取类型标签纹理（每障碍物独立创建，调用方负责释放）。
 *
 * <p>绘制内容：深色圆角矩形 + 左侧彩色圆点（垂直居中）+ 右侧上下两行文字
 * （上行 id 主视觉，下行「1-car」次级）。
 * 画布按两行文本中较宽者的实测宽度动态定宽：字号固定不压缩，长短文本清晰度一致。
 */
export function getTypeLabelTexture(id: number, type: number, subType: number): THREE.Texture {
  const idText = String(id)
  const typeText = getSubTypeLabel(subType)
  const idFont = `500 ${ID_FONT_SIZE}px ${FONT_STACK}`
  const typeFont = `400 ${TYPE_FONT_SIZE}px ${FONT_STACK}`

  // 画布按两行文本中较宽者的实测宽度动态定宽（长文本如 '6-engineering_truck' 不被压缩字号）
  const measureCtx = document.createElement('canvas').getContext('2d')!
  measureCtx.font = idFont
  const idWidth = Math.ceil(measureCtx.measureText(idText).width)
  measureCtx.font = typeFont
  const typeWidth = Math.ceil(measureCtx.measureText(typeText).width)
  const canvasW = PADDING + DOT_AREA + Math.max(idWidth, typeWidth) + TEXT_TAIL

  const canvas = document.createElement('canvas')
  canvas.width = canvasW
  canvas.height = CANVAS_H
  const ctx = canvas.getContext('2d')!

  // 圆角矩形背景：标准四角路径（顶边 → 右上弧 → 右边 → 右下弧 → 底边 → 左下弧 → 左边 → 左上弧）。
  // 注：旧的两条半圆弧画法仅在半径=高度/2（胶囊）时成立，小圆角会导致右下缺失/底边斜切。
  // 极窄文本时宽度可能小于 2 倍圆角，半径取小值兜底。
  ctx.fillStyle = LABEL_BG
  const rx = Math.min(LABEL_RADIUS, canvasW / 2)
  ctx.beginPath()
  ctx.moveTo(rx, 0)
  ctx.lineTo(canvasW - rx, 0)
  ctx.arc(canvasW - rx, rx, rx, -Math.PI / 2, 0)
  ctx.lineTo(canvasW, CANVAS_H - rx)
  ctx.arc(canvasW - rx, CANVAS_H - rx, rx, 0, Math.PI / 2)
  ctx.lineTo(rx, CANVAS_H)
  ctx.arc(rx, CANVAS_H - rx, rx, Math.PI / 2, Math.PI)
  ctx.lineTo(0, rx)
  ctx.arc(rx, rx, rx, Math.PI, (3 * Math.PI) / 2)
  ctx.closePath()
  ctx.fill()
  // 细描边提升精致度（对齐 lichtblick Legend border rgba(255,255,255,0.08)）
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
  ctx.lineWidth = 2
  ctx.stroke()

  // 彩色圆点（与障碍物盒子同色，垂直居中于两行文本整体）
  const color = getObstacleColor(type, subType)
  ctx.fillStyle = hexToCss(color)
  ctx.beginPath()
  ctx.arc(PADDING + DOT_RADIUS, CANVAS_H / 2, DOT_RADIUS, 0, Math.PI * 2)
  ctx.fill()

  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  // 上行 id（主视觉：大字号/中字重/亮青色）
  ctx.font = idFont
  ctx.fillStyle = ID_COLOR
  ctx.fillText(idText, PADDING + DOT_AREA, ID_CENTER_Y)
  // 下行类型文本（次级：小字号/常规字重/亮白色）
  ctx.font = typeFont
  ctx.fillStyle = TYPE_COLOR
  ctx.fillText(typeText, PADDING + DOT_AREA, TYPE_CENTER_Y)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

/**
 * 获取类型标签材质（每障碍物独立创建，调用方负责释放）。
 *
 * <p>depthTest=false：标签始终可见不被盒子/网格遮挡（对齐车道线渲染策略）。
 */
export function getTypeLabelMaterial(id: number, type: number, subType: number): THREE.SpriteMaterial {
  return new THREE.SpriteMaterial({
    map: getTypeLabelTexture(id, type, subType),
    transparent: true,
    depthTest: false,
    depthWrite: false,
  })
}

/**
 * 获取标签纹理的宽高比（画布按文本动态定宽，各类型宽高比不同）。
 *
 * <p>供 Layer 计算 Sprite scale：固定世界高度 × 宽高比 = 世界宽度，保证不变形。
 */
export function getTypeLabelAspect(material: THREE.SpriteMaterial): number {
  const img = material.map?.image as HTMLCanvasElement | undefined
  return img ? img.width / img.height : 1
}
