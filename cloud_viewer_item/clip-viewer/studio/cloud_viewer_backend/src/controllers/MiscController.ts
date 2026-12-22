/**
 * 任务与数据集控制器
 *
 * GET /api/tasks    列出所有下载任务
 * GET /api/datasets  列出已下载的数据集
 * GET /api/health    健康检查
 */

import type { Request, Response, NextFunction } from 'express'
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { config } from '../config/index.js'
import { taskService } from '../services/TaskService.js'

export class TaskController {
  /** GET /api/tasks */
  listTasks = (_req: Request, res: Response, next: NextFunction): void => {
    try {
      const tasks = taskService.list().map((t) => taskService.toDTO(t))
      res.json({ tasks })
    } catch (err) {
      next(err)
    }
  }
}

export class DatasetController {
  /** GET /api/datasets */
  listDatasets = (_req: Request, res: Response, next: NextFunction): void => {
    try {
      const entries = readdirSync(config.download.dir)
      const datasets = entries
        .filter((name) => {
          try {
            return statSync(join(config.download.dir, name)).isDirectory()
          } catch {
            return false
          }
        })
        .map((name) => ({ name, path: `/api/files/${name}` }))
      res.json({ datasets })
    } catch (err) {
      next(err)
    }
  }
}

export class HealthController {
  /** GET /api/health */
  check = (_req: Request, res: Response): void => {
    res.json({
      ok: true,
      service: 'cloud-viewer-backend',
      bosConfigured: config.bos.isConfigured,
      downloadDir: config.download.dir,
    })
  }
}
