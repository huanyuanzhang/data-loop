/**
 * Clip v2 数据源工厂
 *
 * 根据根路径判断使用本地 / BOS 数据源，并缓存单例。
 * 本地走 LocalClipSource（P1），BOS 走 BosClipSource（P2）。
 *
 * @module clip/createClipSource
 */

import type { ClipSource } from './types.js'
import { LocalClipSource } from './LocalClipSource.js'
import { BosClipSource } from './BosClipSource.js'

/** 判断是否为 BOS 路径（bos:// 或 bos:/） */
export function isBosPath(path: string): boolean {
  return /^bos:\/\/?/.test(path.trim())
}

/** 数据源工厂类型（供依赖注入使用） */
export type ClipSourceFactory = (clipRoot: string) => ClipSource

/** 本地数据源单例（实例级缓存跨请求共享） */
let localSource: LocalClipSource | null = null
/** BOS 数据源单例（index.parquet 缓存跨请求共享） */
let bosSource: BosClipSource | null = null

/**
 * 创建/获取对应数据源实例
 *
 * @param clipRoot clip 根路径（本地绝对路径 或 bos:/bucket/key）
 */
export function createClipSource(clipRoot: string): ClipSource {
  if (isBosPath(clipRoot)) {
    if (!bosSource) {
      bosSource = new BosClipSource()
    }
    return bosSource
  }
  if (!localSource) {
    localSource = new LocalClipSource()
  }
  return localSource
}