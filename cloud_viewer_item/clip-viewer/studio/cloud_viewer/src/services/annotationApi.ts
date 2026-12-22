/**
 * 标注数据服务
 *
 * 标注草稿/结果的持久化 CRUD。
 * 当前为本地存储实现（localStorage），后续对接接口时替换实现。
 *
 * @module services/annotationApi
 */

import type { AnnotationDraft } from '../types/annotation'
import type { DataSource } from '../types'

/** localStorage key 前缀 */
const STORAGE_KEY = 'clip-viewer:annotations'

/** 获取存储 key（按数据源隔离） */
function storageKey(source: DataSource | null): string {
  if (!source) return STORAGE_KEY
  if (source.kind === 'clip') {
    return `${STORAGE_KEY}:${source.clipRoot}:${source.version}`
  }
  return `${STORAGE_KEY}:label`
}

/**
 * 加载标注草稿/结果列表
 *
 * 当前从 localStorage 读取。后续对接接口时改为：
 *   GET /api/v2/annotations?source=...
 */
export async function loadDrafts(source: DataSource | null): Promise<AnnotationDraft[]> {
  // TODO: 对接真实接口
  try {
    const raw = localStorage.getItem(storageKey(source))
    return raw ? (JSON.parse(raw) as AnnotationDraft[]) : []
  } catch {
    return []
  }
}

/**
 * 保存标注草稿/结果列表
 *
 * 当前写入 localStorage。后续对接接口时改为：
 *   POST /api/v2/annotations (批量保存)
 */
export async function saveDrafts(
  source: DataSource | null,
  drafts: AnnotationDraft[],
): Promise<void> {
  // TODO: 对接真实接口
  try {
    localStorage.setItem(storageKey(source), JSON.stringify(drafts))
  } catch {
    // 存储满或不可用时静默失败
  }
}
