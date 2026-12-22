/**
 * 数据集模块的纯格式化函数
 *
 * 没有任何 Vue/Element 依赖，可以在任何地方复用。
 */

/** 数字千分位展示 */
export const formatCount = (value?: number | null): string =>
  Number(value || 0).toLocaleString()

/** 字节数自适应单位展示 */
export const formatBytes = (value?: number | null): string => {
  if (value == null) return '-'
  if (value < 1024) return `${value} B`
  const units = ['KB', 'MB', 'GB', 'TB'] as const
  let size = value / 1024
  let unitIndex = 0
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024
    unitIndex++
  }
  return `${size.toFixed(size >= 10 ? 1 : 2)} ${units[unitIndex]}`
}

/** 时间戳 → zh-CN 本地化字符串 */
export const formatDateTime = (value?: string | number | null): string =>
  value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '-'

/**
 * 帧数自适应展示
 *  - < 1000：原值（1000 → "1000"）
 *  - ≥ 1000：除以 1000 后保留全部有效数字（3578 → "3.578k"、360000 → "360k"）
 *
 * 实现：直接用 (value / 1000).toString()，JS 自动去掉末尾 0（360000/1000=360 → "360"）
 *       而 3578/1000=3.578 → "3.578"，避免 Math.floor 截断小数
 */
export const formatFrameCount = (value?: number | null): string => {
  if (value == null) return '—'
  if (value < 1000) return String(value)
  return `${value / 1000}k`
}

/**
 * 时长自适应展示（按用户约定）
 *  - < 60s：        59s
 *  - < 1h (3600s)： 1m30s（秒数为 0 时省略，如 360s → "6m"）
 *  - ≥ 1h：         2.5h（保留 1 位小数，含 10.0h）
 */
export const formatDuration = (seconds?: number | null): string => {
  if (seconds == null) return '—'
  if (seconds < 60) return `${Math.floor(seconds)}s`
  if (seconds < 3600) {
    const m = Math.floor(seconds / 60)
    const s = Math.floor(seconds % 60)
    return s === 0 ? `${m}m` : `${m}m${s}s`
  }
  const h = seconds / 3600
  return `${h.toFixed(1)}h`
}

/** 解析可能是 JSON 字符串的字段 */
export const parseJsonValue = <T = unknown>(value?: string | null): T | string | undefined => {
  if (!value) return undefined
  try {
    return JSON.parse(value) as T
  } catch {
    return value
  }
}
