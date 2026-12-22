import { BosClient } from '@baiducloud/sdk'
import request from '@/api/data-label/request'
import type { Result } from '@/api/data-label/project'

/** STS 临时凭证 */
interface StsToken {
  accessKeyId: string
  secretAccessKey: string
  sessionToken: string
  expiration: string
  bucket: string
  endpoint: string
  allowedPrefix: string
}

/** 上传结果 */
export interface BosUploadResult {
  /** BOS 内部引用（bos://bucket/key），存入数据库 */
  bosPath: string
  /** 公网访问 URL（https://bucket.endpoint/key），用于前端展示/下载 */
  url: string
}

/**
 * 获取 STS 临时凭证
 */
const getStsToken = async (prefix: string): Promise<StsToken> => {
  const res = await request.post<Result<StsToken>>({
    url: '/data-label/bos/sts-token',
    data: { prefix }
  })
  if (res.code !== 0) {
    throw new Error(res.msg || '获取上传凭证失败')
  }
  return res.data
}

/**
 * 上传文件到 BOS
 *
 * @param file   文件对象（File）
 * @param prefix 业务路径前缀（相对路径，如 vehicle_001/label_spec/）
 * @returns { url, bosPath }
 *
 * 最终 BOS key 结构：{prefix}{timestamp}_{random}.ext（不带 bucket 前缀，bucket 在域名中）
 * 例如：label_spec/1234567890_abc.pdf 或 vehicle_001/label_spec/1234567890_abc.pdf
 * URL：https://adc-data-label-test.bj.bcebos.com/label_spec/1234567890_abc.pdf
 */
export const uploadToBos = async (
  file: File,
  prefix: string
): Promise<BosUploadResult> => {
  // 清理 prefix：去除前导斜杠，确保以 / 结尾
  const cleanPrefix = prefix.replace(/^\/+/, '').replace(/\/+$/, '')
  const normalizedPrefix = cleanPrefix ? `${cleanPrefix}/` : ''

  // 1. 先获取 STS 临时凭证，拿到 bucket
  const sts = await getStsToken(normalizedPrefix)

  // 2. 文件名加时间戳前缀（避免覆盖，保持可读性）
  // 格式：{YYYYMMDD_HHmmss}_{原文件名}
  // 例如：20260824_153045_车辆标注规范v1.0.pdf
  const now = new Date()
  const pad = (n: number) => n.toString().padStart(2, '0')
  const timestamp =
    now.getFullYear().toString() +
    pad(now.getMonth() + 1) +
    pad(now.getDate()) + '_' +
    pad(now.getHours()) +
    pad(now.getMinutes()) +
    pad(now.getSeconds())
  const fileName = `${timestamp}_${file.name}`

  // 3. 拼成完整 key（不带 bucket 前缀，bucket 已经在域名中）
  // 例如：label_spec/1234567890_abc.pdf 或 vehicle_001/label_spec/1234567890_abc.pdf
  const key = `${normalizedPrefix}${fileName}`

  // 4. 创建 BOS 客户端（使用临时凭证）
  // 注意：sessionToken 必须在 config 顶层，不能放在 credentials 里
  const client = new BosClient({
    endpoint: sts.endpoint.startsWith('http') ? sts.endpoint : `https://${sts.endpoint}`,
    credentials: {
      ak: sts.accessKeyId,
      sk: sts.secretAccessKey
    },
    sessionToken: sts.sessionToken
  })

  // 5. 上传文件
  console.log('[BOS Upload] bucket:', sts.bucket, 'key:', key)
  try {
    await client.putObject(sts.bucket, key, file)
    console.log('[BOS Upload] 上传成功:', key)
  } catch (err: any) {
    console.error('[BOS Upload] 上传失败:', err)
    throw err
  }

  // 6. 设置对象 ACL 为公开读（需要在后端 SDK 支持，或者用 bce-java-sdk 调用 setObjectAcl）
  // 当前通过 STS 上传的对象默认是 private，公开访问需要设置对象 ACL
  try {
    await client.setObjectAcl(sts.bucket, key, 'public-read')
    console.log('[BOS Upload] 对象 ACL 已设为 public-read')
  } catch (err: any) {
    console.warn('[BOS Upload] 设置对象 ACL 失败（不影响 URL 构造）:', err.message)
  }

  // 7. 构建结果
  // 移除 endpoint 可能带有的协议前缀
  const cleanEndpoint = sts.endpoint.replace(/^https?:\/\//, '')
  const url = `https://${sts.bucket}.${cleanEndpoint}/${key}`
  const bosPath = `bos://${sts.bucket}/${key}`

  return { url, bosPath }
}
