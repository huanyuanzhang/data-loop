/**
 * gtRegionStorage —— GT 自车区域配置全局持久化（localStorage）
 *
 * <p>全局一份（不按 clip 隔离）：切 clip / 切标注版本不丢配置。
 * key 无 clip 后缀，范式同 annotationApi（try/catch 静默降级）。
 *
 * <p>读取经 {@link sanitizePersisted} 边界校验：version 必须为 1；
 * 矩形四值 0–1000 且前+后>0、左+右>0；圆半径 (0,1000]；非法组丢弃；上限 20 组。
 * 任何异常（无 localStorage / JSON 损坏 / schema 不符）回退空配置。
 *
 * @module services/gtRegionStorage
 */

import type { RegionGeometry, RegionGroup } from '../pages/GtAnnotationPage/gt/gtTypes'

/** localStorage key（全局，无 clip 后缀） */
const STORAGE_KEY = 'clip-viewer:gt-regions'
/** 组数上限 */
const MAX_GROUPS = 20
/** 距离上限（米） */
const MAX_DIST = 1000
/** 名称长度上限 */
const MAX_NAME = 20

/** 持久化形态 */
export interface PersistedRegions {
  version: 1
  showRegions: boolean
  groups: RegionGroup[]
}

/** 空配置回退（每次新建，避免共享可变数组） */
function fallback(): PersistedRegions {
  return { version: 1, showRegions: true, groups: [] }
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

/** 校验几何（矩形四值有限 0–1000 且两向和>0；圆半径 (0,1000]） */
function sanitizeGeometry(raw: unknown): RegionGeometry | null {
  if (raw === null || typeof raw !== 'object') return null
  const g = raw as Record<string, unknown>
  if (g.shape === 'circle') {
    const r = g.radius
    if (!isFiniteNum(r) || r <= 0 || r > MAX_DIST) return null
    return { shape: 'circle', radius: r }
  }
  if (g.shape === 'rect') {
    const { front, back, left, right } = g as Record<string, unknown>
    if (
      !isFiniteNum(front) ||
      !isFiniteNum(back) ||
      !isFiniteNum(left) ||
      !isFiniteNum(right)
    ) {
      return null
    }
    if (
      front < 0 || front > MAX_DIST ||
      back < 0 || back > MAX_DIST ||
      left < 0 || left > MAX_DIST ||
      right < 0 || right > MAX_DIST
    ) {
      return null
    }
    if (front + back <= 0 || left + right <= 0) return null
    return { shape: 'rect', front, back, left, right }
  }
  return null
}

/** 校验单组（id 非空字符串 + 几何合法；name/color/visible 容错默认） */
function sanitizeGroup(raw: unknown): RegionGroup | null {
  if (raw === null || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.id !== 'string' || o.id.length === 0) return null
  const geometry = sanitizeGeometry(o.geometry)
  if (!geometry) return null
  return {
    id: o.id,
    name: typeof o.name === 'string' ? o.name.slice(0, MAX_NAME) : '',
    color: typeof o.color === 'string' && o.color.length > 0 ? o.color : '#22d3ee',
    visible: typeof o.visible === 'boolean' ? o.visible : true,
    geometry,
  }
}

/**
 * 纯函数边界校验（供单测）：unknown → 合法 PersistedRegions。
 * version≠1 / 根非对象 → 空配置；非法组丢弃；截断至 20 组。
 */
export function sanitizePersisted(raw: unknown): PersistedRegions {
  if (raw === null || typeof raw !== 'object') return fallback()
  const o = raw as Record<string, unknown>
  if (o.version !== 1) return fallback()
  const groups = Array.isArray(o.groups)
    ? o.groups
        .map(sanitizeGroup)
        .filter((g): g is RegionGroup => g !== null)
        .slice(0, MAX_GROUPS)
    : []
  return {
    version: 1,
    showRegions: typeof o.showRegions === 'boolean' ? o.showRegions : true,
    groups,
  }
}

/** 读取全局区域配置（异常 / 缺失 → 空配置） */
export function loadRegions(): PersistedRegions {
  try {
    if (typeof localStorage === 'undefined') return fallback()
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return fallback()
    return sanitizePersisted(JSON.parse(raw))
  } catch {
    return fallback()
  }
}

/** 写入全局区域配置（成功 true；存储满 / 不可用 false） */
export function saveRegions(state: PersistedRegions): boolean {
  try {
    if (typeof localStorage === 'undefined') return false
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    return true
  } catch {
    return false
  }
}