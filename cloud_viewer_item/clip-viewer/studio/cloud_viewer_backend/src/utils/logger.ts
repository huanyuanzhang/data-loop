/**
 * 日志工具
 *
 * 基于 pino，开发环境使用 pino-pretty 美化输出，
 * 生产环境输出 JSON 格式便于日志收集。
 */

import pino from 'pino'
import { config } from '../config/index.js'

export const logger = pino({
  level: config.isDev ? 'debug' : 'info',
  transport: config.isDev
    ? {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'HH:MM:ss',
          ignore: 'pid,hostname',
        },
      }
    : undefined,
})

export type Logger = typeof logger
