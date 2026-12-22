/**
 * 物理文件树控制器
 *
 * GET /api/v2/clips/tree?clipRoot=...   → 返回 clipRoot 下的物理文件树（本地递归 / BOS 对象列表）
 * GET /api/v2/clips/file?clipRoot=...&path=...&download=1
 *                                       → 读取/下载单个物理文件（本地直读 / BOS 对象直读；支持 HEAD 取大小）
 *
 * 数据范围：与 clip-viewer 的「资源文件」目录树一致，仅浏览物理文件（json/csv/parquet/tar/db3 等），
 * 不展开 payload.tar 内部成员。图片/点云成员仍由既有 /v2/clips/member 系列接口负责。
 *
 * 安全：本地实现用 resolve + 前缀校验防止目录穿越；BOS 仅拼接对象 key，不落地磁盘。
 *
 * @module controllers/FileTreeController
 */

import { readdir, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { resolve, join, sep, basename, extname } from 'node:path'

import type { Request, Response, NextFunction } from 'express'

import { isBosPath } from '../clip/createClipSource.js'
import { parseBosUri, bosFetch, bosHead } from '../bos/bosRange.js'
import type { BosService } from '../bos/BosService.js'
import { ValidationError, NotFoundError } from '../types/index.js'
import type { BosObject, TreeNode } from '../types/index.js'

/** 本地目录树递归深度上限，避免异常深目录拖垮请求 */
const MAX_DEPTH = 12

/** 常见扩展名 → Content-Type 映射（文件预览/下载用） */
const MIME: Record<string, string> = {
  '.json': 'application/json',
  '.jsonl': 'application/x-ndjson',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.yaml': 'text/yaml',
  '.yml': 'text/yaml',
  '.log': 'text/plain',
  '.xml': 'application/xml',
  '.conf': 'text/plain',
  '.ini': 'text/plain',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.tar': 'application/x-tar',
  '.parquet': 'application/octet-stream',
  '.db3': 'application/octet-stream',
  '.pcd': 'application/octet-stream',
}

/** 按扩展名取 Content-Type，未知回退二进制流 */
function extContentType(filePath: string): string {
  return MIME[extname(filePath).toLowerCase()] ?? 'application/octet-stream'
}

/** 由 BOS 对象列表构建树（剔除 clipRoot 前缀，目录与文件分离、各自排序） */
function buildBosTree(prefix: string, objects: BosObject[]): TreeNode[] {
  type Dir = { children: Map<string, Dir>; files: Array<{ name: string; size: number }> }
  const root: Dir = { children: new Map(), files: [] }

  for (const o of objects) {
    const rel = o.key.slice(prefix.length).replace(/^\/+/, '')
    if (!rel) continue
    const segs = rel.split('/')
    let cur = root
    for (let i = 0; i < segs.length - 1; i++) {
      let nxt = cur.children.get(segs[i])
      if (!nxt) {
        nxt = { children: new Map(), files: [] }
        cur.children.set(segs[i], nxt)
      }
      cur = nxt
    }
    cur.files.push({ name: segs[segs.length - 1], size: o.size })
  }

  const toNodes = (dir: Dir, relDir: string): TreeNode[] => {
    const nodes: TreeNode[] = []
    const dirs = [...dir.children.entries()].sort((a, b) => a[0].localeCompare(b[0]))
    for (const [name, child] of dirs) {
      const rel = relDir ? `${relDir}/${name}` : name
      nodes.push({ name, path: rel, type: 'dir', children: toNodes(child, rel) })
    }
    const files = dir.files.sort((a, b) => a.name.localeCompare(b.name))
    for (const f of files) {
      const rel = relDir ? `${relDir}/${f.name}` : f.name
      nodes.push({ name: f.name, path: rel, type: 'file', size: f.size })
    }
    return nodes
  }

  return toNodes(root, '')
}

export class FileTreeController {
  constructor(private readonly bosService: BosService) {}

  // -------------------------------------------------------------------------
  // 路由处理器
  // -------------------------------------------------------------------------

  /** GET /api/v2/clips/tree */
  getTree = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const clipRoot = this.parseClipRoot(req)
      const tree = isBosPath(clipRoot)
        ? await this.buildBosTreeFor(clipRoot)
        : await this.buildLocalTree(clipRoot)
      res.json({ tree })
    } catch (err) {
      next(err)
    }
  }

  /** GET /HEAD /api/v2/clips/file */
  getFile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const clipRoot = this.parseClipRoot(req)
      const rel = String(req.query.path ?? '').trim()
      if (!rel) throw new ValidationError('缺少 path 参数')

      const download = req.query.download === '1'
      if (isBosPath(clipRoot)) {
        await this.serveBosFile(res, clipRoot, rel, download, req.method)
      } else {
        await this.serveLocalFile(res, clipRoot, rel, download, req.method)
      }
    } catch (err) {
      next(err)
    }
  }

  // -------------------------------------------------------------------------
  // 本地文件树 / 文件
  // -------------------------------------------------------------------------

  private async buildLocalTree(clipRoot: string): Promise<TreeNode[]> {
    return this.walkLocal(resolve(clipRoot), '', 0)
  }

  private async walkLocal(absDir: string, relDir: string, depth: number): Promise<TreeNode[]> {
    if (depth > MAX_DEPTH) return []

    let entries
    try {
      entries = await readdir(absDir, { withFileTypes: true })
    } catch {
      throw new NotFoundError('clipRoot 目录')
    }

    entries.sort((a, b) => {
      const aDir = a.isDirectory() ? 0 : 1
      const bDir = b.isDirectory() ? 0 : 1
      if (aDir !== bDir) return aDir - bDir
      return a.name.localeCompare(b.name)
    })

    const nodes: TreeNode[] = []
    for (const ent of entries) {
      if (ent.name === '.DS_Store') continue
      const rel = relDir ? `${relDir}/${ent.name}` : ent.name
      const abs = join(absDir, ent.name)
      if (ent.isDirectory()) {
        nodes.push({ name: ent.name, path: rel, type: 'dir', children: await this.walkLocal(abs, rel, depth + 1) })
      } else if (ent.isFile()) {
        const st = await stat(abs).catch(() => null)
        nodes.push({ name: ent.name, path: rel, type: 'file', size: st?.size ?? 0 })
      }
    }
    return nodes
  }

  private async serveLocalFile(
    res: Response,
    clipRoot: string,
    rel: string,
    download: boolean,
    method: string,
  ): Promise<void> {
    const absRoot = resolve(clipRoot)
    const absFile = resolve(absRoot, rel)
    if (absFile !== absRoot && !absFile.startsWith(absRoot + sep)) {
      throw new NotFoundError('文件')
    }

    let st
    try {
      st = await stat(absFile)
    } catch {
      throw new NotFoundError('文件')
    }
    if (st.isDirectory()) throw new ValidationError('不能读取目录')

    this.applyHeaders(res, rel, st.size, download)
    if (method === 'HEAD') {
      res.status(200).end()
      return
    }
    createReadStream(absFile).pipe(res)
  }

  // -------------------------------------------------------------------------
  // BOS 文件树 / 文件
  // -------------------------------------------------------------------------

  private async buildBosTreeFor(clipRoot: string): Promise<TreeNode[]> {
    const { bucket, key } = parseBosUri(clipRoot)
    const objects = await this.bosService.listObjects(bucket, key)
    return buildBosTree(key, objects)
  }

  private async serveBosFile(
    res: Response,
    clipRoot: string,
    rel: string,
    download: boolean,
    method: string,
  ): Promise<void> {
    const { bucket, key } = parseBosUri(clipRoot)
    const objKey = `${key}/${rel.replace(/^\/+/, '')}`

    const head = await bosHead(bucket, objKey)
    if (!head.ok) {
      const status = head.status === 404 ? 404 : 502
      res.status(status).json({ error: `BOS 文件读取失败 (${head.status})` })
      return
    }

    const size = Number(head.headers.get('content-length'))
    this.applyHeaders(res, rel, Number.isFinite(size) ? size : 0, download)
    if (method === 'HEAD') {
      res.status(200).end()
      return
    }

    const body = await bosFetch(bucket, objKey)
    if (!body.ok) {
      res.status(body.status === 404 ? 404 : 502).json({ error: `BOS 文件读取失败 (${body.status})` })
      return
    }
    const buf = Buffer.from(await body.arrayBuffer())
    res.status(200).end(buf)
  }

  // -------------------------------------------------------------------------
  // 私有：参数解析 / 响应头
  // -------------------------------------------------------------------------

  private parseClipRoot(req: Request): string {
    const clipRoot = String(req.query.clipRoot ?? '').trim()
    if (!clipRoot) throw new ValidationError('缺少 clipRoot 参数')
    return clipRoot.replace(/\/+$/, '')
  }

  private applyHeaders(res: Response, rel: string, size: number, download: boolean): void {
    res.setHeader('Content-Type', extContentType(rel))
    if (size > 0) res.setHeader('Content-Length', size)
    if (download) {
      const name = basename(rel)
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(name)}`,
      )
    }
  }
}