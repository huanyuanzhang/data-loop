/**
 * 采集车打标模块的纯格式化函数（无任何 Vue/Element 依赖）
 *
 * 时间格式按设计稿 fmtTime / fmtTimeMs / fmtDur 实现。
 */

const pad2 = (n: number): string => String(n).padStart(2, '0')

/** 数字字符串（时间戳）归一化为 number，再构造 Date；非法返回 null */
const toDate = (value: number | string): Date | null => {
  const v = typeof value === 'string' && /^-?\d+$/.test(value) ? Number(value) : value
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

/** 时间戳 → yyyy-MM-dd HH:mm:ss */
export const formatDateTime = (value?: number | string | null): string => {
  if (value == null || value === '') return '—'
  const d = toDate(value)
  if (!d) return '—'
  return (
    `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ` +
    `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
  )
}

/** 时间戳 → yyyy-MM-dd HH:mm:ss.SSS（null → —） */
export const formatTimeMs = (value?: number | string | null): string => {
  if (value == null || value === '') return '—'
  const d = toDate(value)
  if (!d) return '—'
  return `${formatDateTime(value)}.${String(d.getMilliseconds()).padStart(3, '0')}`
}

/** 毫秒时长 → HH:mm:ss */
export const formatDur = (ms?: number | null): string => {
  if (ms == null || Number.isNaN(ms)) return '—'
  const s = Math.floor(ms / 1000)
  return `${pad2(Math.floor(s / 3600))}:${pad2(Math.floor((s % 3600) / 60))}:${pad2(s % 60)}`
}

/** 时间戳 → yyyy-MM-dd */
export const formatDateOnly = (value?: number | string | null): string => {
  if (value == null || value === '') return '—'
  const d = toDate(value)
  if (!d) return '—'
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/**
 * 日期 → yyyy-MM-dd
 * 兼容后端两种序列化：数组 [y, m, d]（月为 1~12）与时间戳/日期字符串。
 */
export const formatDate = (value?: unknown): string => {
  if (value == null || value === '') return '—'
  if (Array.isArray(value)) {
    const y = value[0]
    if (y == null) return '—'
    return `${y}-${pad2(Number(value[1]))}-${pad2(Number(value[2]))}`
  }
  const d = toDate(value as number | string)
  if (!d) return '—'
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

/**
 * 时间戳归一化为毫秒。
 * 兼容 number / 数字字符串，以及纳秒（绝对值 > 1e15 视为纳秒，除以 1e6 转毫秒）。
 */
export const toMilliseconds = (value?: number | string | null): number | null => {
  if (value == null || value === '') return null
  const n = typeof value === 'string' ? Number(value) : value
  if (!Number.isFinite(n)) return null
  return Math.abs(n) > 1e15 ? n / 1e6 : n
}

/** 截断长文本（如失败原因、CLIP 编号），超长补省略号 */
export const truncate = (value?: string | null, max = 60): string => {
  if (!value) return '—'
  return value.length > max ? `${value.slice(0, max)}…` : value
}

/** 构建计划共享链接（打标人员端门户，域名随构建环境注入） */
export const buildShareLink = (planNo: string): string => {
  const base = import.meta.env.VITE_OPEN_PORTAL_URL
  return `${base}/station/${planNo}`
}

/** 复制文本到剪贴板 */
export const copyText = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}