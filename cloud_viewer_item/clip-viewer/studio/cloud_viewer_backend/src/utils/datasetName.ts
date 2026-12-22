/**
 * 数据集名称提取与安全过滤
 *
 * 从 BOS 路径中提取最后一级目录名作为数据集名称，
 * 并对名称做安全过滤，防止路径遍历攻击。
 */

/** 从 BOS 路径提取数据集名称（最后一级目录）
 *
 * 例如: "bos:/my-bucket/path/to/dataset" → "dataset"
 */
export function extractDatasetName(bosPath: string): string {
  const parts = bosPath.replace(/\/+$/, '').split('/')
  const last = parts[parts.length - 1]
  return last || 'dataset'
}

/** 对数据集名称做安全过滤，防止路径遍历
 *
 * - 禁止 ".." 和路径分隔符
 * - 将非字母数字字符替换为下划线
 * - 去除开头和结尾的点和下划线
 */
export function sanitizeDatasetName(name: string): string {
  if (!name) return 'dataset'
  // 禁止路径遍历
  if (name.includes('..')) {
    throw new Error(`数据集名称包含非法字符: ${name}`)
  }
  // 只允许字母、数字、连字符、下划线、点
  const sanitized = name.replace(/[^a-zA-Z0-9\-_.]/g, '_')
  return sanitized.replace(/^[._]+|[._]+$/g, '') || 'dataset'
}

/** 安全提取数据集名称：提取 + 过滤 */
export function safeDatasetName(bosPath: string): string {
  return sanitizeDatasetName(extractDatasetName(bosPath))
}
