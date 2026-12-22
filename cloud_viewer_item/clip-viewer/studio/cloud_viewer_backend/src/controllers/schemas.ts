/**
 * 请求 Schema 定义
 *
 * 使用 Zod 定义所有 API 的请求参数校验规则，
 * 在控制器入口处统一校验，保证业务逻辑收到的数据是合法的。
 */

import { z } from 'zod'

/** GET /api/inspect 查询参数 */
export const inspectQuerySchema = z.object({
  bosPath: z.string().min(1, 'bosPath 不能为空'),
})

/** POST /api/download 请求体 */
export const downloadBodySchema = z.object({
  bosPath: z.string().min(1, 'bosPath 不能为空'),
  subdirs: z.array(z.string()).optional(),
})

export type InspectQuery = z.infer<typeof inspectQuerySchema>
export type DownloadBody = z.infer<typeof downloadBodySchema>
