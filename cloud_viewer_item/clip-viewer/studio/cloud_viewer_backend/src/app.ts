/**
 * Express 应用配置
 *
 * 集中配置所有中间件、路由、错误处理。
 * 与 server.ts 分离，便于测试时只导入 app 而不启动监听。
 */

import express, { type Express } from 'express'
import cors from 'cors'

import { config } from './config/index.js'
import { BosService } from './bos/BosService.js'
import { createBosClient } from './bos/clientFactory.js'
import { BosNotConfiguredError } from './types/index.js'
import { DownloadService } from './services/DownloadService.js'
import { createRouter } from './routes/index.js'
import { requestIdMiddleware } from './middleware/requestId.js'
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js'
import { logger } from './utils/logger.js'

export function createApp(): Express {
  const app = express()

  // 基础中间件
  app.use(cors({ origin: config.cors.origins }))
  app.use(express.json({ limit: config.bodyLimit }))
  app.use(requestIdMiddleware)

  // 健康检查（在 /api 前缀之外，便于 nginx 单独放行）
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'cloud-viewer-backend',
      bosConfigured: config.bos.isConfigured,
      downloadDir: config.download.dir,
    })
  })

  // 依赖注入：创建 BOS 客户端和服务实例
  // 注意：BOS 未配置时不创建客户端，仅在调用 BOS 接口时报错
  let bosService: BosService
  try {
    const client = createBosClient()
    bosService = new BosService(client)
  } catch (err) {
    logger.warn({ err }, 'BOS 客户端初始化失败，BOS 相关接口将不可用')
    // 创建一个会抛错的占位服务，调用任何方法都会抛 BosNotConfiguredError
    bosService = new Proxy(
      {},
      {
        get: () => {
          throw new BosNotConfiguredError()
        },
      },
    ) as unknown as BosService
  }

  const downloadService = new DownloadService(bosService)

  // 注册路由
  const router = createRouter({ bosService, downloadService })
  app.use('/api', router)

  // 静态文件服务（已下载的文件）
  app.use(
    '/api/files',
    express.static(config.download.dir, {
      setHeaders: (res, path) => {
        if (path.endsWith('.pcd')) {
          res.setHeader('Content-Type', 'application/octet-stream')
        }
        if (path.endsWith('.json')) {
          res.setHeader('Content-Type', 'application/json')
        }
      },
    }),
  )

  // 错误处理（必须在路由之后注册）
  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
