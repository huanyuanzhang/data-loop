/**
 * BOS 服务层
 *
 * 封装 BOS 的核心操作：列举对象、列举子目录、下载文件。
 * 通过构造函数注入 BosClient，支持依赖注入便于测试。
 */

import { BosClient } from '@baiducloud/sdk'
import { mkdirSync, existsSync, unlinkSync } from 'node:fs'
import { join, dirname } from 'node:path'

import { config } from '../config/index.js'
import { runWithConcurrency } from '../utils/concurrency.js'
import { logger } from '../utils/logger.js'
import type {
  BosObject,
  DownloadOptions,
  DownloadProgress,
  DownloadResult,
} from '../types/index.js'

export class BosService {
  constructor(private readonly client: BosClient) {}

  /** 列举 BOS 前缀下的所有对象（自动分页）
   *
   * @param subdirs 如果指定，只返回这些子目录下的文件
   */
  async listObjects(
    bucket: string,
    prefix: string,
    subdirs?: string[],
  ): Promise<BosObject[]> {
    const subdirPrefixes = subdirs?.map((s) => `${prefix}${s}/`)
    const objects: BosObject[] = []
    let marker = ''
    const maxKeys = config.bos.maxKeys

    while (true) {
      const response = await this.client.listObjects(bucket, { prefix, marker, maxKeys })
      const body = response.body
      for (const item of body.contents) {
        if (item.key.endsWith('/')) continue // 跳过目录占位符
        if (subdirPrefixes && !subdirPrefixes.some((sp) => item.key.startsWith(sp))) {
          continue
        }
        objects.push({
          key: item.key,
          size: parseInt(String(item.size), 10) || 0,
          relPath: item.key.slice(prefix.length),
        })
      }
      if (!body.isTruncated) break
      marker = body.nextMarker || ''
      if (!marker) break
    }

    logger.debug({ bucket, prefix, count: objects.length }, 'BOS 对象列举完成')
    return objects
  }

  /** 列举 BOS 前缀下的一级子目录名称 */
  async listSubdirs(bucket: string, prefix: string): Promise<string[]> {
    const subdirs = new Set<string>()
    let marker = ''
    const maxKeys = config.bos.maxKeys

    while (true) {
      const response = await this.client.listObjects(bucket, {
        prefix,
        marker,
        delimiter: '/',
        maxKeys,
      })
      const body = response.body
      for (const cp of body.commonPrefixes) {
        const cpPrefix = typeof cp === 'string' ? cp : cp.prefix
        const name = cpPrefix.replace(prefix, '').replace(/\/$/, '')
        if (name) subdirs.add(name)
      }
      if (!body.isTruncated) break
      marker = body.nextMarker || ''
      if (!marker) break
    }

    return [...subdirs].sort()
  }

  /** 下载 BOS 对象到本地目录
   *
   * 行为：
   * - 如果本地文件已存在，直接删除后重新下载
   * - 并发下载，并发数从 config 读取
   * - 支持取消
   */
  async downloadObjects(
    bucket: string,
    objects: BosObject[],
    options: DownloadOptions,
  ): Promise<DownloadResult> {
    const progress: DownloadProgress = {
      totalFiles: objects.length,
      downloadedFiles: 0,
      totalBytes: objects.reduce((sum, o) => sum + o.size, 0),
      downloadedBytes: 0,
    }

    const { completed, errors } = await runWithConcurrency(
      objects,
      async (obj) => {
        if (options.shouldCancel?.()) return

        const localFile = join(options.localRoot, obj.relPath)
        mkdirSync(dirname(localFile), { recursive: true })

        // 文件已存在则删除后重新下载
        if (existsSync(localFile)) {
          unlinkSync(localFile)
        }

        progress.currentFile = obj.relPath
        await this.client.getObjectToFile(bucket, obj.key, localFile)

        progress.downloadedFiles++
        progress.downloadedBytes += obj.size
        options.onProgress?.({ ...progress })
      },
      options.maxConcurrency,
      options.shouldCancel,
    )

    return {
      downloaded: completed,
      errors: errors.map((e) => `${(e.item as BosObject).relPath}: ${e.error}`),
    }
  }
}
