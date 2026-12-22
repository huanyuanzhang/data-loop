/**
 * 服务器入口
 *
 * 启动 HTTP 服务，监听端口，处理优雅关闭。
 *
 * 启动命令：
 *   开发: npm run dev
 *   生产: npm run build && npm start
 */

import { Server } from 'node:http'
import { config } from './config/index.js'
import { createApp } from './app.js'
import { taskService } from './services/TaskService.js'
import { logger } from './utils/logger.js'

const app = createApp()
const server: Server = app.listen(config.port, () => {
  logger.info({ port: config.port, env: config.nodeEnv }, 'cloud-viewer-backend 已启动')
  logger.info({ downloadDir: config.download.dir }, '下载目录')
  logger.info(
    { cors: config.cors.origins, bos: config.bos.isConfigured ? '已配置' : '未配置' },
    '运行配置',
  )
})

// 优雅关闭
let shuttingDown = false
function shutdown(signal: string): void {
  if (shuttingDown) return
  shuttingDown = true
  logger.info({ signal }, '收到关闭信号，开始优雅关闭')

  server.close((err) => {
    if (err) {
      logger.error({ err }, '关闭 HTTP 服务时出错')
      process.exit(1)
    }
    taskService.dispose()
    logger.info('服务已关闭')
    process.exit(0)
  })

  // 5 秒后强制退出
  setTimeout(() => {
    logger.warn('优雅关闭超时，强制退出')
    process.exit(1)
  }, 5000).unref()
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))

// 未捕获异常兜底
process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, '未处理的 Promise rejection')
})
process.on('uncaughtException', (err) => {
  logger.error({ err }, '未捕获异常')
  process.exit(1)
})
