/**
 * Clip v2 数据控制器
 *
 * POST /api/v2/clips/versions → 列出 clip_standardization 下所有版本
 * POST /api/v2/clips/profiles  → 列出某版本的对齐 profile（含 primary）
 * POST /api/v2/clips/index     → 完整数据集索引（标定 + 对齐帧 + 精确 member 句柄）
 * GET  /api/v2/clips/member    → 单个 TAR 成员字节（?clipRoot&version&tar&frame[&height]）
 * POST /api/v2/clips/members   → 批量成员字节（BIMG 打包；raw=true 原图，否则按 height 压 WebP，默认 150p）
 *
 * 数据源工厂通过构造函数注入。
 *
 * @module controllers/ClipController
 */

import type { Request, Response, NextFunction } from 'express'

import { ValidationError } from '../types/index.js'
import type { ClipSourceFactory } from '../clip/createClipSource.js'
import { packBimg } from '../clip/bimg.js'
import { compressToWebP, compressMembers } from '../clip/compressImage.js'

export class ClipController {
  /** 批量成员接口单次最大帧数 */
  private static readonly MAX_MEMBER_REFS = 50

  constructor(private readonly sourceFactory: ClipSourceFactory) {}

  /** POST /api/v2/clips/versions */
  listVersions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const clipRoot = this.parseClipRootOnly(req)
      const source = this.sourceFactory(clipRoot)
      const versions = await source.listVersions(clipRoot)
      // 稳定排序：latest 置顶，其余按名称
      versions.sort((a, b) => {
        if (a.isLatest !== b.isLatest) return a.isLatest ? -1 : 1
        return b.name.localeCompare(a.name)
      })
      res.json({ versions })
    } catch (err) {
      next(err)
    }
  }

  /** POST /api/v2/clips/profiles */
  listProfiles = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { clipRoot, version } = this.parseClipRoot(req)
      const source = this.sourceFactory(clipRoot)
      const result = await source.listProfiles(clipRoot, version)
      res.json(result)
    } catch (err) {
      next(err)
    }
  }

  /** POST /api/v2/clips/index */
  getIndex = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { clipRoot, version } = this.parseClipRoot(req)
      const { profile } = req.body as { profile?: string }
      if (!profile || typeof profile !== 'string') {
        throw new ValidationError('缺少 profile 参数')
      }

      const source = this.sourceFactory(clipRoot)
      const index = await source.readIndex(clipRoot, version, profile)
      res.json({ index })
    } catch (err) {
      next(err)
    }
  }

  /** GET /api/v2/clips/member?clipRoot=&version=&tar=&frame= */
  getMember = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const clipRoot = String(req.query.clipRoot ?? '')
      const version = String(req.query.version ?? '')
      const tar = String(req.query.tar ?? '')
      const frame = String(req.query.frame ?? '')

      if (!clipRoot || !version || !tar || !frame) {
        throw new ValidationError('缺少 clipRoot/version/tar/frame 查询参数')
      }

      const source = this.sourceFactory(clipRoot)
      const { buf, contentType } = await source.readMemberBytes(clipRoot, version, tar, frame)

      // 可选 height：仅图片帧压缩到目标高度（主/次相机播放帧），PCD 等非图片原样返回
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

  /** POST /api/v2/clips/members — 批量读取成员字节，按 BIMG 打包；默认压 150p WebP，raw=true 返回原图 */
  postMembers = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { clipRoot, version } = this.parseClipRoot(req)
      const { refs, raw, height } = req.body as {
        refs?: unknown
        raw?: boolean
        height?: number
      }
      if (!Array.isArray(refs) || refs.length === 0) {
        throw new ValidationError('refs 不能为空')
      }

      const items = (refs as Array<Record<string, unknown>>)
        .slice(0, ClipController.MAX_MEMBER_REFS)
        .map((r) => {
          if (!r || typeof r.tar !== 'string' || typeof r.frame !== 'string') {
            throw new ValidationError('refs 每项需包含 tar 与 frame 字符串')
          }
          return { tar: r.tar, frame: r.frame }
        })

      const source = this.sourceFactory(clipRoot)
      const results = await source.readMembers(clipRoot, version, items)

      // raw=true：直接返回 TAR 原始字节；否则按 height 压 WebP（默认 150p），受控并发避免内存峰值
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

  // -------------------------------------------------------------------------
  // 私有：请求参数解析
  // -------------------------------------------------------------------------

  private parseClipRootOnly(req: Request): string {
    const clipRoot = String(req.body?.clipRoot ?? '').trim()
    if (!clipRoot) {
      throw new ValidationError('缺少 clipRoot 参数')
    }
    return clipRoot.replace(/\/+$/, '')
  }

  private parseClipRoot(req: Request): { clipRoot: string; version: string } {
    const clipRoot = this.parseClipRootOnly(req)
    const version = String(req.body?.version ?? '').trim()
    if (!version) {
      throw new ValidationError('缺少 version 参数')
    }
    return { clipRoot, version }
  }
}