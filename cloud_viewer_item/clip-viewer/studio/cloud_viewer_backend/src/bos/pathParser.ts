/**
 * BOS 路径解析
 *
 * 将 bos:/bucket/prefix 格式的路径解析为 bucket 和 prefix 两部分。
 * 支持以下输入格式：
 *   bos:/bucket/prefix
 *   bos://bucket/prefix
 *   bucket/prefix
 */

import { ValidationError } from '../types/index.js'

export interface ParsedBosPath {
  bucket: string
  prefix: string
}

/** 解析 bos:/bucket/prefix 路径 */
export function parseBosPath(bosPath: string): ParsedBosPath {
  const trimmed = bosPath.trim()
  if (!trimmed) {
    throw new ValidationError('BOS 路径不能为空')
  }

  let path = trimmed
  // 去掉 bos:/ 或 bos:// 前缀
  if (path.startsWith('bos://')) {
    path = path.slice(6)
  } else if (path.startsWith('bos:/')) {
    path = path.slice(5)
  }

  // 去掉开头的斜杠
  path = path.replace(/^\/+/, '')

  const slashIdx = path.indexOf('/')
  if (slashIdx === -1) {
    throw new ValidationError(`无效的 BOS 路径（需要 bos:/bucket/prefix 格式）: ${bosPath}`)
  }

  const bucket = path.slice(0, slashIdx)
  let prefix = path.slice(slashIdx + 1)
  if (prefix && !prefix.endsWith('/')) {
    prefix += '/'
  }

  return { bucket, prefix }
}
