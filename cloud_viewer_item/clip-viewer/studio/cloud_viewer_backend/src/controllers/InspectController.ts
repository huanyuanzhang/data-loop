/**
 * 探测控制器
 *
 * GET /api/inspect?bosPath=bos:/bucket/prefix
 *   返回 BOS 目录的子目录列表和文件统计
 */

import type { Request, Response, NextFunction } from 'express'

import { parseBosPath } from '../bos/pathParser.js'
import { BosService } from '../bos/BosService.js'
import { inspectQuerySchema } from './schemas.js'

export class InspectController {
  constructor(private readonly bosService: BosService) {}

  inspect = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { bosPath } = inspectQuerySchema.parse(req.query)
      const { bucket, prefix } = parseBosPath(bosPath)

      const [subdirs, objects] = await Promise.all([
        this.bosService.listSubdirs(bucket, prefix),
        this.bosService.listObjects(bucket, prefix),
      ])

      const totalBytes = objects.reduce((sum, o) => sum + o.size, 0)
      res.json({
        ok: true,
        bucket,
        prefix,
        subdirs,
        totalFiles: objects.length,
        totalBytes,
        totalMB: Math.round((totalBytes / 1024 / 1024) * 100) / 100,
      })
    } catch (err) {
      next(err)
    }
  }
}
