/**
 * gtColors —— GT 类别色表（设计 §5 / M2-9，全视图统一事实源）
 *
 * <p>3D 框（GtBoxLayer）、左栏对象列表（GtObjectList）、属性卡（GtPropertyCard）、
 * 后续 2D 投影框（M4）共用本表，保证同一对象跨视图颜色一致。
 * 深色底区分度优先：car 蓝 / trailer 琥珀 / freight_hauler 红 / light_truck 绿。
 *
 * <p>未知类别（sanitize 保留原值不丢弃）：按类名 FNV-1a 哈希分配鲜艳色
 * （同名同色，跨帧/跨视图稳定）；不用灰/白等淡色，避免深色底上难辨认。
 * 类别名各视图直显原始标注值（不做中文翻译）。
 *
 * @module pages/GtAnnotationPage/gt/gtColors
 */

import type { GtClassName } from './gtTypes'

/** 类别色表（设计 §5） */
export const GT_CLASS_COLOR: Record<GtClassName, string> = {
  car: '#4da3ff',
  trailer: '#ffb020',
  freight_hauler: '#ff6b6b',
  light_truck: '#3ddc97',
}

/** 未知类别鲜艳色板（紫/青/品红/黄，与已知四色及彼此明显区分） */
const UNKNOWN_PALETTE = ['#c77dff', '#22d3ee', '#ff5da2', '#ffe14d'] as const

/** FNV-1a 字符串哈希（确定性：同类名 → 同色板索引） */
function hashClassName(name: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** 类别色（已知 → 色表；未知 → 类名哈希鲜艳色） */
export function gtClassColor(className: string): string {
  return (
    GT_CLASS_COLOR[className as GtClassName] ??
    UNKNOWN_PALETTE[hashClassName(className) % UNKNOWN_PALETTE.length]
  )
}

/** 自车区域色板（8 色，深色底区分度优先；新建组按序取色） */
export const REGION_PALETTE = [
  '#22d3ee',
  '#a78bfa',
  '#f472b6',
  '#fbbf24',
  '#34d399',
  '#fb7185',
  '#60a5fa',
  '#f97316',
] as const