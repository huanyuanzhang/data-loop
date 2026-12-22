/**
 * 任务服务
 *
 * 管理下载任务的生命周期：
 * - 创建任务（生成唯一 ID）
 * - 跟踪进度
 * - 取消任务
 * - 查询任务状态
 * - TTL 自动清理已完成任务（防止内存泄漏）
 */

import { randomUUID } from 'node:crypto'
import { setInterval, clearInterval } from 'node:timers'

import { config } from '../config/index.js'
import { logger } from '../utils/logger.js'
import { safeDatasetName } from '../utils/datasetName.js'
import type { DownloadTask, TaskResponseDTO, TaskStatus } from '../types/index.js'

const TERMINAL_STATUSES: TaskStatus[] = ['completed', 'failed', 'cancelled']

export class TaskService {
  private readonly tasks = new Map<string, DownloadTask>()
  private cleanupTimer: NodeJS.Timeout | null = null

  constructor() {
    this.startCleanup()
  }

  /** 创建新任务 */
  create(bosPath: string, localDir: string): DownloadTask {
    const id = randomUUID().slice(0, 8)
    const task: DownloadTask = {
      id,
      bosPath,
      datasetName: safeDatasetName(bosPath),
      status: 'pending',
      totalFiles: 0,
      downloadedFiles: 0,
      totalBytes: 0,
      downloadedBytes: 0,
      localDir,
      errors: [],
      createdAt: Date.now(),
      cancelRequested: false,
    }
    this.tasks.set(id, task)
    logger.info({ taskId: id, bosPath }, '任务创建')
    return task
  }

  /** 获取任务 */
  get(id: string): DownloadTask | undefined {
    return this.tasks.get(id)
  }

  /** 列出所有任务 */
  list(): DownloadTask[] {
    return [...this.tasks.values()].sort((a, b) => b.createdAt - a.createdAt)
  }

  /** 更新任务状态 */
  update(id: string, patch: Partial<DownloadTask>): DownloadTask | undefined {
    const task = this.tasks.get(id)
    if (!task) return undefined
    Object.assign(task, patch)
    return task
  }

  /** 请求取消任务 */
  requestCancel(id: string): boolean {
    const task = this.tasks.get(id)
    if (!task) return false
    task.cancelRequested = true
    logger.info({ taskId: id }, '任务取消请求')
    return true
  }

  /** 删除任务 */
  delete(id: string): boolean {
    return this.tasks.delete(id)
  }

  /** 转换为响应 DTO */
  toDTO(task: DownloadTask): TaskResponseDTO {
    return {
      id: task.id,
      bosPath: task.bosPath,
      datasetName: task.datasetName,
      status: task.status,
      totalFiles: task.totalFiles,
      downloadedFiles: task.downloadedFiles,
      totalBytes: task.totalBytes,
      downloadedBytes: task.downloadedBytes,
      progress: task.totalBytes > 0 ? Math.round((task.downloadedBytes / task.totalBytes) * 100) : 0,
      currentFile: task.currentFile,
      errors: task.errors,
      createdAt: task.createdAt,
      finishedAt: task.finishedAt,
    }
  }

  /** 启动定期清理已完成任务（防内存泄漏） */
  private startCleanup(): void {
    this.cleanupTimer = setInterval(() => {
      const now = Date.now()
      for (const [id, task] of this.tasks) {
        if (
          TERMINAL_STATUSES.includes(task.status) &&
          task.finishedAt &&
          now - task.finishedAt > config.task.ttlMs
        ) {
          this.tasks.delete(id)
          logger.debug({ taskId: id }, '任务已过期，从内存清理')
        }
      }
    }, config.task.cleanupIntervalMs)

    // 不阻止进程退出
    if (this.cleanupTimer.unref) {
      this.cleanupTimer.unref()
    }
  }

  /** 停止清理定时器（用于优雅关闭） */
  dispose(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer)
      this.cleanupTimer = null
    }
  }
}

// 单例
export const taskService = new TaskService()
