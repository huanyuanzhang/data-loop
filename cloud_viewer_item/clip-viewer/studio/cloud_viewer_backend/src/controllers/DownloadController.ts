/**
 * 下载控制器
 *
 * POST /api/download          启动下载任务
 * GET  /api/download/:id/status  查询进度
 * POST /api/download/:id/cancel   取消任务
 */

import type { Request, Response, NextFunction } from 'express'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'

import { config } from '../config/index.js'
import { parseBosPath } from '../bos/pathParser.js'
import { DownloadService } from '../services/DownloadService.js'
import { taskService } from '../services/TaskService.js'
import { NotFoundError } from '../types/index.js'
import { safeDatasetName } from '../utils/datasetName.js'
import { downloadBodySchema } from './schemas.js'

export class DownloadController {
  constructor(private readonly downloadService: DownloadService) {}

  /** POST /api/download */
  startDownload = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { bosPath, subdirs } = downloadBodySchema.parse(req.body)
      const { bucket, prefix } = parseBosPath(bosPath)

      // 安全提取数据集名称，防止路径遍历
      const datasetName = safeDatasetName(bosPath)
      const localDir = join(config.download.dir, datasetName)
      mkdirSync(localDir, { recursive: true })

      const task = taskService.create(bosPath, localDir)
      this.downloadService.startAsync(task.id, bucket, prefix, localDir, subdirs)

      res.status(202).json({
        taskId: task.id,
        datasetName: task.datasetName,
        status: task.status,
      })
    } catch (err) {
      next(err)
    }
  }

  /** GET /api/download/:taskId/status */
  getStatus = (req: Request, res: Response, next: NextFunction): void => {
    try {
      const task = taskService.get(req.params.taskId)
      if (!task) throw new NotFoundError('任务')
      res.json(taskService.toDTO(task))
    } catch (err) {
      next(err)
    }
  }

  /** POST /api/download/:taskId/cancel */
  cancel = (req: Request, res: Response, next: NextFunction): void => {
    try {
      const task = taskService.get(req.params.taskId)
      if (!task) throw new NotFoundError('任务')
      taskService.requestCancel(req.params.taskId)
      res.json({ ok: true, message: '已请求取消' })
    } catch (err) {
      next(err)
    }
  }
}
