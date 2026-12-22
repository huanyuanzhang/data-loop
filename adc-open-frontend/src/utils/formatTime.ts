/**
 * 展示后端 LocalDateTime（ISO 格式 yyyy-MM-dd'T'HH:mm:ss[.SSS]）为可读文本：
 * 把 T 换成空格并截掉毫秒；兼容部分接口实际返回的秒/毫秒时间戳。
 */
export type DateTimeInput = string | number | Date | null | undefined;

function formatTimestamp(timestamp: number): string {
  const milliseconds = Math.abs(timestamp) < 1e12 ? timestamp * 1000 : timestamp;
  const date = new Date(milliseconds);

  if (Number.isNaN(date.getTime())) return '-';

  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function formatDateTime(value?: DateTimeInput): string {
  if (value == null || value === '') return '-';
  if (typeof value === 'number') return formatTimestamp(value);
  if (value instanceof Date) return formatTimestamp(value.getTime());

  const normalized = value.trim();
  if (!normalized) return '-';
  if (/^\d{10,13}$/.test(normalized)) {
    return formatTimestamp(Number(normalized));
  }

  return normalized.replace('T', ' ').replace(/\.\d+/, '').replace(/Z$/, '');
}

/**
 * 提交给后端 LocalDateTime 的 ISO 格式（yyyy-MM-dd'T'HH:mm:ss）。
 * 后端只认 ISO；缺秒补 :00，不能换成空格。
 */
export function toIsoDateTime(value?: string): string | undefined {
  if (!value) return undefined;
  const withSeconds = /:\d{2}$/.test(value) ? value : `${value}:00`;
  return withSeconds.replace(' ', 'T');
}
