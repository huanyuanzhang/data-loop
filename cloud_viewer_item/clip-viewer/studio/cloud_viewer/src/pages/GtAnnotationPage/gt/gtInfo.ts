/**
 * gtInfo —— 选中 GT 实体属性面板数据源（按 payload.kind 分发，单一事实源 selectedId）
 *
 * <p>objects3d：沿用 filterGtAttributes 结构化过滤（剔除几何/2D/版本噪声）+ gtClassColor；
 * lane2d / avm2d：全量平铺 flattenRaw，仅隐藏坐标串（points*，几何非属性）与空值占位
 * （null/空对象/空数组/空串），不做字段映射/翻译。
 *
 * <p>raw 恒为「原始完整对象」（含几何/坐标），供面板复制按钮导出原始全部属性；
 * 显示 rows 与复制 raw 解耦（显示去坐标、复制含坐标）。
 *
 * @module pages/GtAnnotationPage/gt/gtInfo
 */

import { gtClassColor } from './gtColors'
import { filterGtAttributes, flattenRaw } from './gtFlattenRaw'
import type { GtFramePayload } from './gtPluginRegistry'
import { avmColor } from './plugins/avmPlugin'
import { laneLineColor } from './plugins/lanePlugin'

/** 属性面板渲染数据（head 标题/色点 + 键值行 + 供复制的原始 raw） */
export interface GtInfo {
  title: string
  color: string
  rows: Array<[string, string]>
  /** 原始完整 raw（含几何/坐标），复制按钮导出用 */
  raw: Record<string, unknown>
}

/** 坐标串键前缀（points / points[0][0]…）：显示时隐藏，复制时保留 */
const GEOMETRY_KEY_PREFIX = 'points'
/** 空值占位（flattenRaw 对 null/空对象/空数组/空串的直显值）：显示时不列 */
const EMPTY_PLACEHOLDERS = new Set(['null', 'undefined', '{}', '[]', ''])

/** 全量平铺但隐藏坐标串与空值占位（lane/avm 显示用） */
function fullRowsNoGeometry(raw: Record<string, unknown>): Array<[string, string]> {
  const out: Array<[string, string]> = []
  flattenRaw(raw, '', out)
  return out.filter(
    ([key, value]) => !key.startsWith(GEOMETRY_KEY_PREFIX) && !EMPTY_PLACEHOLDERS.has(value),
  )
}

/**
 * 按当前 payload + selectedId 产出属性面板数据；无选中 / kind 不支持 / id 不命中 → null。
 * objects3d 分支与既有 GtViewOverlay 逻辑逐字一致（零回归）。
 */
export function buildGtInfo(
  payload: GtFramePayload,
  selectedId: string | null,
): GtInfo | null {
  if (!selectedId) return null
  if (payload.kind === 'objects3d') {
    const obj = payload.objects.find((o) => o.tracking_info.id === selectedId)
    if (!obj) return null
    return {
      title: `${obj.tracking_info.id} ${obj.class_name}`,
      color: gtClassColor(obj.class_name),
      rows: filterGtAttributes(obj.raw),
      raw: obj.raw,
    }
  }
  if (payload.kind === 'lane2d') {
    const ln = payload.lines.find((l) => l.id === selectedId)
    if (!ln) return null
    const raw = ln.raw ?? {}
    return {
      title: `${ln.id} ${ln.cls}`,
      color: laneLineColor(ln.category, ln.color),
      rows: fullRowsNoGeometry(raw),
      raw,
    }
  }
  if (payload.kind === 'avm2d') {
    const shape = payload.shapes.find((s) => s.id === selectedId)
    if (!shape) return null
    const raw = shape.raw ?? {}
    return {
      title: `${shape.id} ${shape.label}`,
      color: avmColor(shape.label),
      rows: fullRowsNoGeometry(raw),
      raw,
    }
  }
  return null
}
