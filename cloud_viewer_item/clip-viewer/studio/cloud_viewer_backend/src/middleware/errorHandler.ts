/**
 * 统一错误处理中间件
 *
 * 捕获所有路由抛出的错误，统一响应格式。
 * 区分已知错误（AppError）和未知错误（500）。
 */

import type { Request, Response, NextFunction } from 'express'
import { ZodError } from 'zod'

import { AppError } from '../types/index.js'
import { logger } from '../utils/logger.js'

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({ error: '接口不存在', code: 'NOT_FOUND' })
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  // Zod 校验错误
  if (err instanceof ZodError) {
    res.status(400).json({
      error: '请求参数校验失败',
      code: 'VALIDATION_ERROR',
      details: err.issues.map((i) => ({ path: i.path, message: i.message })),
    })
    return
  }

  // 已知应用错误
  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logger.error({ requestId: req.requestId, err }, '应用错误')
    }
    res.status(err.statusCode).json({ error: err.message, code: err.code })
    return
  }

  // 未知错误
  logger.error({ requestId: req.requestId, err }, '未捕获错误')
  res.status(500).json({
    error: err instanceof Error ? err.message : '内部服务器错误',
    code: 'INTERNAL_ERROR',
  })
}
