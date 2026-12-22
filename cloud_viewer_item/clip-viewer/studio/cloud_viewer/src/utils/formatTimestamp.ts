/**
 * 时间戳格式化工具
 *
 * <p>后端 {@code DatasetIndexVO.FrameVO.timestamp} 输出纳秒数字字符串
 * （与 {@code parsed/topics/{topic}/data.parquet} 的 {@code frame_id} 列格式一致），
 * 用于 AnnotationCanvas 的 frameId 回传给 {@code /clips/topic-frame} 接口。
 *
 * <p>UI 显示组件（FrameControl / TimelineBar）需要时间字符串做人类可读展示，
 * 由本工具统一格式化为 {@code yyyy-MM-dd HH:mm:ss.SSS}（浏览器本地时区，
 * 国内环境即 UTC+8 北京时间）。
 *
 * @module utils/formatTimestamp
 */

/** 纳秒时间戳格式化为 "yyyy-MM-dd HH:mm:ss.SSS"（本地时区） */
export function formatNanosToTime(nanosStr: string | undefined | null): string {
  if (!nanosStr) return ''
  // 仅纯数字字符串可格式化（兼容旧版回退到 index 的场景）
  if (!/^\d+$/.test(nanosStr)) return nanosStr
  const nanos = Number(nanosStr)
  if (!Number.isFinite(nanos) || nanos <= 0) return nanosStr
  const ms = nanos / 1_000_000
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return nanosStr
  // 本地时间组件：后端时间戳为 UTC，按浏览器本地时区展示（国内为北京时间）
  const pad = (n: number, len = 2) => n.toString().padStart(len, '0')
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    ` ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `.${pad(d.getMilliseconds(), 3)}`
  )
}
