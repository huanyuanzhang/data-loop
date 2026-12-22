/**
 * AdminController - admin API 网关代理控制器
 *
 * 将前端请求代理转发到第三方管理网关（adc-gw），透传入参并附加鉴权头，
 * 让前端免于处理跨域、也免于在浏览器侧暴露 token。
 *
 * 路由：
 *   POST /api/admin/tag-tree/nodes        → 标签分类节点（tree）
 *   POST /api/admin/tag-tree/tags/page    → 分类下标签（分页）
 *
 * 鉴权头（在服务端注入，不放前端）：
 *   authorization: Bearer <ADMIN_API_TOKEN>
 *   tenant-id / visit-tenant-id: <ADMIN_TENANT_ID>
 */

import type { Request, Response, NextFunction } from 'express'

import { config } from '../config/index.js'
import { AppError } from '../types/index.js'

/** admin 网关的接口路径前缀 */
const ADMIN_API_PATH_PREFIX = '/admin-api/infra/tag-tree'

/**
 * 转发到 admin 网关的通用内部函数
 *
 * @param path 网关接口完整路径（含 /admin-api 前缀）
 * @param body 透传给网关的 JSON 请求体
 * @returns 网关返回的 JSON（保持 { code, msg, data } 结构）
 */
async function proxyToAdmin(path: string, body: unknown): Promise<unknown> {
  if (!config.adminApi.token) {
    throw new AppError('ADMIN_API_TOKEN 未配置', 503, 'ADMIN_API_NOT_CONFIGURED')
  }

  const headers: Record<string, string> = {
    accept: 'application/json',
    'content-type': 'application/json',
    'tenant-id': config.adminApi.tenantId,
    'visit-tenant-id': config.adminApi.tenantId,
    authorization: `Bearer ${config.adminApi.token}`,
  }

  const resp = await fetch(`${config.adminApi.base}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body ?? {}),
  })

  // 网关一般在业务层用 code 表达错误、HTTP 恒为 200；
  // HTTP 非 2xx 属于链路层异常，转成 502 交给统一错误处理。
  if (!resp.ok) {
    throw new AppError(`admin 网关请求失败: ${resp.status}`, 502, 'ADMIN_API_UPSTREAM_ERROR')
  }

  return resp.json()
}

export class AdminController {
  /** POST /api/admin/tag-tree/nodes 标签分类节点 */
  proxyTagTreeNodes = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await proxyToAdmin(`${ADMIN_API_PATH_PREFIX}/nodes`, req.body ?? {})
      res.json(data)
    } catch (err) {
      next(err)
    }
  }

  /** POST /api/admin/tag-tree/tags/page 分类下标签 */
  proxyTagTreeTagsPage = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const data = await proxyToAdmin(`${ADMIN_API_PATH_PREFIX}/tags/page`, req.body ?? {})
      res.json(data)
    } catch (err) {
      next(err)
    }
  }
}