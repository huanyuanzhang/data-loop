/**
 * 仿真导出（JSON）写入目标：游标分批拉取，按批累积 Blob 片段，
 * 结束时一次性触发浏览器原生下载（a[download]），保存位置由浏览器下载设置决定。
 * 不使用 File System Access API：避免 Windows 切换目录后保存被拦截抛出的 AbortError
 * 与用户主动取消无法区分的问题。
 */

export interface JsonTarget {
  /** 追加一个批次的 JSON 数组元素片段（不含首尾中括号）；isFirst 标记是否首个片段 */
  append: (fragment: string, isFirst: boolean) => Promise<void>
  finish: () => Promise<void>
  cancel: () => Promise<void>
}

const createMemoryTarget = (suggestedName: string): JsonTarget => {
  // 按批保存为独立 Blob：浏览器会把超出内存配额的 Blob 落到磁盘存储，
  // 堆内存只保留当前批次的字符串，不会让整份 JSON 常驻内存
  const parts: Blob[] = [new Blob(['['], { type: 'application/json' })]
  return {
    append: async (fragment, isFirst) => {
      parts.push(new Blob([(isFirst ? '' : ',') + fragment], { type: 'application/json' }))
    },
    finish: async () => {
      parts.push(new Blob([']'], { type: 'application/json' }))
      const blob = new Blob(parts, { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = suggestedName
      document.body.appendChild(link)
      link.click()
      link.remove()
      // 大文件从 Blob 存储读盘耗时较长，延迟回收，避免下载尚未开始 URL 就失效
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    },
    cancel: async () => {
      parts.length = 0
    }
  }
}

/**
 * 创建 JSON 导出写入目标：分批累积后统一走浏览器原生下载。
 * 保存位置由浏览器决定：用户开启「下载前询问每个文件的保存位置」时弹原生保存框，
 * 否则直接落到默认下载目录；页面不再自行实现路径选择。
 */
export const createJsonExportTarget = async (suggestedName: string): Promise<JsonTarget> =>
  createMemoryTarget(suggestedName)
