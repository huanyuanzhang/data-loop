/**
 * 下载服务
 *
 * 协调 BOS 客户端和任务管理器，执行完整的下载流程：
 *   1. 列举 BOS 对象
 *   2. 创建本地目录
 *   3. 并行下载
 *   4. 更新任务进度
 */

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { config } from '../config/index.js'
import { BosService } from '../bos/BosService.js'
import { taskService } from './TaskService.js'
import { logger } from '../utils/logger.js'
import type { DownloadResult } from '../types/index.js'

export class DownloadService {
  constructor(private readonly bosService: BosService) {}

  /** 启动异步下载任务，返回任务 ID
   *
   * 不阻塞调用方，下载失败通过 taskService.update 更新任务状态。
   */
  startAsync(
    taskId: string,
    bucket: string,
    prefix: string,
    localDir: string,
    subdirs?: string[],
  ): void {
    this.runDownloadTask(taskId, bucket, prefix, localDir, subdirs).catch((err) => {
      logger.error({ taskId, err }, '下载任务异常')
      taskService.update(taskId, {
        status: 'failed',
        errors: [err instanceof Error ? err.message : String(err)],
        finishedAt: Date.now(),
      })
    })
  }

  /** 执行下载任务的核心逻辑 */
  private async runDownloadTask(
    taskId: string,
    bucket: string,
    prefix: string,
    localDir: string,
    subdirs?: string[],
  ): Promise<void> {
    const task = taskService.get(taskId)
    if (!task) {
      throw new Error(`任务不存在: ${taskId}`)
    }

    // 步骤1: 列举对象
    taskService.update(taskId, { status: 'listing' })
    const objects = await this.bosService.listObjects(bucket, prefix, subdirs)
    if (objects.length === 0) {
      throw new Error(`BOS 路径下未找到任何文件: ${task.bosPath}`)
    }

    const totalBytes = objects.reduce((sum, o) => sum + o.size, 0)
    taskService.update(taskId, {
      status: 'downloading',
      totalFiles: objects.length,
      totalBytes,
    })

    logger.info({ taskId, totalFiles: objects.length, totalBytes }, '开始下载')

    // 步骤2: 并行下载
    const result: DownloadResult = await this.bosService.downloadObjects(bucket, objects, {
      localRoot: localDir,
      maxConcurrency: config.download.concurrency,
      onProgress: (progress) => {
        taskService.update(taskId, {
          downloadedFiles: progress.downloadedFiles,
          downloadedBytes: progress.downloadedBytes,
          currentFile: progress.currentFile,
        })
      },
      shouldCancel: () => {
        return taskService.get(taskId)?.cancelRequested === true
      },
    })

    // 步骤3: 完成
    const current = taskService.get(taskId)
    const finalStatus = current?.cancelRequested ? 'cancelled' : 'completed'
    taskService.update(taskId, {
      status: finalStatus,
      errors: result.errors,
      finishedAt: Date.now(),
    })

    logger.info({ taskId, status: finalStatus, errors: result.errors.length }, '下载任务结束')
  }
}
