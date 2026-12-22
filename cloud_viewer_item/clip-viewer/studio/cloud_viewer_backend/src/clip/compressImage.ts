/**
 * 图片压缩（sharp → WebP，参数化目标尺寸）
 *
 * 可视化查看场景：牺牲分辨率换取前端解码速度与内存占用。
 * sharp 内部走 libuv 线程池，不阻塞 Node 事件循环；失败时降级返回原图。
 *
 * @module clip/compressImage
 */

import sharp from 'sharp'

import { logger } from '../utils/logger.js'
import type { MemberBulkResult } from './types.js'

export interface CompressOptions {
  /** 目标高度（短边，像素），默认 150（150p） */
  height?: number
  /** WebP 质量 1-100，默认 75 */
  quality?: number
}

const DEFAULT_HEIGHT = 150
const DEFAULT_QUALITY = 75

/** 批量成员压缩并发数（对齐 libuv 线程池，避免多帧 4K 同时解码的内存峰值） */
const DEFAULT_COMPRESS_CONCURRENCY = 4

/**
 * 将图片字节压缩为 WebP（保持宽高比，缩到目标高度，不放大）
 *
 * @returns 压缩后的 WebP 字节；压缩失败时返回原字节（降级，不中断）
 */
export async function compressToWebP(buf: Buffer, opts: CompressOptions = {}): Promise<Buffer> {
  const height = opts.height ?? DEFAULT_HEIGHT
  const quality = opts.quality ?? DEFAULT_QUALITY

  try {
    return await sharp(buf)
      .resize({ height, withoutEnlargement: true })
      .webp({ quality })
      .toBuffer()
  } catch (err) {
    logger.warn({ err, height, quality }, '图片压缩失败，返回原图降级')
    return buf
  }
}

/**
 * 批量压缩成员字节：图片帧压 WebP（height 缺省 150p），非图片原样返回；失败项保持 null。
 *
 * 标准化（tar 成员）与 label（bos 对象）两种数据源共用，消除重复逻辑（DRY）。
 *
 * @param results 与 refs 同序的成员读取结果
 * @param height  目标高度，缺省 150p
 */
export async function compressMembers(
  results: MemberBulkResult,
  height?: number,
): Promise<Array<Buffer | null>> {
  const targetHeight =
    typeof height === 'number' && height > 0 ? Math.floor(height) : DEFAULT_HEIGHT

  const frames: Array<Buffer | null> = new Array(results.length).fill(null)
  let cursor = 0
  const worker = async (): Promise<void> => {
    while (cursor < results.length) {
      const i = cursor++
      const mb = results[i]
      if (!mb) continue
      if (mb.contentType.startsWith('image/')) {
        frames[i] = await compressToWebP(mb.buf, { height: targetHeight })
      } else {
        // 非图片（如 PCD）：原样返回
        frames[i] = mb.buf
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(DEFAULT_COMPRESS_CONCURRENCY, results.length) }, worker),
  )
  return frames
}