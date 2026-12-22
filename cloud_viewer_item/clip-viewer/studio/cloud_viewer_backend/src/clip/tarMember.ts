/**
 * TAR 成员解析与内容类型判断（纯逻辑，本地与 BOS 共用）
 *
 * 将 index.parquet 的 rows 解析为 frame_id → 偏移信息 的映射，
 * 并按成员逻辑路径推断 HTTP Content-Type。本地（readFile）与
 * BOS（bosFetch）拿到 ArrayBuffer 后调用同一套解析函数，避免重复。
 *
 * @module clip/tarMember
 */

import { parquetReadObjects } from 'hyparquet'
import { compressors } from 'hyparquet-compressors'

import type { TarMemberEntry } from './types.js'

/**
 * 解析 index.parquet 的 ArrayBuffer，返回 frame_id → 成员偏移 的映射
 *
 * 索引键使用 frame_id 列（与 aligned/index.json 里 channel.frame_id 一一对应），
 * 而非 logical_path，因此成员寻址不依赖对扩展名的字符串猜测。
 */
export async function parseTarIndexBuffer(
  arrayBuffer: ArrayBuffer,
): Promise<Map<string, TarMemberEntry>> {
  const rows = await parquetReadObjects({
    file: arrayBuffer,
    columns: ['frame_id', 'logical_path', 'payload_offset', 'payload_length'],
    compressors,
  })

  const index = new Map<string, TarMemberEntry>()
  for (const row of rows as Array<Record<string, unknown>>) {
    const frameId = String(row.frame_id ?? '')
    const logicalPath = String(row.logical_path ?? '').replace(/^\/+/, '')
    // 显式判空：Number(null) === 0，会把"偏移缺失"的坏行误判为合法 start=0
    const rawOffset = row.payload_offset
    const rawLength = row.payload_length
    const start = rawOffset == null ? NaN : Number(rawOffset)
    const size = rawLength == null ? NaN : Number(rawLength)
    if (
      frameId &&
      logicalPath &&
      Number.isSafeInteger(start) &&
      Number.isSafeInteger(size) &&
      start >= 0 &&
      size > 0
    ) {
      index.set(frameId, { start, size, logicalPath })
    }
  }
  return index
}

/** 按成员逻辑路径推断 HTTP Content-Type */
export function memberContentType(logicalPath: string): string {
  if (/\.pcd$/i.test(logicalPath)) return 'application/octet-stream'
  if (/\.(png|webp)$/i.test(logicalPath)) {
    return `image/${logicalPath.split('.').pop()?.toLowerCase()}`
  }
  return 'image/jpeg'
}