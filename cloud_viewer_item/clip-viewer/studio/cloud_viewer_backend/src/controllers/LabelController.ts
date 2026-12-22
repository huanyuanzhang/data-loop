/**
 * label 数据控制器
 *
 * POST /api/v2/label/index   → label 数据集索引（raw → DatasetIndex）
 * GET  /api/v2/label/member  → 单个成员字节（?path=bos:/...&height=）
 * POST /api/v2/label/members → 批量成员字节（BIMG 打包）
 *
 * label 无版本 / profile，成员寻址为「bos:/ 路径直取」，与标准化 clips/* 并行。
 *
 * @module controllers/LabelController
 */

import type { Request, Response, NextFunction } from 'express'

import { ValidationError } from '../types/index.js'
import type { LabelSource } from '../clip/labelSource.js'
import type { MemberBulkResult } from '../clip/types.js'
import { packBimg } from '../clip/bimg.js'
import { compressToWebP, compressMembers } from '../clip/compressImage.js'

export class LabelController {
  /** 批量成员接口单次最大路径数 */
  private static readonly MAX_MEMBER_PATHS = 50

  constructor(private readonly labelSource: LabelSource) {}

  /** POST /api/v2/label/index */
  getIndex = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const raw = String(req.body?.raw ?? '').trim()
      if (!raw) {
        throw new ValidationError('缺少 raw 参数')
      }
      const index = await this.labelSource.readIndex(raw)
      res.json({ index })
    } catch (err) {
      next(err)
    }
  }

  /** GET /api/v2/label/member?path=&height= */
  getMember = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const path = String(req.query.path ?? '')
      if (!path) {
        throw new ValidationError('缺少 path 查询参数')
      }

      const { buf, contentType } = await this.labelSource.readMember(path)

      // 可选 height：仅图片帧压缩到目标高度，PCD 等非图片原样返回
      const heightRaw = String(req.query.height ?? '')
      const height = /^\d+$/.test(heightRaw) ? Number(heightRaw) : 0
      const outBuf =
        height > 0 && contentType.startsWith('image/')
          ? await compressToWebP(buf, { height })
          : buf

      res.setHeader('Content-Type', outBuf === buf ? contentType : 'image/webp')
      res.setHeader('Cache-Control', 'public, max-age=3600')
      res.setHeader('Content-Length', outBuf.byteLength)
      res.end(outBuf)
    } catch (err) {
      next(err)
    }
  }

  /** POST /api/v2/label/members — 批量读取成员字节，按 BIMG 打包；默认压 150p WebP，raw=true 原图 */
  postMembers = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { paths, raw, height } = req.body as {
        paths?: unknown
        raw?: boolean
        height?: number
      }
      if (!Array.isArray(paths) || paths.length === 0) {
        throw new ValidationError('paths 不能为空')
      }

      const items = (paths as unknown[])
        .slice(0, LabelController.MAX_MEMBER_PATHS)
        .map((p) => {
          if (typeof p !== 'string' || !p.trim()) {
            throw new ValidationError('paths 每项需为 bos:/ 路径字符串')
          }
          return p.trim()
        })

      const results = await this.labelSource.readMembers(items)

      const frames =
        raw === true ? results.map((mb) => (mb ? mb.buf : null)) : await compressMembers(results, height)

      const payload = packBimg(frames)
      res.setHeader('Content-Type', 'application/octet-stream')
      res.setHeader('Cache-Control', 'no-cache')
      res.setHeader('Content-Length', payload.byteLength)
      res.end(payload)
    } catch (err) {
      next(err)
    }
  }
}