/**
 * 并发控制工具
 *
 * 限制异步任务的最大并发数，支持取消。
 */

export interface ConcurrencyResult<T> {
  completed: number
  errors: { item: T; error: string }[]
}

/** 并发执行任务，限制最大并发数
 *
 * @param items 待处理的项目
 * @param fn 单个项目的处理函数
 * @param maxConcurrency 最大并发数
 * @param shouldCancel 可选的取消检查函数
 */
export async function runWithConcurrency<T>(
  items: T[],
  fn: (item: T, index: number) => Promise<void>,
  maxConcurrency: number,
  shouldCancel?: () => boolean,
): Promise<ConcurrencyResult<T>> {
  let completed = 0
  const errors: { item: T; error: string }[] = []
  let cursor = 0

  async function worker(): Promise<void> {
    while (cursor < items.length) {
      if (shouldCancel?.()) return
      const idx = cursor++
      try {
        await fn(items[idx], idx)
        completed++
      } catch (err) {
        errors.push({
          item: items[idx],
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }
  }

  const workerCount = Math.min(maxConcurrency, items.length)
  await Promise.all(Array.from({ length: workerCount }, () => worker()))
  return { completed, errors }
}
