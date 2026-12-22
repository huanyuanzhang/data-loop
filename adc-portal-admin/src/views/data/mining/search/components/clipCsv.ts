/** CSV 值转义：包含引号/逗号/换行时加引号并双写引号；null/undefined 输出空串 */
export const csvCell = (value: unknown): string => {
  if (value == null) return ''
  const text = String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export const csvRow = (cells: unknown[]): string => `${cells.map(csvCell).join(',')}\r\n`

/** Excel 打开 UTF-8 CSV 中文不乱码 */
const CSV_BOM = '\uFEFF'
/** 行缓冲上限：达到即写入底层流，避免大数据量下拼接字符串无限增长 */
const FLUSH_THRESHOLD = 128 * 1024

interface WritableLike {
  write: (chunk: BufferSource) => Promise<void>
  close: () => Promise<void>
  abort: () => Promise<void>
}

interface FileHandleLike {
  createWritable: () => Promise<WritableLike>
}

type ShowSaveFilePicker = (options: {
  suggestedName?: string
  types?: Array<{ description?: string; accept: Record<string, string[]> }>
}) => Promise<FileHandleLike>

const getSaveFilePicker = () =>
  (window as unknown as { showSaveFilePicker?: ShowSaveFilePicker }).showSaveFilePicker

export const supportsFileStream = () => typeof getSaveFilePicker() === 'function'

/** 用户在保存文件对话框点了「取消」，不算导出失败 */
export class ExportAbortedError extends Error {
  constructor() {
    super('export aborted')
  }
}

export interface CsvTarget {
  appendRow: (cells: unknown[]) => Promise<void>
  /** 整批追加：一次拼接、按需一次冲刷，避免逐行 await 产生大量微任务切换 */
  appendRows: (rows: unknown[][]) => Promise<void>
  finish: () => Promise<void>
  cancel: () => Promise<void>
}

const createStreamTarget = async (suggestedName: string): Promise<CsvTarget> => {
  const handle = await getSaveFilePicker()!({
    suggestedName,
    types: [{ description: 'CSV 文件', accept: { 'text/csv': ['.csv'] } }]
  })
  const writable = await handle.createWritable()
  const encoder = new TextEncoder()
  let buffer = CSV_BOM
  let closed = false
  const flush = async () => {
    if (!buffer || closed) return
    // 先取出待写内容再清空缓冲：并发调用方在写入等待期间追加的行不会丢失
    const chunk = buffer
    buffer = ''
    await writable.write(encoder.encode(chunk))
  }
  return {
    appendRow: async (cells) => {
      if (closed) return
      buffer += csvRow(cells)
      if (buffer.length >= FLUSH_THRESHOLD) await flush()
    },
    appendRows: async (rows) => {
      if (closed || !rows.length) return
      buffer += rows.map(csvRow).join('')
      if (buffer.length >= FLUSH_THRESHOLD) await flush()
    },
    finish: async () => {
      if (closed) return
      await flush()
      closed = true
      await writable.close()
    },
    cancel: async () => {
      if (closed) return
      closed = true
      buffer = ''
      try {
        await writable.abort()
      } catch {
        // 句柄已失效时忽略
      }
    }
  }
}

const createMemoryTarget = (suggestedName: string): CsvTarget => {
  const parts: string[] = [CSV_BOM]
  return {
    appendRow: async (cells) => {
      parts.push(csvRow(cells))
    },
    appendRows: async (rows) => {
      if (rows.length) parts.push(rows.map(csvRow).join(''))
    },
    finish: async () => {
      const blob = new Blob(parts, { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = suggestedName
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    },
    cancel: async () => {
      parts.length = 0
    }
  }
}

/**
 * 创建 CSV 写入目标：支持 File System Access API 时弹出保存对话框流式追加；
 * 不支持或保存器异常（如丢失用户手势）时退回内存全量 + a[download] 下载。
 * 用户在保存对话框取消时抛 ExportAbortedError。
 */
export const createCsvTarget = async (suggestedName: string): Promise<CsvTarget> => {
  if (supportsFileStream()) {
    try {
      return await createStreamTarget(suggestedName)
    } catch (error) {
      if ((error as { name?: string })?.name === 'AbortError') throw new ExportAbortedError()
      return createMemoryTarget(suggestedName)
    }
  }
  return createMemoryTarget(suggestedName)
}
