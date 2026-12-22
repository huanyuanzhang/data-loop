/**
 * 请求 ID 中间件
 *
 * 为每个请求生成唯一 ID，便于日志追踪和问题排查。
 * 如果请求头已带 X-Request-ID，则复用。
 */

import { randomUUID } from 'node:crypto'
import type { Request, Response, NextFunction } from 'express'

export const REQUEST_ID_HEADER = 'X-Request-ID'

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const id = (req.headers[REQUEST_ID_HEADER.toLowerCase()] as string) || randomUUID()
  req.requestId = id
  res.setHeader(REQUEST_ID_HEADER, id)
  next()
}

// 扩展 Express Request 类型
declare module 'express-serve-static-core' {
  interface Request {
    requestId: string
  }
}
