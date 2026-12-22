/**
 * 集中配置管理
 *
 * 启动时读取并校验所有环境变量，后续代码统一从 config 引用，
 * 避免 process.env 散落各处导致类型不安全和遗漏校验。
 *
 * 校验失败会立即抛错并终止启动，保证配置错误不会带到运行时。
 */

import 'dotenv/config'
import { z } from 'zod'
import { resolve } from 'node:path'

const ConfigSchema = z.object({
  /** 服务端口 */
  PORT: z.coerce.number().default(3210),

  /** BOS Access Key（必需，未配置时 inspect/download 接口报错，但服务可启动） */
  BOS_AK: z.string().optional(),
  /** BOS Secret Key */
  BOS_SK: z.string().optional(),
  /** BOS 服务端点 */
  BOS_ENDPOINT: z.string().default('bj.bcebos.com'),

  /** 下载文件存储根目录 */
  DOWNLOAD_DIR: z.string().default('downloads'),
  /** 数据集根目录（相对路径，相对于项目根目录；存放 point_cloud 等原始数据集） */
  DATA_DIR: z.string().default('../point_cloud'),
  /** 允许的前端来源（CORS），多个用逗号分隔 */
  CORS_ORIGIN: z.string().default('http://localhost:5175'),

  /** 单次下载并发数 */
  DOWNLOAD_CONCURRENCY: z.coerce.number().default(8),
  /** BOS 列举单页最大对象数 */
  BOS_MAX_KEYS: z.coerce.number().default(1000),
  /** 已完成任务在内存中的保留时长（毫秒），默认 1 小时 */
  TASK_TTL_MS: z.coerce.number().default(60 * 60 * 1000),
  /** 任务清理检查间隔（毫秒），默认 5 分钟 */
  TASK_CLEANUP_INTERVAL_MS: z.coerce.number().default(5 * 60 * 1000),
  /** 请求体最大大小 */
  BODY_LIMIT: z.string().default('1mb'),
  /** 运行环境 */
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

  /** admin API 网关地址（标签树等第三方管理接口） */
  ADMIN_API_BASE: z.string().default('https://adc-gw-test.deepway-inc.com'),
  /** admin API 鉴权 token（Bearer，未配置时标签相关接口返回 503） */
  ADMIN_API_TOKEN: z.string().optional(),
  /** 租户 ID（tenant-id / visit-tenant-id 请求头） */
  ADMIN_TENANT_ID: z.string().default('1'),
})

const parsed = ConfigSchema.safeParse(process.env)

if (!parsed.success) {
  console.error('❌ 环境变量配置错误:')
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`)
  }
  process.exit(1)
}

const env = parsed.data

export const config = {
  port: env.PORT,
  nodeEnv: env.NODE_ENV,
  isDev: env.NODE_ENV === 'development',
  isProd: env.NODE_ENV === 'production',

  bos: {
    ak: env.BOS_AK,
    sk: env.BOS_SK,
    endpoint: env.BOS_ENDPOINT,
    maxKeys: env.BOS_MAX_KEYS,
    isConfigured: !!(env.BOS_AK && env.BOS_SK),
  },

  download: {
    dir: resolve(env.DOWNLOAD_DIR),
    concurrency: env.DOWNLOAD_CONCURRENCY,
  },

  /** 数据集根目录（指向 point_cloud，供前端访问图片/标定/点云） */
  data: {
    dir: resolve(env.DATA_DIR),
  },

  cors: {
    origins: env.CORS_ORIGIN.split(',').map((s) => s.trim()),
  },

  adminApi: {
    base: env.ADMIN_API_BASE,
    token: env.ADMIN_API_TOKEN,
    tenantId: env.ADMIN_TENANT_ID,
  },

  task: {
    ttlMs: env.TASK_TTL_MS,
    cleanupIntervalMs: env.TASK_CLEANUP_INTERVAL_MS,
  },

  bodyLimit: env.BODY_LIMIT,
} as const

export type Config = typeof config
